import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  EyeOff,
  Info,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import {
  estimateAllColorSuggestionsSavingsIdr,
  estimateColorSuggestionSavingsIdr,
  hasAnyAiApplied,
} from '@/src/lib/print-calculator/ai-analysis-service';
import {
  COLOR_TIER_META,
  type AiPreflightSeverity,
  type CartFileItem,
  type PrintPriceProfile,
} from '@/src/lib/print-calculator/types';

interface AiAnalysisPanelProps {
  file: CartFileItem;
  profile: PrintPriceProfile;
  defaultExpanded?: boolean;
  onApplyAll: (fileId: string) => void;
  onRevertAll: (fileId: string) => void;
  onToggleColorSuggestion: (fileId: string, pageNumber: number) => void;
  onApplyAllColors: (fileId: string) => void;
  onApplyBlankExclusions: (fileId: string) => void;
  onApplyRecommendation: (fileId: string) => void;
  onApplySpkNote: (fileId: string) => void;
  onCopySpkNote: (note: string) => void;
}

const QUALITY_LABELS: Record<string, string> = {
  standard: 'Standar',
  photo: 'Foto / High-Res',
  borderless: 'Borderless',
};

const NUP_LABELS: Record<string, string> = {
  '1up': 'Normal (1-in-1)',
  '2up': '2-in-1 (Hemat)',
  '4up': '4-in-1 (Slide)',
  booklet: 'Booklet / Lipat',
};

const SEVERITY_META: Record<
  AiPreflightSeverity,
  { label: string; textClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  critical: {
    label: 'Kritis',
    textClass: 'text-rose-700 dark:text-rose-400',
    Icon: AlertOctagon,
  },
  warning: {
    label: 'Peringatan',
    textClass: 'text-amber-700 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  info: {
    label: 'Info',
    textClass: 'text-sky-700 dark:text-sky-400',
    Icon: Info,
  },
};

export function AiAnalysisPanel({
  file,
  profile,
  defaultExpanded = true,
  onApplyAll,
  onRevertAll,
  onToggleColorSuggestion,
  onApplyAllColors,
  onApplyBlankExclusions,
  onApplyRecommendation,
  onApplySpkNote,
  onCopySpkNote,
}: AiAnalysisPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const analysis = file.aiAnalysis;
  if (!analysis) return null;

  const flags = file.aiAppliedFlags;
  const anyApplied = hasAnyAiApplied(flags);
  const totalColorSavings = estimateAllColorSuggestionsSavingsIdr(file, profile);
  const allColorsApplied =
    analysis.colorSuggestions.length > 0 &&
    analysis.colorSuggestions.every((s) => flags?.colorPageNumbers.includes(s.pageNumber));
  const allBlanksApplied =
    analysis.blankPageNumbers.length > 0 &&
    analysis.blankPageNumbers.every((n) => flags?.blankPageNumbers.includes(n));

  const rec = analysis.printRecommendation;
  const recParts: string[] = [];
  if (rec.paperLabel) recParts.push(`Kertas ${rec.paperLabel}`);
  if (rec.sideMode) recParts.push(rec.sideMode === 'duplex' ? 'Bolak-Balik (Dupleks)' : '1 Sisi (Simpleks)');
  if (rec.printQualityId) recParts.push(`Kualitas ${QUALITY_LABELS[rec.printQualityId] ?? rec.printQualityId}`);
  if (rec.nupLayoutId) recParts.push(NUP_LABELS[rec.nupLayoutId] ?? rec.nupLayoutId);
  if (rec.coverLabel) recParts.push(`Cover ${rec.coverLabel}`);
  if (rec.finishingLabels.length > 0) recParts.push(`Finishing: ${rec.finishingLabels.join(', ')}`);

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-indigo-200/90 bg-indigo-50/35 dark:border-indigo-900/60 dark:bg-indigo-950/20">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Sparkles className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                Analisis AI: {analysis.documentTypeLabel}
              </span>
              <span aria-hidden="true" className="text-zinc-400">
                ·
              </span>
              <span className="font-mono text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400">
                Sampel {analysis.sampledPageNumbers.length}/{analysis.totalPages} hal.
              </span>
              {totalColorSavings > 0 && (
                <>
                  <span aria-hidden="true" className="text-zinc-400">
                    ·
                  </span>
                  <span className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                    Potensi hemat ±{formatIdr(totalColorSavings)}
                  </span>
                </>
              )}
            </div>
            <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-600 dark:text-zinc-400">
              {analysis.documentSummary}
            </p>
          </div>
          <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {anyApplied && (
            <button
              type="button"
              onClick={() => onRevertAll(file.id)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Batalkan Perubahan AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onApplyAll(file.id)}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <Check className="h-3 w-3" />
            <span>Terapkan Semua Saran</span>
          </button>
        </div>
      </div>

      {/* Expandable 4-section detail */}
      {expanded && (
        <div className="divide-y divide-indigo-200/70 border-t border-indigo-200/70 bg-white/85 text-xs dark:divide-zinc-800 dark:border-indigo-900/50 dark:bg-zinc-900/75">
          {/* 1. Filter Salah Deteksi Warna */}
          <div className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  1. Koreksi Kategori Warna
                </span>
                <span aria-hidden="true" className="text-zinc-400">
                  ·
                </span>
                <span className="text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400">
                  {analysis.colorSuggestions.length > 0
                    ? `${analysis.colorSuggestions.length} halaman disarankan koreksi`
                    : 'Kategori warna halaman sampel sudah akurat'}
                </span>
              </div>
              {analysis.colorSuggestions.length > 0 && (
                <button
                  type="button"
                  disabled={allColorsApplied}
                  onClick={() => onApplyAllColors(file.id)}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                >
                  {allColorsApplied ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Semua Koreksi Diterapkan</span>
                    </>
                  ) : (
                    <span>Terapkan Semua Koreksi</span>
                  )}
                </button>
              )}
            </div>

            {analysis.colorSuggestions.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {analysis.colorSuggestions.map((s) => {
                  const isApplied = Boolean(flags?.colorPageNumbers.includes(s.pageNumber));
                  const savingIdr = estimateColorSuggestionSavingsIdr(file, profile, s);
                  return (
                    <div
                      key={s.pageNumber}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-1.5 first:border-t-0 first:pt-0 dark:border-zinc-800/80"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
                          <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            Hal. {s.pageNumber}
                          </span>
                          <span className="text-zinc-500 dark:text-zinc-400">
                            {COLOR_TIER_META[s.currentTier].shortLabel} →{' '}
                            <strong className="text-indigo-700 dark:text-indigo-300">
                              {COLOR_TIER_META[s.suggestedTier].label}
                            </strong>
                          </span>
                          {s.isFalsePositive && (
                            <>
                              <span aria-hidden="true" className="text-zinc-400">
                                ·
                              </span>
                              <span className="font-medium text-amber-700 dark:text-amber-400">
                                Salah deteksi warna
                              </span>
                            </>
                          )}
                          {savingIdr > 0 && (
                            <>
                              <span aria-hidden="true" className="text-zinc-400">
                                ·
                              </span>
                              <span className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                                Hemat {formatIdr(savingIdr)}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                          {s.reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleColorSuggestion(file.id, s.pageNumber)}
                        className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                          isApplied
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {isApplied ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>Diterapkan</span>
                          </>
                        ) : (
                          <span>Terapkan</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Audit Preflight & Halaman Kosong */}
          <div className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  2. Audit Preflight &amp; Halaman Kosong
                </span>
                <span aria-hidden="true" className="text-zinc-400">
                  ·
                </span>
                <span className="text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400">
                  {analysis.blankPageNumbers.length} kosong · {analysis.preflightIssues.length} catatan kualitas
                </span>
              </div>
              {analysis.blankPageNumbers.length > 0 && (
                <button
                  type="button"
                  disabled={allBlanksApplied}
                  onClick={() => onApplyBlankExclusions(file.id)}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  {allBlanksApplied ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Halaman Kosong Dikecualikan</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>
                        Kecualikan Hal. {analysis.blankPageNumbers.join(', ')}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>

            {analysis.preflightIssues.length === 0 && analysis.blankPageNumbers.length === 0 ? (
              <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                Tidak ditemukan halaman kosong atau kendala kualitas visual kritis pada halaman sampel.
              </p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {analysis.preflightIssues.map((issue, idx) => {
                  const meta = SEVERITY_META[issue.severity] ?? SEVERITY_META.info;
                  const Icon = meta.Icon;
                  return (
                    <div
                      key={`${issue.category}_${issue.pageNumber ?? 'all'}_${idx}`}
                      className="flex items-start gap-2 text-[11px]"
                    >
                      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${meta.textClass}`} />
                      <div className="min-w-0 flex-1">
                        <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        {issue.pageNumber !== null && (
                          <>
                            <span aria-hidden="true" className="mx-1 text-zinc-400">
                              ·
                            </span>
                            <span className="font-mono font-semibold text-zinc-800 tabular-nums dark:text-zinc-200">
                              Hal. {issue.pageNumber}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="mx-1 text-zinc-400">
                          ·
                        </span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {issue.title}
                        </span>
                        <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">{issue.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Rekomendasi Paket Cetak */}
          <div className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  3. Rekomendasi Paket Cetak (Profil Aktif)
                </span>
              </div>
              <button
                type="button"
                disabled={Boolean(flags?.printRecommendationApplied)}
                onClick={() => onApplyRecommendation(file.id)}
                className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                  flags?.printRecommendationApplied
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
                }`}
              >
                {flags?.printRecommendationApplied ? (
                  <>
                    <Check className="h-3 w-3" />
                    <span>Spesifikasi Diterapkan</span>
                  </>
                ) : (
                  <span>Terapkan Spesifikasi</span>
                )}
              </button>
            </div>
            {recParts.length > 0 && (
              <p className="mt-1 text-[11px] font-medium text-zinc-800 dark:text-zinc-200">
                {recParts.join(' · ')}
              </p>
            )}
            <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">{rec.rationale}</p>
          </div>

          {/* 4. Catatan SPK Operator */}
          <div className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ClipboardCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  4. Catatan SPK Operator (Tanpa Harga)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onCopySpkNote(analysis.spkOperatorNote)}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Copy className="h-3 w-3" />
                  <span>Salin</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(flags?.spkNoteApplied)}
                  onClick={() => onApplySpkNote(file.id)}
                  className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                    flags?.spkNoteApplied
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
                  }`}
                >
                  {flags?.spkNoteApplied ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Aktif di SPK</span>
                    </>
                  ) : (
                    <span>Sisipkan ke SPK</span>
                  )}
                </button>
              </div>
            </div>
            <p className="mt-1 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
              {analysis.spkOperatorNote}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
