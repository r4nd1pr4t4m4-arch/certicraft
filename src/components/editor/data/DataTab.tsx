import { useEffect, useMemo, useState } from 'react';
import {
  User,
  Users,
  Upload,
  Trash2,
  ArrowRight,
  Eye,
  FileSpreadsheet,
  Type,
  Loader2,
} from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { formatCounter } from '@/src/lib/variables/counter';
import { formatIndonesianDate, toIsoDateInputValue } from '@/src/lib/variables/date-id';
import { isLikelyNameKey, normalizeIndonesianName } from '@/src/lib/utils/indonesian-name';
import { optimizeParticipantPhotoBlob } from '@/src/lib/excel/photo-zip';
import { VariableConfigPanel } from './VariableConfigPanel';
import { ExcelUploadWizard } from './ExcelUploadWizard';
import { BulkDataTablePanel } from './BulkDataTablePanel';
import { LivePreviewPane } from './LivePreviewPane';

const MAX_SINGLE_PHOTO_BYTES = 25 * 1024 * 1024;

function useIsDesktopLg(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

interface DataTabProps {
  onNavigate?: (path: string) => void;
}

export function DataTab({ onNavigate }: DataTabProps) {
  const template = useEditorStore((s) => s.template);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);

  const mode = useSessionStore((s) => s.mode);
  const setMode = useSessionStore((s) => s.setMode);
  const singleValues = useSessionStore((s) => s.singleValues);
  const singlePhotoAssets = useSessionStore((s) => s.singlePhotoAssets);
  const bulkRows = useSessionStore((s) => s.bulkRows);
  const previewIndex = useSessionStore((s) => s.previewIndex);
  const setSingleValue = useSessionStore((s) => s.setSingleValue);
  const setSinglePhoto = useSessionStore((s) => s.setSinglePhoto);

  const toast = useUiStore((s) => s.toast);

  const [leftSection, setLeftSection] = useState<'input' | 'config'>('input');
  const [mobilePane, setMobilePane] = useState<'form' | 'preview'>('form');
  const [uploadingPhotoKey, setUploadingPhotoKey] = useState<string | null>(null);
  const isDesktopLg = useIsDesktopLg();

  const activeKeys = useMemo(
    () => (template ? getActiveVariableKeys(template) : new Set<string>()),
    [template]
  );

  const recipientVars = useMemo(() => {
    if (!template) return [];
    return Object.values(template.variables).filter(
      (v) => v.scope === 'recipient' && activeKeys.has(v.key)
    );
  }, [template, activeKeys]);

  const globalVars = useMemo(() => {
    if (!template) return [];
    return Object.values(template.variables).filter(
      (v) => v.scope === 'global' && activeKeys.has(v.key)
    );
  }, [template, activeKeys]);

  if (!template) return null;

  const shouldMountPreview = isDesktopLg || mobilePane === 'preview';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      {/* Mobile-only View Switcher (Formulir & Data vs Pratinjau Sertifikat) — prevents vertical squishing */}
      <div className="shrink-0 border-b border-zinc-200 bg-white px-3 py-2 lg:hidden dark:border-zinc-800 dark:bg-zinc-950">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-900">
          <button
            type="button"
            aria-pressed={mobilePane === 'form'}
            onClick={() => setMobilePane('form')}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md transition-colors whitespace-nowrap ${
              mobilePane === 'form'
                ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Formulir &amp; Data</span>
          </button>
          <button
            type="button"
            aria-pressed={mobilePane === 'preview'}
            onClick={() => setMobilePane('preview')}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md tabular-nums transition-colors whitespace-nowrap ${
              mobilePane === 'preview'
                ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>
              Pratinjau
              {mode === 'bulk' && bulkRows.length > 0
                ? ` (${Math.min(previewIndex + 1, bulkRows.length)}/${bulkRows.length})`
                : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Left Column: Mode Switcher + Forms / Variable Config */}
      <section
        className={`${
          mobilePane === 'form' ? 'flex' : 'hidden'
        } min-h-0 w-full flex-1 flex-col bg-[#F9F9F8] lg:flex lg:w-[440px] lg:flex-initial lg:shrink-0 lg:border-r lg:border-zinc-200 dark:bg-zinc-950 lg:dark:border-zinc-800`}
      >
        {/* Sub-navigation: Isi Data vs Atur Variabel */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3.5 py-2.5 sm:px-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-900">
            <button
              type="button"
              aria-pressed={leftSection === 'input'}
              onClick={() => setLeftSection('input')}
              className={`h-8 rounded-md transition-colors whitespace-nowrap ${
                leftSection === 'input'
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
              }`}
            >
              Isi Data Peserta
            </button>
            <button
              type="button"
              aria-pressed={leftSection === 'config'}
              onClick={() => setLeftSection('config')}
              className={`h-8 rounded-md tabular-nums transition-colors whitespace-nowrap ${
                leftSection === 'config'
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
              }`}
            >
              Variabel ({activeKeys.size})
            </button>
          </div>
        </div>

        <div className="pb-safe min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-4">
          {leftSection === 'config' ? (
            <VariableConfigPanel />
          ) : (
            <>
              {/* Mode Switcher: Satuan vs Massal Excel */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={mode === 'single'}
                  onClick={() => setMode('single')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'single'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  <User className="h-4 w-4 shrink-0" />
                  <span>Mode Satuan</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'bulk'}
                  onClick={() => setMode('bulk')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'bulk'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  <Users className="h-4 w-4 shrink-0" />
                  <span>Mode Massal</span>
                </button>
              </div>

              {/* Single Mode Form */}
              {mode === 'single' ? (
                <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Formulir Penerima (Satuan)
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        const nameVars = recipientVars.filter(
                          (v) => v.type === 'text' && isLikelyNameKey(v.key)
                        );
                        const targets =
                          nameVars.length > 0
                            ? nameVars
                            : recipientVars.filter((v) => v.type === 'text').slice(0, 1);
                        let changed = 0;
                        for (const v of targets) {
                          const raw = singleValues[v.key] ?? '';
                          if (!raw.trim()) continue;
                          const next = normalizeIndonesianName(raw);
                          if (next !== raw) {
                            setSingleValue(v.key, next);
                            changed += 1;
                          }
                        }
                        toast(
                          changed > 0
                            ? 'Nama & gelar Indonesia berhasil dirapikan.'
                            : 'Format nama & gelar sudah rapi.',
                          'success'
                        );
                      }}
                      title="Rapikan kapitalisasi nama & gelar akademik Indonesia"
                      className="inline-flex h-7 items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Type className="h-3 w-3" />
                      <span>Rapikan Gelar</span>
                    </button>
                  </div>

                  {recipientVars.length === 0 ? (
                    <p className="py-4 text-xs text-zinc-500 dark:text-zinc-400">
                      Semua variabel saat ini berstatus Global. Ubah ke &ldquo;Per Penerima&rdquo;
                      pada tab Variabel jika ingin diisi per peserta.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {recipientVars.map((v) => {
                        const inputId = `single-var-${v.key}`;
                        const isUploadingThisPhoto = uploadingPhotoKey === v.key;
                        return (
                          <div key={v.key}>
                            <label
                              htmlFor={v.type === 'image' ? undefined : inputId}
                              className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                            >
                              <span className="truncate">
                                {v.displayLabel}
                                {v.required && <span className="ml-0.5 text-red-500">*</span>}
                              </span>
                              <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                                {`{{${v.key}}}`}
                              </span>
                            </label>

                            {v.type === 'image' ? (
                              <div className="mt-1.5 flex items-center gap-2">
                                <label
                                  className={`inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 text-xs font-medium text-zinc-700 hover:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 ${
                                    uploadingPhotoKey
                                      ? 'pointer-events-none opacity-60'
                                      : 'cursor-pointer'
                                  }`}
                                >
                                  {isUploadingThisPhoto ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Upload className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {isUploadingThisPhoto
                                      ? 'Memproses Foto...'
                                      : singlePhotoAssets[v.key]
                                      ? 'Ganti Foto Peserta'
                                      : 'Unggah Foto Peserta'}
                                  </span>
                                  <input
                                    type="file"
                                    disabled={Boolean(uploadingPhotoKey)}
                                    accept="image/png,image/jpeg,image/webp"
                                    onChange={async (e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!f || uploadingPhotoKey) return;
                                      if (f.size > MAX_SINGLE_PHOTO_BYTES) {
                                        toast('Ukuran foto terlalu besar (maksimum 25 MB).', 'error');
                                        return;
                                      }
                                      setUploadingPhotoKey(v.key);
                                      try {
                                        const optimized = await optimizeParticipantPhotoBlob(f, f.name);
                                        setSinglePhoto(v.key, optimized);
                                        toast(`Foto untuk "${v.displayLabel}" berhasil dipasang.`, 'success');
                                      } catch (err) {
                                        toast(
                                          err instanceof Error
                                            ? err.message
                                            : 'File foto tidak valid atau rusak.',
                                          'error'
                                        );
                                      } finally {
                                        setUploadingPhotoKey(null);
                                      }
                                    }}
                                    className="hidden"
                                  />
                                </label>
                                {singlePhotoAssets[v.key] && (
                                  <button
                                    type="button"
                                    onClick={() => setSinglePhoto(v.key, null)}
                                    title="Hapus foto"
                                    aria-label={`Hapus foto ${v.displayLabel}`}
                                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-red-600 dark:border-zinc-700"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ) : v.type === 'date' ? (
                              <div className="mt-1 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                                <input
                                  id={inputId}
                                  type="date"
                                  value={toIsoDateInputValue(singleValues[v.key])}
                                  onChange={(e) => setSingleValue(v.key, e.target.value)}
                                  className="h-9 w-full flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                                />
                                {singleValues[v.key] && (
                                  <span className="text-[11px] text-zinc-500">
                                    {formatIndonesianDate(singleValues[v.key], v.dateConfig?.format)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <input
                                id={inputId}
                                type="text"
                                maxLength={500}
                                value={singleValues[v.key] ?? ''}
                                onChange={(e) => setSingleValue(v.key, e.target.value)}
                                placeholder={
                                  v.type === 'counter' && v.counterConfig
                                    ? `Otomatis: ${formatCounter(v.counterConfig, 0)}`
                                    : `Masukkan ${v.displayLabel}...`
                                }
                                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <ExcelUploadWizard onNavigate={onNavigate} />
                  <BulkDataTablePanel />
                </>
              )}

              {/* Quick Global summary shortcut */}
              {globalVars.length > 0 && (
                <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Ringkasan Variabel Global ({globalVars.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setLeftSection('config')}
                      className="text-xs font-semibold text-indigo-600 hover:underline whitespace-nowrap dark:text-indigo-400"
                    >
                      Ubah Global
                    </button>
                  </div>
                  <div className="mt-2 space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                    {globalVars.slice(0, 4).map((gv) => (
                      <div key={gv.key} className="flex justify-between gap-2">
                        <span className="shrink-0 text-zinc-500">{gv.displayLabel}</span>
                        <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                          {gv.type === 'date'
                            ? formatIndonesianDate(gv.globalValue, gv.dateConfig?.format) || '—'
                            : gv.globalValue || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pb-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setMobilePane('preview')}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 lg:hidden dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
                >
                  <Eye className="h-4 w-4" />
                  <span>Lihat Pratinjau Sertifikat</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('export')}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  <span>Lanjut ke Tab 3: Ekspor HD</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Right Column: Live Certificate Preview (only mounted on desktop or when Pratinjau is active on mobile) */}
      <section
        className={`${
          mobilePane === 'preview' ? 'flex' : 'hidden'
        } min-h-0 flex-1 flex-col overflow-hidden lg:flex`}
      >
        {shouldMountPreview && <LivePreviewPane onNavigate={onNavigate} />}
      </section>
    </div>
  );
}
