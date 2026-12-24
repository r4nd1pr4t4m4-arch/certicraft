import { useEffect, useMemo, useRef, useState } from 'react';
import { StaticCanvas } from 'fabric';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Loader2,
  Columns2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { storageRepo } from '@/src/lib/storage';
import { renderPageToFabricCanvas } from '@/src/lib/canvas/fabric-compiler';
import { ensureFontsLoaded } from '@/src/lib/fonts/curated-fonts';
import { hydrateAllCustomFonts } from '@/src/lib/fonts/font-registry';
import {
  collectTemplateFontFamilies,
  renderRecipientsBatch,
} from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import { buildRecipientBaseFilename, triggerBlobDownload } from '@/src/lib/export/filename';
import { getActiveVariableKeys, resolveCertificateValues } from '@/src/lib/variables/parser';
import { toIsoDateInputValue } from '@/src/lib/variables/date-id';
import { resolveBulkPhotoBlob } from '@/src/lib/excel/validator';
import { Modal } from '@/src/components/ui/Modal';

const EMPTY_VALUES: Record<string, string> = {};

interface LivePreviewPaneProps {
  onNavigate?: (path: string) => void;
}

export function LivePreviewPane({ onNavigate }: LivePreviewPaneProps) {
  const template = useEditorStore((s) => s.template);
  const incrementCountersAfterSingleDownload = useEditorStore(
    (s) => s.incrementCountersAfterSingleDownload
  );
  const mode = useSessionStore((s) => s.mode);
  const singleValues = useSessionStore((s) => s.singleValues);
  const singlePhotoAssets = useSessionStore((s) => s.singlePhotoAssets);
  const bulkRows = useSessionStore((s) => s.bulkRows);
  const bulkPhotoMap = useSessionStore((s) => s.bulkPhotoMap);
  const previewIndex = useSessionStore((s) => s.previewIndex);
  const setPreviewIndex = useSessionStore((s) => s.setPreviewIndex);
  const updateBulkCell = useSessionStore((s) => s.updateBulkCell);
  const toast = useUiStore((s) => s.toast);

  const authReady = useAccountStore((s) => s.authReady);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const isPaidActive = useAccountStore((s) => s.isPaidActive);
  const canDownloadSingleToday = useAccountStore((s) => s.canDownloadSingleToday);
  const recordSingleDownloadIfFree = useAccountStore((s) => s.recordSingleDownloadIfFree);

  const [viewMode, setViewMode] = useState<'page0' | 'page1' | 'duplex'>('page0');
  const [previewUrls, setPreviewUrls] = useState<{ p0: string | null; p1: string | null }>({
    p0: null,
    p1: null,
  });
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderRetryTick, setRenderRetryTick] = useState(0);
  const [downloadingOne, setDownloadingOne] = useState(false);
  const [quickEditOpen, setQuickEditOpen] = useState(false);
  const renderSeqRef = useRef(0);

  const activeRow = mode === 'bulk' ? bulkRows[previewIndex] : null;
  const activeValues = mode === 'bulk' ? activeRow?.values ?? EMPTY_VALUES : singleValues;
  const effectiveRowIndex = mode === 'bulk' ? previewIndex : 0;
  const hasTwoPages = (template?.pages.length ?? 0) >= 2;

  useEffect(() => {
    if (!hasTwoPages && viewMode !== 'page0') {
      setViewMode('page0');
    }
  }, [hasTwoPages, viewMode]);

  // Auto-close Quick Edit modal if bulk mode is exited or active row disappears
  useEffect(() => {
    if (quickEditOpen && (mode !== 'bulk' || !activeRow)) {
      setQuickEditOpen(false);
    }
  }, [quickEditOpen, mode, activeRow]);

  useEffect(() => {
    if (!template) return;

    const seq = ++renderSeqRef.current;
    let cancelled = false;
    const urlsToRevoke: string[] = [];

    const renderSinglePageDataUrl = async (
      pageIdx: number,
      resolvedValues: Record<string, string>,
      assetUrls: Record<string, string>,
      dynamicPhotoUrls: Record<string, string>
    ): Promise<string | null> => {
      const page = template.pages[pageIdx];
      if (!page) return null;
      const off = new StaticCanvas(undefined, {
        width: template.paper.logicalWidth,
        height: template.paper.logicalHeight,
        enableRetinaScaling: false,
      });
      try {
        await renderPageToFabricCanvas(off, page, {
          values: resolvedValues,
          preservePlaceholders: false,
          assetUrls,
          dynamicPhotoUrls,
          paper: template.paper,
          interactive: false,
        });
        return off.toDataURL({ format: 'png', multiplier: 1 });
      } finally {
        off.dispose();
      }
    };

    const renderPreview = async () => {
      setRendering(true);
      setRenderError(null);
      try {
        await hydrateAllCustomFonts();
        await ensureFontsLoaded(collectTemplateFontFamilies(template)).catch(() => {});
        if (cancelled || seq !== renderSeqRef.current) return;

        const assets = await storageRepo.getAssetsByTemplate(template.id);
        const assetUrls: Record<string, string> = {};
        for (const a of assets) {
          const u = URL.createObjectURL(a.blob);
          assetUrls[a.id] = u;
          urlsToRevoke.push(u);
        }

        const resolvedValues = resolveCertificateValues(template, activeValues, effectiveRowIndex);
        const dynamicPhotoUrls: Record<string, string> = {};

        for (const v of Object.values(template.variables)) {
          if (v.type !== 'image') continue;
          const blob =
            mode === 'single'
              ? singlePhotoAssets[v.key]
              : resolveBulkPhotoBlob(activeValues[v.key], bulkPhotoMap);
          if (blob) {
            const u = URL.createObjectURL(blob);
            dynamicPhotoUrls[v.key] = u;
            urlsToRevoke.push(u);
          }
        }

        let p0: string | null = null;
        let p1: string | null = null;

        if (viewMode === 'duplex' && template.pages.length >= 2) {
          p0 = await renderSinglePageDataUrl(0, resolvedValues, assetUrls, dynamicPhotoUrls);
          p1 = await renderSinglePageDataUrl(1, resolvedValues, assetUrls, dynamicPhotoUrls);
        } else if (viewMode === 'page1' && template.pages.length >= 2) {
          p1 = await renderSinglePageDataUrl(1, resolvedValues, assetUrls, dynamicPhotoUrls);
        } else {
          p0 = await renderSinglePageDataUrl(0, resolvedValues, assetUrls, dynamicPhotoUrls);
        }

        if (!cancelled && seq === renderSeqRef.current) {
          setPreviewUrls({ p0, p1 });
        }
      } catch (err) {
        if (!cancelled && seq === renderSeqRef.current) {
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Gagal merender pratinjau sertifikat. Coba muat ulang.'
          );
        }
      } finally {
        urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
        if (!cancelled && seq === renderSeqRef.current) {
          setRendering(false);
        }
      }
    };

    const timer = setTimeout(renderPreview, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    template,
    viewMode,
    mode,
    activeValues,
    singlePhotoAssets,
    bulkPhotoMap,
    effectiveRowIndex,
    renderRetryTick,
  ]);

  const recipientVars = useMemo(() => {
    if (!template) return [];
    const activeKeys = getActiveVariableKeys(template);
    return Object.values(template.variables).filter(
      (v) => v.scope === 'recipient' && activeKeys.has(v.key) && v.type !== 'image'
    );
  }, [template]);

  if (!template) return null;

  const handleDownloadSingleSheet = async () => {
    if (downloadingOne) return;
    if (!authReady) {
      toast('Memverifikasi status akun, tunggu sebentar...', 'info');
      return;
    }

    const paidOrAdmin = isAdmin || isPaidActive();
    if (!paidOrAdmin && !canDownloadSingleToday()) {
      toast(
        'Batas unduh harian paket Gratis telah tercapai. Upgrade ke Pro/Instansi untuk ekspor tanpa batas.',
        'info'
      );
      onNavigate?.('/paket');
      return;
    }

    setDownloadingOne(true);
    try {
      const rendered = await renderRecipientsBatch(
        template,
        [
          {
            rowIndex: effectiveRowIndex,
            values: activeValues,
            directPhotoBlobs: mode === 'single' ? singlePhotoAssets : undefined,
            bulkPhotoMap: mode === 'bulk' ? bulkPhotoMap : undefined,
          },
        ],
        template.exportSettings.defaultDpi || 300
      );

      const pdfBlob = await buildDuplexPdfBlob(template.paper, rendered);
      const resolved = resolveCertificateValues(template, activeValues, effectiveRowIndex);
      const base = buildRecipientBaseFilename(
        template.exportSettings.filenamePattern,
        resolved,
        effectiveRowIndex
      );
      triggerBlobDownload(pdfBlob, `${base}.pdf`);

      if (mode === 'single') {
        incrementCountersAfterSingleDownload();
      }
      if (!paidOrAdmin) {
        await recordSingleDownloadIfFree();
      }
      toast(`Lembar "${base}.pdf" berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh lembar ini', 'error');
    } finally {
      setDownloadingOne(false);
    }
  };

  const singleShownUrl = viewMode === 'page1' ? previewUrls.p1 : previewUrls.p0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Preview Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-2 sm:px-4 sm:py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
        {/* Page switcher + Duplex Side-by-Side mode */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={viewMode === 'page0'}
            onClick={() => setViewMode('page0')}
            className={`h-8 rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'page0'
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            Hal. 1
          </button>
          {hasTwoPages && (
            <>
              <button
                type="button"
                aria-pressed={viewMode === 'page1'}
                onClick={() => setViewMode('page1')}
                className={`h-8 rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'page1'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                Hal. 2
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'duplex'}
                onClick={() => setViewMode('duplex')}
                title="Bandingkan Halaman Depan & Belakang berdampingan (Duplex Check)"
                className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap sm:px-2.5 ${
                  viewMode === 'duplex'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span className="sm:hidden">Duplex</span>
                <span className="hidden sm:inline">Depan &amp; Belakang</span>
              </button>
            </>
          )}
        </div>

        {/* Bulk Recipient Navigator (← 1/45 →) + Quick Typo Edit */}
        {mode === 'bulk' && bulkRows.length > 0 && (
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              disabled={previewIndex <= 0}
              onClick={() => setPreviewIndex(previewIndex - 1)}
              aria-label="Peserta sebelumnya"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[54px] text-center font-mono text-xs font-semibold tabular-nums text-zinc-900 sm:min-w-[68px] dark:text-zinc-100">
              {previewIndex + 1}/{bulkRows.length}
            </span>
            <button
              type="button"
              disabled={previewIndex >= bulkRows.length - 1}
              onClick={() => setPreviewIndex(previewIndex + 1)}
              aria-label="Peserta berikutnya"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setQuickEditOpen(true)}
              className="ml-0.5 inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap sm:ml-1 sm:px-2.5 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Edit Typo</span>
              <span className="sm:hidden">Edit</span>
            </button>
          </div>
        )}

        {/* Unduh Lembar Ini Saja */}
        <button
          type="button"
          disabled={downloadingOne || !authReady || (mode === 'bulk' && bulkRows.length === 0)}
          onClick={() => void handleDownloadSingleSheet()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-45 whitespace-nowrap sm:px-3"
        >
          {downloadingOne ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span className="sm:hidden">Unduh PDF</span>
          <span className="hidden sm:inline">Unduh Lembar Ini Saja</span>
        </button>
      </div>

      {/* Rendered High-Fidelity Preview Stage */}
      <div className="studio-canvas-bg pb-safe relative flex min-h-0 flex-1 overflow-auto p-3 sm:p-6">
        {renderError ? (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border border-red-200 bg-white p-5 text-center shadow-xs dark:border-red-900/50 dark:bg-zinc-900">
            <AlertTriangle className="h-6 w-6 text-red-500" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Gagal Merender Pratinjau
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{renderError}</p>
            </div>
            <button
              type="button"
              onClick={() => setRenderRetryTick((n) => n + 1)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Coba Render Ulang</span>
            </button>
          </div>
        ) : viewMode === 'duplex' && hasTwoPages ? (
          previewUrls.p0 && previewUrls.p1 ? (
            <div className="m-auto grid w-full max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Halaman 1 — Sisi Depan
                </span>
                <img
                  src={previewUrls.p0}
                  alt="Pratinjau Halaman 1 Depan"
                  referrerPolicy="no-referrer"
                  className="max-h-[62dvh] w-auto max-w-full rounded-sm bg-white shadow-lg ring-1 ring-black/10"
                />
              </div>
              <div className="flex flex-col items-center gap-2">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Halaman 2 — Sisi Belakang (Duplex)
                </span>
                <img
                  src={previewUrls.p1}
                  alt="Pratinjau Halaman 2 Belakang"
                  referrerPolicy="no-referrer"
                  className="max-h-[62dvh] w-auto max-w-full rounded-sm bg-white shadow-lg ring-1 ring-black/10"
                />
              </div>
            </div>
          ) : (
            <div className="m-auto flex items-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Merender pratinjau bolak-balik...</span>
            </div>
          )
        ) : singleShownUrl ? (
          <div className="relative m-auto max-w-full">
            <img
              src={singleShownUrl}
              alt={`Pratinjau Sertifikat ${viewMode === 'page1' ? 'Halaman 2' : 'Halaman 1'}`}
              referrerPolicy="no-referrer"
              className="max-h-[70dvh] w-auto max-w-full rounded-sm bg-white shadow-xl ring-1 ring-black/10"
            />
            {rendering && (
              <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5 rounded-md bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-white">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Memperbarui...</span>
              </div>
            )}
          </div>
        ) : (
          <div className="m-auto flex items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Menyiapkan pratinjau langsung...</span>
          </div>
        )}
      </div>

      {/* Modal Edit Typo Cepat per Peserta */}
      <Modal
        open={quickEditOpen && Boolean(activeRow)}
        onClose={() => setQuickEditOpen(false)}
        title={`Edit Typo Cepat — Peserta #${previewIndex + 1}`}
        subtitle="Perubahan langsung memperbarui pratinjau dan sesi tersimpan tanpa perlu unggah ulang Excel."
        footer={
          <button
            type="button"
            onClick={() => setQuickEditOpen(false)}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Selesai
          </button>
        }
      >
        {activeRow &&
          (recipientVars.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Tidak ada variabel teks/tanggal Per Penerima pada template ini.
            </p>
          ) : (
            <div className="space-y-3">
              {recipientVars.map((v) => (
                <label key={v.key} className="block">
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {v.displayLabel}
                  </span>
                  <input
                    type={v.type === 'date' ? 'date' : 'text'}
                    value={
                      v.type === 'date'
                        ? toIsoDateInputValue(activeRow.values[v.key])
                        : (activeRow.values[v.key] ?? '')
                    }
                    onChange={(e) => updateBulkCell(activeRow.rowId, v.key, e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </label>
              ))}
            </div>
          ))}
      </Modal>
    </div>
  );
}
