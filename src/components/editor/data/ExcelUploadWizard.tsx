import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  ImagePlus,
} from 'lucide-react';
import type { BulkRow } from '@/src/types/session';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  autoMatchColumns,
  downloadExcelTemplate,
  extractHeadersAndRows,
  parseExcelFile,
  type ParsedWorkbookInfo,
} from '@/src/lib/excel/parser';
import {
  findEmptyCellIssues,
  findMissingPhotos,
  type EmptyCellIssue,
} from '@/src/lib/excel/validator';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { Modal } from '@/src/components/ui/Modal';

export function ExcelUploadWizard() {
  const { template } = useEditorStore();
  const {
    bulkRows,
    bulkPhotoMap,
    setBulkData,
    updateBulkCell,
    deleteBulkRow,
    addBulkPhotos,
    setManualBulkPhoto,
    clearBulkData,
  } = useSessionStore();
  const { toast } = useUiStore();

  const excelInputRef = useRef<HTMLInputElement>(null);
  const photosInputRef = useRef<HTMLInputElement>(null);

  // Wizard state
  const [wbInfo, setWbInfo] = useState<ParsedWorkbookInfo | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [wizardStep, setWizardStep] = useState<'sheet' | 'map'>('sheet');

  // Empty cell validation modal
  const [emptyIssues, setEmptyIssues] = useState<EmptyCellIssue[]>([]);
  const [emptyModalOpen, setEmptyModalOpen] = useState(false);

  if (!template) return null;

  const activeKeys = getActiveVariableKeys(template);
  const recipientVars = Object.values(template.variables).filter(
    (v) => v.scope === 'recipient' && activeKeys.has(v.key)
  );
  const hasImageVars = recipientVars.some((v) => v.type === 'image');

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const info = await parseExcelFile(file);
      if (info.sheetNames.length === 0) {
        toast('File Excel tidak memiliki sheet.', 'error');
        return;
      }
      const firstSheet = info.sheetNames[0];
      setWbInfo(info);
      setSelectedSheet(firstSheet);
      setHeaderRowIdx(0);
      setWizardStep('sheet');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membaca file Excel', 'error');
    }
  };

  const currentMatrix = wbInfo && selectedSheet ? wbInfo.sheets[selectedSheet] ?? [] : [];

  const handleGoToMapping = () => {
    const { headers } = extractHeadersAndRows(currentMatrix, headerRowIdx);
    const matched = autoMatchColumns(template, headers);
    setMapping(matched);
    setWizardStep('map');
  };

  const handleCommitExcel = () => {
    const { dataRows } = extractHeadersAndRows(currentMatrix, headerRowIdx);
    const nextBulkRows: BulkRow[] = dataRows.map((raw) => {
      const values: Record<string, string> = {};
      for (const v of recipientVars) {
        const mappedCol = mapping[v.key];
        values[v.key] = mappedCol ? (raw[mappedCol] ?? '') : '';
      }
      return {
        rowId: crypto.randomUUID(),
        values,
      };
    });

    setBulkData(nextBulkRows, mapping);
    setWbInfo(null);

    const issues = findEmptyCellIssues(template, nextBulkRows);
    if (issues.length > 0) {
      setEmptyIssues(issues);
      setEmptyModalOpen(true);
    } else {
      toast(`${nextBulkRows.length} baris peserta berhasil diimpor dari Excel.`, 'success');
    }
  };

  const missingPhotos = findMissingPhotos(template, bulkRows, bulkPhotoMap);

  // Recalculate live empty issues while modal is open
  const liveEmptyIssues = emptyModalOpen ? findEmptyCellIssues(template, bulkRows) : emptyIssues;

  return (
    <div className="space-y-4">
      {/* Action Bar: Download Excel Template + Upload Excel */}
      <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Data Massal Excel (.xlsx)
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Gunakan template otomatis atau unggah file Excel bebas dengan pemilih Sheet &amp;
              Column Mapper.
            </p>
          </div>
          {bulkRows.length > 0 && (
            <button
              type="button"
              onClick={clearBulkData}
              className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
            >
              Hapus Data ({bulkRows.length})
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              downloadExcelTemplate(template);
              toast('Template Excel (.xlsx) berhasil diunduh.', 'success');
            }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Download className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Unduh Template .xlsx</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <Upload className="h-4 w-4" />
            <span>{bulkRows.length > 0 ? 'Ganti File Excel' : 'Unggah File Excel'}</span>
          </button>
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFilePicked}
            className="hidden"
          />
        </div>

        {bulkRows.length > 0 && (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span className="flex items-center gap-2 font-medium tabular-nums">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {bulkRows.length} peserta dimuat &amp; tersimpan otomatis di sesi browser.
            </span>
            {findEmptyCellIssues(template, bulkRows).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setEmptyIssues(findEmptyCellIssues(template, bulkRows));
                  setEmptyModalOpen(true);
                }}
                className="font-semibold text-amber-700 underline dark:text-amber-300"
              >
                Periksa Sel Kosong
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk Photo Matcher (if template has dynamic image variables) */}
      {hasImageVars && bulkRows.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Pencocokan Foto Massal
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Pilih banyak file foto sekaligus; nama file dicocokkan otomatis dengan kolom Excel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => photosInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>Multi-Upload Foto ({Object.keys(bulkPhotoMap).length})</span>
            </button>
            <input
              ref={photosInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addBulkPhotos(e.target.files);
                  toast(`${e.target.files.length} foto ditambahkan ke peta pencocokan.`, 'success');
                }
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>

          {missingPhotos.length > 0 ? (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {missingPhotos.length} foto belum cocok (tidak memblokir ekspor)
                </span>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {missingPhotos.map((mp) => (
                  <div
                    key={`${mp.rowId}-${mp.variableKey}`}
                    className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs dark:bg-zinc-900"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        {mp.recipientLabel}
                      </span>{' '}
                      <span className="font-mono text-[11px] text-zinc-500">
                        ({mp.expectedFilename})
                      </span>
                    </div>
                    <label className="cursor-pointer rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300">
                      Unggah Manual
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            setManualBulkPhoto(mp.expectedFilename, f);
                            toast(`Foto "${mp.expectedFilename}" terpasang.`, 'success');
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-2.5 text-xs text-emerald-700 dark:text-emerald-400">
              Seluruh foto peserta yang tercantum di Excel telah cocok.
            </p>
          )}
        </div>
      )}

      {/* Wizard Modal: Sheet Picker + Header Row + Column Mapper */}
      <Modal
        open={Boolean(wbInfo)}
        onClose={() => setWbInfo(null)}
        title={
          wizardStep === 'sheet'
            ? 'Langkah 1/2 — Pilih Sheet & Baris Header'
            : 'Langkah 2/2 — Pemetaan Kolom Excel (Column Mapper)'
        }
        subtitle={
          wizardStep === 'sheet'
            ? 'Klik baris yang berisi nama kolom header pada tabel pratinjau di bawah.'
            : 'Cocokkan setiap variabel sertifikat dengan kolom yang sesuai dari Excel Anda.'
        }
        maxWidthClass="max-w-3xl"
        footer={
          wizardStep === 'sheet' ? (
            <>
              <button
                type="button"
                onClick={() => setWbInfo(null)}
                className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleGoToMapping}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Lanjut ke Pemetaan Kolom
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setWizardStep('sheet')}
                className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={handleCommitExcel}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Terapkan Data Peserta
              </button>
            </>
          )
        }
      >
        {wbInfo && wizardStep === 'sheet' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Sheet:</span>
                <select
                  value={selectedSheet}
                  onChange={(e) => {
                    setSelectedSheet(e.target.value);
                    setHeaderRowIdx(0);
                  }}
                  className="h-9 rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {wbInfo.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="text-xs text-zinc-500 tabular-nums">
                Baris header dipilih: <strong>Baris #{headerRowIdx + 1}</strong>
              </span>
            </div>

            <div className="max-h-72 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full border-collapse text-left text-xs">
                <tbody>
                  {currentMatrix.slice(0, 12).map((row, rIdx) => {
                    const isHeader = rIdx === headerRowIdx;
                    return (
                      <tr
                        key={rIdx}
                        onClick={() => setHeaderRowIdx(rIdx)}
                        className={`cursor-pointer border-b border-zinc-200 transition-colors dark:border-zinc-800 ${
                          isHeader
                            ? 'bg-indigo-50 font-semibold text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                        }`}
                      >
                        <td className="w-12 border-r border-zinc-200 bg-zinc-50 px-2 py-1.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:border-zinc-800 dark:bg-zinc-950">
                          {rIdx + 1}
                        </td>
                        {(row ?? []).slice(0, 8).map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="max-w-[160px] truncate border-r border-zinc-200 px-2.5 py-1.5 dark:border-zinc-800"
                          >
                            {String(cell ?? '')}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {wbInfo && wizardStep === 'map' && (
          <div className="space-y-3">
            {(() => {
              const { headers, dataRows } = extractHeadersAndRows(currentMatrix, headerRowIdx);
              const firstSample = dataRows[0] ?? {};
              return (
                <>
                  <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    Ditemukan <strong>{dataRows.length} baris peserta</strong> dari sheet{' '}
                    <strong>{selectedSheet}</strong>.
                  </p>
                  <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {recipientVars.map((v) => {
                      const mappedCol = mapping[v.key] ?? '';
                      return (
                        <div
                          key={v.key}
                          className="grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-12"
                        >
                          <div className="sm:col-span-5">
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {v.displayLabel}{' '}
                              {v.required && <span className="text-red-500">*</span>}
                            </div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              {`{{${v.key}}}`}
                            </div>
                          </div>
                          <div className="sm:col-span-4">
                            <select
                              value={mappedCol}
                              onChange={(e) =>
                                setMapping((m) => ({ ...m, [v.key]: e.target.value }))
                              }
                              className="h-9 w-full rounded-md border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            >
                              <option value="">
                                {v.type === 'counter'
                                  ? '— Otomatis dari Counter —'
                                  : '— Tidak dipetakan —'}
                              </option>
                              {headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="truncate text-[11px] text-zinc-500 sm:col-span-3">
                            {mappedCol ? `Contoh: ${firstSample[mappedCol] || '(kosong)'}` : '—'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Modal Validasi Sel Kosong */}
      <Modal
        open={emptyModalOpen}
        onClose={() => setEmptyModalOpen(false)}
        title="Validasi Sel Kosong Ditemukan"
        subtitle="Beberapa sel pada variabel wajib masih kosong. Isi langsung di sini, hapus baris, atau lanjutkan apa adanya."
        maxWidthClass="max-w-2xl"
        footer={
          <button
            type="button"
            onClick={() => {
              setEmptyModalOpen(false);
              toast('Data peserta siap dipratinjau dan diekspor.', 'info');
            }}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            {liveEmptyIssues.length === 0 ? 'Selesai — Semua Terisi' : 'Biarkan Kosong & Lanjutkan'}
          </button>
        }
      >
        {liveEmptyIssues.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
            <span>Seluruh sel wajib telah terisi lengkap!</span>
          </div>
        ) : (
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {liveEmptyIssues.map((issue) => (
              <div
                key={`${issue.rowId}-${issue.variableKey}`}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800"
              >
                <span className="w-16 font-mono text-[11px] text-zinc-500 tabular-nums">
                  Baris #{issue.rowIndex + 1}
                </span>
                <span className="w-32 truncate font-semibold text-zinc-800 dark:text-zinc-200">
                  {issue.variableLabel}
                </span>
                <input
                  type="text"
                  placeholder="Isi nilai di sini..."
                  onBlur={(e) => {
                    if (e.target.value.trim()) {
                      updateBulkCell(issue.rowId, issue.variableKey, e.target.value.trim());
                    }
                  }}
                  className="h-8 min-w-[140px] flex-1 rounded border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
                <button
                  type="button"
                  onClick={() => deleteBulkRow(issue.rowId)}
                  title="Hapus baris peserta ini"
                  className="flex h-8 w-8 items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
