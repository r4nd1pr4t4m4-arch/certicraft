import { useEffect, useMemo, useState } from 'react';
import {
  FileDown,
  FileArchive,
  PackageOpen,
  CheckCircle2,
  Loader2,
  Printer,
  Braces,
  ShieldCheck,
  AlertTriangle,
  ListChecks,
  Layers,
  Search,
} from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  MAX_BATCH_SIZE,
  renderRecipientsBatch,
  type ExportRecipientInput,
  type RenderProgressEvent,
} from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import { buildPngZipBlob } from '@/src/lib/export/zip-builder';
import { buildCertpackBlob } from '@/src/lib/export/certpack';
import { runExportPreflight } from '@/src/lib/export/preflight';
import {
  buildRecipientBaseFilename,
  sanitizeFilename,
  triggerBlobDownload,
} from '@/src/lib/export/filename';
import { getActiveVariableKeys, resolveCertificateValues } from '@/src/lib/variables/parser';
import { Modal } from '@/src/components/ui/Modal';

interface BatchDescriptor {
  batchNumber: number;
  startIdx: number;
  endIdx: number; // exclusive
  count: number;
}

export function ExportTab() {
  const {
    template,
    updateExportSettings,
    incrementCountersAfterSingleDownload,
    persistNow,
    setActiveTab,
  } = useEditorStore();
  const { mode, singleValues, singlePhotoAssets, bulkRows, bulkPhotoMap } = useSessionStore();
  const { toast } = useUiStore();

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<RenderProgressEvent | null>(null);
  const [doneKeys, setDoneKeys] = useState<Record<string, boolean>>({});

  // Selective Export modal state
  const [selectiveOpen, setSelectiveOpen] = useState(false);
  const [selectiveQuery, setSelectiveQuery] = useState('');
  const [selectedRowIds, setSelectedRowIds] = useState<Record<string, boolean>>({});

  const dpi = template?.exportSettings.defaultDpi || 300;

  useEffect(() => {
    setDoneKeys({});
  }, [template?.id, dpi, bulkRows.length]);

  const preflight = useMemo(() => {
    if (!template) return null;
    return runExportPreflight(template, mode, singleValues, bulkRows, bulkPhotoMap);
  }, [template, mode, singleValues, bulkRows, bulkPhotoMap]);

  if (!template) return null;

  const pattern = template.exportSettings.filenamePattern || 'Sertifikat_{{nama_peserta}}';
  const pxW = Math.round((template.paper.widthMm / 25.4) * dpi);
  const pxH = Math.round((template.paper.heightMm / 25.4) * dpi);
  const isTwoPage = template.pages.length > 1;

  const activeVarKeys = Array.from(getActiveVariableKeys(template)).filter(
    (k) => template.variables[k]?.type !== 'image'
  );

  const nameVarKey =
    activeVarKeys.find((k) => k.includes('nama')) ?? activeVarKeys[0];

  // Sample resolved filename
  const sampleRawValues = mode === 'bulk' ? bulkRows[0]?.values ?? {} : singleValues;
  const sampleResolved = resolveCertificateValues(template, sampleRawValues, 0);
  const sampleBase = buildRecipientBaseFilename(pattern, sampleResolved, 0);

  // Build automatic batches of max 10 participants for bulk mode
  const batches: BatchDescriptor[] = [];
  if (mode === 'bulk') {
    for (let i = 0; i < bulkRows.length; i += MAX_BATCH_SIZE) {
      const end = Math.min(bulkRows.length, i + MAX_BATCH_SIZE);
      batches.push({
        batchNumber: batches.length + 1,
        startIdx: i,
        endIdx: end,
        count: end - i,
      });
    }
  }

  const runExport = async (
    key: string,
    format: 'pdf' | 'png',
    recipients: ExportRecipientInput[],
    batchLabel?: string
  ) => {
    if (busyKey) return;
    setBusyKey(key);
    setProgress({
      current: 0,
      total: recipients.length * template.pages.length,
      label: 'Memuat font & aset...',
    });

    try {
      const rendered = await renderRecipientsBatch(template, recipients, dpi, (ev) =>
        setProgress(ev)
      );
      if (rendered.length === 0) {
        throw new Error('Tidak ada halaman yang dapat dirender untuk diekspor.');
      }

      if (format === 'pdf') {
        const blob = await buildDuplexPdfBlob(template.paper, rendered);
        const filename =
          recipients.length === 1
            ? `${buildRecipientBaseFilename(pattern, rendered[0].resolvedValues, recipients[0].rowIndex)}.pdf`
            : `${sanitizeFilename(template.name)}_${batchLabel || 'Massal'}.pdf`;
        triggerBlobDownload(blob, filename);
        toast(`File ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
      } else {
        if (recipients.length === 1 && !isTwoPage) {
          const blob = new Blob([rendered[0].pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
          const filename = `${buildRecipientBaseFilename(
            pattern,
            rendered[0].resolvedValues,
            recipients[0].rowIndex
          )}.png`;
          triggerBlobDownload(blob, filename);
          toast(`Gambar ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
        } else {
          const zipBlob = await buildPngZipBlob(template, rendered, pattern);
          const filename =
            recipients.length === 1
              ? `${buildRecipientBaseFilename(pattern, rendered[0].resolvedValues, recipients[0].rowIndex)}_PNG.zip`
              : `${sanitizeFilename(template.name)}_${batchLabel || 'Massal'}_PNG.zip`;
          triggerBlobDownload(zipBlob, filename);
          toast(`Arsip ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
        }
      }

      if (mode === 'single') {
        incrementCountersAfterSingleDownload();
      }
      setDoneKeys((d) => ({ ...d, [key]: true }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses ekspor', 'error');
    } finally {
      setBusyKey(null);
      setProgress(null);
    }
  };

  // Sequential "Ekspor Semua Batch Sekaligus"
  const runAllBatchesSequentially = async (format: 'pdf' | 'png') => {
    if (busyKey || batches.length === 0) return;
    setBusyKey(`all-${format}`);
    try {
      for (const b of batches) {
        const batchRecipients: ExportRecipientInput[] = bulkRows
          .slice(b.startIdx, b.endIdx)
          .map((row, idx) => ({
            rowIndex: b.startIdx + idx,
            values: row.values,
            bulkPhotoMap,
          }));
        const batchRangeLabel = `Batch_${b.batchNumber}_Peserta_${b.startIdx + 1}-${b.endIdx}`;

        setProgress({
          current: 0,
          total: batchRecipients.length * template.pages.length,
          label: `Batch ${b.batchNumber}/${batches.length} — Memulai...`,
        });

        const rendered = await renderRecipientsBatch(template, batchRecipients, dpi, (ev) =>
          setProgress({
            ...ev,
            label: `Batch ${b.batchNumber}/${batches.length} · ${ev.label}`,
          })
        );

        if (rendered.length === 0) continue;

        if (format === 'pdf') {
          const blob = await buildDuplexPdfBlob(template.paper, rendered);
          triggerBlobDownload(blob, `${sanitizeFilename(template.name)}_${batchRangeLabel}.pdf`);
          setDoneKeys((d) => ({ ...d, [`batch-${b.batchNumber}-pdf`]: true }));
        } else {
          const zipBlob = await buildPngZipBlob(template, rendered, pattern);
          triggerBlobDownload(
            zipBlob,
            `${sanitizeFilename(template.name)}_${batchRangeLabel}_PNG.zip`
          );
          setDoneKeys((d) => ({ ...d, [`batch-${b.batchNumber}-zip`]: true }));
        }

        // Jeda singkat antar-unduhan agar browser tidak memblokir unduhan beruntun
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      toast(`Seluruh ${batches.length} batch (${format.toUpperCase()}) selesai diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyelesaikan ekspor semua batch', 'error');
    } finally {
      setBusyKey(null);
      setProgress(null);
    }
  };

  const handleExportSelectedRecipients = async (format: 'pdf' | 'png') => {
    const picked: ExportRecipientInput[] = [];
    bulkRows.forEach((row, idx) => {
      if (selectedRowIds[row.rowId]) {
        picked.push({ rowIndex: idx, values: row.values, bulkPhotoMap });
      }
    });
    if (picked.length === 0) {
      toast('Centang minimal 1 peserta terlebih dahulu.', 'info');
      return;
    }
    setSelectiveOpen(false);
    await runExport(`selective-${format}`, format, picked, `Terpilih_${picked.length}_Peserta`);
  };

  const handleExportCertpack = async () => {
    if (busyKey) return;
    setBusyKey('certpack');
    try {
      await persistNow();
      const { blob, filename } = await buildCertpackBlob(template.id);
      triggerBlobDownload(blob, filename);
      toast(`Paket ${filename} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat .certpack', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const selectedCount = bulkRows.filter((r) => selectedRowIds[r.rowId]).length;
  const totalPreflightWarnings =
    (preflight?.emptyCells.length ?? 0) +
    (preflight?.missingPhotos.length ?? 0) +
    (preflight?.minFontWarnings.length ?? 0);

  return (
    <div className="pb-safe min-h-0 flex-1 overflow-y-auto bg-[#F6F6F4] p-3.5 pb-10 sm:p-6 lg:p-8 dark:bg-[#0D1015]">
      <div className="mx-auto max-w-5xl space-y-5 sm:space-y-6">
        {/* Header Summary */}
        <div className="flex flex-col gap-2 border-b border-zinc-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Ekspor Resolusi Tinggi &amp; Pemeriksaan Pra-Cetak
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              100% bersih tanpa watermark. Dimensi PDF dikunci persis{' '}
              <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                {template.paper.widthMm} × {template.paper.heightMm} mm
              </span>{' '}
              untuk cetak 1:1 akurat.
            </p>
          </div>
          <div className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            Mode aktif:{' '}
            <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
              {mode === 'bulk' ? `Massal (${bulkRows.length} peserta)` : 'Satuan (1 lembar)'}
            </strong>{' '}
            · {template.pages.length} Halaman
          </div>
        </div>

        {/* Preflight Check Summary Banner */}
        {preflight && (
          <div
            className={`rounded-xl border p-4 ${
              totalPreflightWarnings === 0
                ? 'border-emerald-200 bg-white dark:border-emerald-900/50 dark:bg-zinc-900'
                : 'border-amber-200 bg-white dark:border-amber-900/50 dark:bg-zinc-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {totalPreflightWarnings === 0 ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <div>
                  <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {totalPreflightWarnings === 0
                      ? 'Preflight Check Lolos — Siap Cetak HD'
                      : `Preflight Check Menemukan ${totalPreflightWarnings} Catatan`}
                  </h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    <span>Sel wajib kosong: {preflight.emptyCells.length}</span>
                    <span aria-hidden="true">·</span>
                    <span>Foto hilang: {preflight.missingPhotos.length}</span>
                    <span aria-hidden="true">·</span>
                    <span>Teks mentok 6 pt: {preflight.minFontWarnings.length}</span>
                  </p>
                </div>
              </div>

              {totalPreflightWarnings > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('data')}
                  className="h-8 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  Periksa di Tab 2
                </button>
              )}
            </div>

            {preflight.minFontWarnings.length > 0 && (
              <div className="mt-3 rounded-lg bg-amber-50/70 p-2.5 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>Peringatan Ukuran Teks Minimum (6 pt):</strong> Elemen{' '}
                {preflight.minFontWarnings
                  .slice(0, 3)
                  .map((w) => `"${w.elementName}" pada ${w.recipientLabel} (Hal. ${w.pageNumber})`)
                  .join(', ')}
                {preflight.minFontWarnings.length > 3
                  ? ` dan ${preflight.minFontWarnings.length - 3} lainnya`
                  : ''}{' '}
                mencapai batas terkecil Auto-Shrink. Pertimbangkan memperlebar kotak teks di Tab 1.
              </div>
            )}
          </div>
        )}

        {/* Progress Bar when Rendering */}
        {progress && (
          <div className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900/60 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                <span className="truncate">{progress.label}</span>
              </span>
              <span className="shrink-0 font-mono tabular-nums">
                {progress.current} / {progress.total} halaman
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                style={{
                  width: `${Math.max(4, Math.round((progress.current / Math.max(1, progress.total)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Settings Column */}
          <div className="space-y-5 lg:col-span-5">
            {/* 1. Quality Selector (150 vs 300 DPI) */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Printer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Resolusi Render (DPI)</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(
                  [
                    [150, '150 DPI', 'Standar Digital (Cepat & Ringan)'],
                    [300, '300 DPI', 'Cetak HD (Tajam untuk Percetakan)'],
                  ] as const
                ).map(([val, title, desc]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => updateExportSettings({ defaultDpi: val })}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      dpi === val
                        ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                    }`}
                  >
                    <div className="text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                      {title}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                      {desc}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                Ukuran raster output: <span className="font-mono">{pxW} × {pxH} px</span> per halaman.
              </p>
            </div>

            {/* 2. Filename Pattern Input */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Braces className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Pola Nama File Otomatis</span>
              </div>
              <input
                type="text"
                value={pattern}
                onChange={(e) => updateExportSettings({ filenamePattern: e.target.value })}
                placeholder="Sertifikat_{{nama_peserta}}"
                className="mt-2.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              {activeVarKeys.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {activeVarKeys.slice(0, 6).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        updateExportSettings({ filenamePattern: `${pattern}_{{${k}}}` })
                      }
                      className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      +{`{{${k}}}`}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3 rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
                <div className="break-all">
                  Contoh PDF:{' '}
                  <span className="font-mono font-medium text-zinc-900 dark:text-zinc-200">
                    {sampleBase}.pdf
                  </span>
                </div>
                <div className="mt-0.5 break-all">
                  Contoh PNG:{' '}
                  <span className="font-mono font-medium text-zinc-900 dark:text-zinc-200">
                    {isTwoPage ? `${sampleBase}_Halaman1.png` : `${sampleBase}.png`}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Backup / Share .certpack */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Bagikan / Cadangkan Template (.certpack)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Mengemas JSON desain, gambar background, font kustom terpakai, dan nilai variabel
                Global ke 1 arsip portabel. Data peserta tetap dikosongkan demi privasi.
              </p>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={handleExportCertpack}
                className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <PackageOpen className="h-4 w-4" />
                <span>Unduh Paket .certpack</span>
              </button>
            </div>
          </div>

          {/* Right Action Column: Single Export OR Batch List + Selective + Run All */}
          <div className="lg:col-span-7">
            {mode === 'single' ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Unduh Sertifikat Satuan
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {isTwoPage
                    ? 'PDF berisi Halaman 1 (Depan) & Halaman 2 (Belakang) siap cetak duplex. PNG dibungkus dalam .zip.'
                    : 'Unduh langsung dalam format PDF cetak akurat atau gambar PNG resolusi tinggi.'}{' '}
                  Variabel Nomor Otomatis (Counter) akan bertambah +1 setelah unduhan berhasil.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() =>
                      runExport('single-pdf', 'pdf', [
                        {
                          rowIndex: 0,
                          values: singleValues,
                          directPhotoBlobs: singlePhotoAssets,
                        },
                      ])
                    }
                    className="flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <FileDown className="h-4 w-4" />
                    <span>Unduh PDF ({dpi} DPI)</span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() =>
                      runExport('single-png', 'png', [
                        {
                          rowIndex: 0,
                          values: singleValues,
                          directPhotoBlobs: singlePhotoAssets,
                        },
                      ])
                    }
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <FileArchive className="h-4 w-4" />
                    <span>{isTwoPage ? 'Unduh PNG (.zip)' : 'Unduh PNG'}</span>
                  </button>
                </div>
              </div>
            ) : bulkRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-14 text-center dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Belum Ada Data Excel Massal
                </h2>
                <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                  Unggah file Excel pada Tab 2 terlebih dahulu untuk memecah dan mengekspor daftar
                  peserta per batch.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('data')}
                  className="mt-4 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Kembali ke Tab 2: Isi Data
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Antrean Ekspor Massal ({bulkRows.length} Peserta → {batches.length} Batch)
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Otomatis dipecah maks. {MAX_BATCH_SIZE} peserta per batch agar stabil di HP.
                      PDF disusun duplex (Hal 1 A → Hal 2 A → Hal 1 B → Hal 2 B).
                    </p>
                  </div>

                  {/* Selective Reprint Button */}
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => setSelectiveOpen(true)}
                    className="inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-45 whitespace-nowrap sm:w-auto dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    <ListChecks className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Pilih Peserta Tertentu</span>
                  </button>
                </div>

                {/* Sequential Run All Batches */}
                {batches.length > 1 && (
                  <div className="mt-4 flex flex-col gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                      <Layers className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Unduh seluruh {batches.length} batch secara berurutan:</span>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => runAllBatchesSequentially('pdf')}
                        className="h-9 rounded-md bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-45 whitespace-nowrap sm:h-8 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        Semua Batch PDF
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => runAllBatchesSequentially('png')}
                        className="h-9 rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-45 whitespace-nowrap sm:h-8 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                      >
                        Semua Batch PNG
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {batches.map((b) => {
                    const pdfKey = `batch-${b.batchNumber}-pdf`;
                    const zipKey = `batch-${b.batchNumber}-zip`;
                    const batchRecipients: ExportRecipientInput[] = bulkRows
                      .slice(b.startIdx, b.endIdx)
                      .map((row, idx) => ({
                        rowIndex: b.startIdx + idx,
                        values: row.values,
                        bulkPhotoMap,
                      }));
                    const batchRangeLabel = `Batch_${b.batchNumber}_Peserta_${b.startIdx + 1}-${b.endIdx}`;

                    return (
                      <div
                        key={b.batchNumber}
                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            <span>
                              Batch {b.batchNumber} · Peserta {b.startIdx + 1}–{b.endIdx}
                            </span>
                            {(doneKeys[pdfKey] || doneKeys[zipKey]) && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Diunduh
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                            {b.count} peserta × {template.pages.length} halaman ={' '}
                            {b.count * template.pages.length} lembar cetak
                          </div>
                        </div>

                        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              runExport(pdfKey, 'pdf', batchRecipients, batchRangeLabel)
                            }
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-45 whitespace-nowrap"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            <span>PDF Duplex</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              runExport(zipKey, 'png', batchRecipients, batchRangeLabel)
                            }
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-45 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <FileArchive className="h-3.5 w-3.5" />
                            <span>PNG .zip</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Selective Participant Export (Cetak Ulang Peserta Tertentu) */}
      <Modal
        open={selectiveOpen}
        onClose={() => setSelectiveOpen(false)}
        title="Ekspor Peserta Tertentu (Selective Reprint)"
        subtitle="Centang peserta yang ingin dicetak ulang saja tanpa mengunduh seluruh batch."
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectiveOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => handleExportSelectedRecipients('png')}
              className="h-9 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-800 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              PNG .zip ({selectedCount})
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => handleExportSelectedRecipients('pdf')}
              className="h-9 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              PDF Duplex ({selectedCount})
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={selectiveQuery}
                onChange={(e) => setSelectiveQuery(e.target.value)}
                placeholder="Cari nama peserta..."
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-8 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
            <button
              type="button"
              onClick={() => setSelectedRowIds({})}
              className="h-9 rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              Reset
            </button>
          </div>

          <div className="max-h-72 divide-y divide-zinc-200 overflow-y-auto rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {bulkRows
              .map((row, idx) => ({ row, idx }))
              .filter(({ row }) => {
                const q = selectiveQuery.trim().toLowerCase();
                if (!q) return true;
                return Object.values(row.values).some((v) => v.toLowerCase().includes(q));
              })
              .map(({ row, idx }) => {
                const label =
                  (nameVarKey ? row.values[nameVarKey] : '') || `Peserta #${idx + 1}`;
                const checked = Boolean(selectedRowIds[row.rowId]);
                return (
                  <label
                    key={row.rowId}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedRowIds((prev) => ({ ...prev, [row.rowId]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="w-8 font-mono text-[11px] tabular-nums text-zinc-400">
                      #{idx + 1}
                    </span>
                    <span className="flex-1 truncate font-medium text-zinc-900 dark:text-zinc-100">
                      {label}
                    </span>
                  </label>
                );
              })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
