import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RotateCcw,
  EyeOff,
  Eye,
  AlertTriangle,
  CheckCircle2,
  Info,
  ZoomIn,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Palette,
  Loader2,
  Lock,
  Sparkles,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import {
  COLOR_TIER_META,
  type CartFileItem,
  type ColorDetectionSettings,
  type ColorTier,
  type DocxAccuracyLevel,
} from '@/src/lib/print-calculator/types';
import { getEffectivePageTier } from '@/src/lib/print-calculator/pricing-engine';
import { generateColorHighlightOverlay } from '@/src/lib/print-calculator/analyzer';

import type { PrintFeatureKey } from '@/src/lib/print-calculator/entitlements';

interface PageInspectorModalProps {
  open: boolean;
  file: CartFileItem | null;
  colorSettings: ColorDetectionSettings;
  fullMixedPaperPreflight?: boolean;
  onRequestUpgrade?: (key: PrintFeatureKey, detail?: string) => void;
  onClose: () => void;
  onUpdatePageTier: (fileId: string, pageNumber: number, override: ColorTier | null) => void;
  onTogglePageIncluded: (fileId: string, pageNumber: number) => void;
  onResetAllOverrides: (fileId: string) => void;
}

type FilterKey = 'all' | ColorTier | 'manual' | 'excluded';
type ZoomScale = 'fit' | '100' | '150';

const TIER_ACCENT: Record<ColorTier, string> = {
  bw: 'text-zinc-700 dark:text-zinc-300',
  color_low: 'text-sky-700 dark:text-sky-400',
  color_mid: 'text-amber-700 dark:text-amber-400',
  color_high: 'text-rose-700 dark:text-rose-400',
};

const ACCURACY_STYLES: Record<
  DocxAccuracyLevel,
  { container: string; iconColor: string; label: string }
> = {
  high: {
    container:
      'border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    label: 'Akurasi Tinggi',
  },
  good: {
    container:
      'border-sky-200 bg-sky-50/70 text-sky-950 dark:border-sky-900/50 dark:bg-sky-950/25 dark:text-sky-200',
    iconColor: 'text-sky-600 dark:text-sky-400',
    label: 'Akurasi Baik',
  },
  verify: {
    container:
      'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200',
    iconColor: 'text-amber-600 dark:text-amber-400',
    label: 'Perlu Verifikasi',
  },
};

export function PageInspectorModal({
  open,
  file,
  colorSettings,
  fullMixedPaperPreflight = true,
  onRequestUpgrade,
  onClose,
  onUpdatePageTier,
  onTogglePageIncluded,
  onResetAllOverrides,
}: PageInspectorModalProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [zoomedPageNumber, setZoomedPageNumber] = useState<number | null>(null);
  const [zoomScale, setZoomScale] = useState<ZoomScale>('fit');
  const [showColorOverlay, setShowColorOverlay] = useState(false);
  const [overlayDataUrl, setOverlayDataUrl] = useState<string | null>(null);
  const [generatingOverlay, setGeneratingOverlay] = useState(false);
  const overlayCacheRef = useRef<Map<string, string>>(new Map());

  // Reset modal internal view state whenever modal closes or file switches
  useEffect(() => {
    if (!open) {
      setZoomedPageNumber(null);
      setShowColorOverlay(false);
      setOverlayDataUrl(null);
      setZoomScale('fit');
      setFilter('all');
    }
  }, [open, file?.id]);

  const stats = useMemo(() => {
    const counts = {
      all: 0,
      bw: 0,
      color_low: 0,
      color_mid: 0,
      color_high: 0,
      manual: 0,
      excluded: 0,
    };
    if (!file) return counts;
    counts.all = file.pages.length;
    for (const p of file.pages) {
      const eff = getEffectivePageTier(p, colorSettings);
      counts[eff] += 1;
      if (p.manualTierOverride !== null) counts.manual += 1;
      if (!p.included) counts.excluded += 1;
    }
    return counts;
  }, [file, colorSettings]);

  const visiblePages = useMemo(() => {
    if (!file) return [];
    return file.pages.filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'manual') return p.manualTierOverride !== null;
      if (filter === 'excluded') return !p.included;
      return getEffectivePageTier(p, colorSettings) === filter;
    });
  }, [file, filter, colorSettings]);

  const zoomedPage = useMemo(() => {
    if (!file || zoomedPageNumber === null) return null;
    return file.pages.find((p) => p.pageNumber === zoomedPageNumber) ?? null;
  }, [file, zoomedPageNumber]);

  // Navigation list inside zoom view follows visiblePages (fallback to all pages if filtered out)
  const navPages = useMemo(() => {
    if (!file) return [];
    if (zoomedPage && visiblePages.some((p) => p.pageNumber === zoomedPage.pageNumber)) {
      return visiblePages;
    }
    return file.pages;
  }, [file, visiblePages, zoomedPage]);

  const navIndex = useMemo(() => {
    if (!zoomedPage) return -1;
    return navPages.findIndex((p) => p.pageNumber === zoomedPage.pageNumber);
  }, [navPages, zoomedPage]);

  // Keyboard navigation (Left / Right arrows) when zoomed
  useEffect(() => {
    if (!open || zoomedPageNumber === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT')) return;
      if (e.key === 'ArrowLeft' && navIndex > 0) {
        e.preventDefault();
        setZoomedPageNumber(navPages[navIndex - 1].pageNumber);
      } else if (e.key === 'ArrowRight' && navIndex >= 0 && navIndex < navPages.length - 1) {
        e.preventDefault();
        setZoomedPageNumber(navPages[navIndex + 1].pageNumber);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, zoomedPageNumber, navIndex, navPages]);

  // Generate on-demand color highlight overlay when toggled ON
  useEffect(() => {
    let cancelled = false;
    if (!showColorOverlay || !zoomedPage || !file) {
      setOverlayDataUrl(null);
      setGeneratingOverlay(false);
      return;
    }

    const baseImage = zoomedPage.previewDataUrl || zoomedPage.thumbnailDataUrl;
    if (!baseImage) {
      setOverlayDataUrl(null);
      return;
    }

    const cacheKey = `${file.id}:${zoomedPage.pageNumber}:${colorSettings.rgbTolerance}:${baseImage.length}`;
    const cached = overlayCacheRef.current.get(cacheKey);
    if (cached) {
      setOverlayDataUrl(cached);
      setGeneratingOverlay(false);
      return;
    }

    setGeneratingOverlay(true);
    void generateColorHighlightOverlay(baseImage, colorSettings.rgbTolerance)
      .then((resultUrl) => {
        if (cancelled) return;
        overlayCacheRef.current.set(cacheKey, resultUrl);
        setOverlayDataUrl(resultUrl);
      })
      .catch(() => {
        if (!cancelled) setOverlayDataUrl(null);
      })
      .finally(() => {
        if (!cancelled) setGeneratingOverlay(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showColorOverlay, zoomedPage, file, colorSettings.rgbTolerance]);

  if (!file) return null;

  const filterButtons: Array<{ key: FilterKey; label: string; count: number }> = [
    { key: 'all', label: 'Semua', count: stats.all },
    { key: 'bw', label: '100% BW', count: stats.bw },
    { key: 'color_low', label: '≤30%', count: stats.color_low },
    { key: 'color_mid', label: '≤60%', count: stats.color_mid },
    { key: 'color_high', label: '>60%', count: stats.color_high },
    { key: 'manual', label: 'Koreksi Manual', count: stats.manual },
    { key: 'excluded', label: 'Dikecualikan', count: stats.excluded },
  ];

  const diag = file.docxDiagnostics;
  const diagStyle = diag ? ACCURACY_STYLES[diag.accuracyLevel] : null;

  const renderAccuracyIcon = (level: DocxAccuracyLevel, className: string) => {
    if (level === 'high') return <CheckCircle2 className={className} />;
    if (level === 'good') return <Info className={className} />;
    return <AlertTriangle className={className} />;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Rincian Halaman — ${file.fileName}`}
      subtitle={`${file.pages.length} halaman teranalisis · Warna < 1% otomatis masuk Hitam Putih · Klik pratinjau halaman untuk perbesar dan cek area warna.`}
      maxWidthClass="max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={stats.manual === 0 && stats.excluded === 0}
            onClick={() => onResetAllOverrides(file.id)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset ke Deteksi Otomatis</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            Selesai
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Google Drive Converted PDF Summary or Legacy Diagnostics Bar */}
        {file.conversionSource === 'google_drive_pdf' ? (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <strong className="font-semibold">
                {file.fileType === 'pptx'
                  ? 'PPTX dikonversi ke PDF via Google Drive'
                  : 'DOCX dikonversi ke PDF via Google Drive'}
              </strong>
              {file.detectedPaperName && (
                <>
                  <span aria-hidden="true" className="opacity-50">
                    ·
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    Kertas {file.detectedPaperName}
                    {file.detectedPaperSizeMm ? ` (${file.detectedPaperSizeMm})` : ''}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span>Warna &lt; 1% otomatis masuk Hitam Putih</span>
            </div>
          </div>
        ) : file.conversionSource === 'image_pdf' ? (
          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-950 dark:border-sky-900/50 dark:bg-sky-950/25 dark:text-sky-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <span>
              <strong>File Gambar / Foto</strong> dipindai langsung di browser dan dikemas ke PDF siap cetak. Warna &lt; 1% otomatis masuk Hitam Putih.
            </span>
          </div>
        ) : diag && diagStyle ? (
          <div className={`rounded-lg border px-3.5 py-2.5 text-xs ${diagStyle.container}`}>
            <div className="flex items-start gap-2">
              {renderAccuracyIcon(
                diag.accuracyLevel,
                `mt-0.5 h-4 w-4 shrink-0 ${diagStyle.iconColor}`
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold">{diagStyle.label}</span>
                  <span aria-hidden="true" className="opacity-50">
                    ·
                  </span>
                  <span>{diag.accuracySummary}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums opacity-85">
                  <span>
                    Kertas aktif: <strong>{diag.appliedPaperName}</strong> (
                    {diag.orientation === 'landscape' ? 'Landscape' : 'Portrait'}{' '}
                    <span className="font-mono">
                      {diag.widthMm}×{diag.heightMm} mm
                    </span>
                    )
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    Margin {diag.marginsMm.top}/{diag.marginsMm.right}/
                    {diag.marginsMm.bottom}/{diag.marginsMm.left} mm
                  </span>
                  {diag.missingFonts.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Font disubstitusi: {diag.missingFonts.join(', ')}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          file.isEstimatedLayout &&
          file.analysisNote && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{file.analysisNote}</span>
            </div>
          )
        )}

        {/* Mixed Paper / Orientation Preflight Warning */}
        {file.preflight &&
          (file.preflight.hasMixedSizes || file.preflight.hasMixedOrientation) &&
          (fullMixedPaperPreflight ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{file.preflight.warningMessage}</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onRequestUpgrade?.('mixed_paper_preflight')}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-left text-xs text-amber-950 transition-colors hover:bg-amber-100/70 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Terdeteksi campuran ukuran/orientasi kertas. Aktifkan <strong>Paket Pro</strong> untuk rincian preflight halaman.
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300">
                <Lock className="h-3 w-3" />
                Pro
              </span>
            </button>
          ))}

        {/* ZOOM LIGHTBOX VIEW vs GRID VIEW */}
        {zoomedPage ? (
          <div className="space-y-3">
            {/* Zoom Header Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomedPageNumber(null)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Kembali ke Grid</span>
                </button>

                <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
                  <button
                    type="button"
                    disabled={navIndex <= 0}
                    onClick={() => {
                      if (navIndex > 0) setZoomedPageNumber(navPages[navIndex - 1].pageNumber);
                    }}
                    title="Halaman sebelumnya (Panah Kiri)"
                    className="inline-flex h-8 items-center gap-1 px-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Sebelumnya</span>
                  </button>
                  <span className="border-x border-zinc-200 px-2.5 font-mono text-xs font-semibold text-zinc-900 tabular-nums dark:border-zinc-700 dark:text-zinc-100">
                    Hal. {zoomedPage.pageNumber}
                    <span className="ml-1 font-normal text-zinc-400">
                      ({navIndex + 1}/{navPages.length})
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={navIndex < 0 || navIndex >= navPages.length - 1}
                    onClick={() => {
                      if (navIndex >= 0 && navIndex < navPages.length - 1) {
                        setZoomedPageNumber(navPages[navIndex + 1].pageNumber);
                      }
                    }}
                    title="Halaman berikutnya (Panah Kanan)"
                    className="inline-flex h-8 items-center gap-1 px-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <span className="hidden sm:inline">Berikutnya</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Zoom Scale Switcher */}
                <div className="inline-flex h-8 items-center rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
                  {(
                    [
                      { key: 'fit', label: 'Pas Layar' },
                      { key: '100', label: '100%' },
                      { key: '150', label: '150%' },
                    ] as Array<{ key: ZoomScale; label: string }>
                  ).map((z) => (
                    <button
                      key={z.key}
                      type="button"
                      onClick={() => setZoomScale(z.key)}
                      className={`h-7 rounded-md px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        zoomScale === z.key
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-900 dark:text-indigo-300'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                      }`}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>

                {/* Color Highlight Overlay Toggle */}
                <button
                  type="button"
                  onClick={() => setShowColorOverlay((prev) => !prev)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    showColorOverlay
                      ? 'border-fuchsia-600 bg-fuchsia-600 text-white hover:bg-fuchsia-700'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                  }`}
                >
                  {generatingOverlay ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Palette className="h-3.5 w-3.5" />
                  )}
                  <span>Sorot Area Berwarna</span>
                </button>
              </div>
            </div>

            {showColorOverlay && (
              <div className="flex items-center justify-between rounded-lg border border-fuchsia-200 bg-fuchsia-50/70 px-3 py-1.5 text-[11px] text-fuchsia-950 dark:border-fuchsia-900/50 dark:bg-fuchsia-950/30 dark:text-fuchsia-200">
                <span>
                  Area <strong>magenta</strong> menandai piksel berwarna yang terdeteksi sistem,
                  sedangkan teks/area hitam putih diredupkan agar mudah diperiksa bersama pelanggan.
                </span>
                <span className="ml-2 shrink-0 font-mono tabular-nums opacity-80">
                  Toleransi RGB: {colorSettings.rgbTolerance}
                </span>
              </div>
            )}

            {/* Large Scrollable Preview Viewport */}
            <div className="flex max-h-[52vh] min-h-[300px] items-start justify-center overflow-auto rounded-xl border border-zinc-200 bg-zinc-100 p-4 dark:border-zinc-800 dark:bg-zinc-950">
              {zoomedPage.previewDataUrl || zoomedPage.thumbnailDataUrl ? (
                <img
                  src={
                    showColorOverlay && overlayDataUrl
                      ? overlayDataUrl
                      : zoomedPage.previewDataUrl || zoomedPage.thumbnailDataUrl
                  }
                  alt={`Pratinjau besar halaman ${zoomedPage.pageNumber}`}
                  referrerPolicy="no-referrer"
                  className={`rounded-md border border-zinc-300 bg-white shadow-sm dark:border-zinc-700 ${
                    zoomScale === 'fit'
                      ? 'max-h-[47vh] w-auto max-w-full object-contain'
                      : zoomScale === '100'
                        ? 'h-auto w-[620px] max-w-none'
                        : 'h-auto w-[920px] max-w-none'
                  }`}
                />
              ) : (
                <div className="flex h-64 items-center justify-center text-xs text-zinc-400">
                  Pratinjau visual tidak tersedia untuk halaman ini.
                </div>
              )}
            </div>

            {/* Inline Page Controls for Zoomed Page */}
            {(() => {
              const effTier = getEffectivePageTier(zoomedPage, colorSettings);
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    <span>
                      Cakupan warna:{' '}
                      <strong className={`font-mono ${TIER_ACCENT[effTier]}`}>
                        {zoomedPage.detectedColorPct.toFixed(2)}%
                      </strong>
                      {zoomedPage.detectedColorPct > 0 &&
                        zoomedPage.detectedColorPct < 1 &&
                        zoomedPage.manualTierOverride === null && (
                          <span className="ml-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                            (&lt; 1% → Hitam Putih)
                          </span>
                        )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Kepadatan tinta:{' '}
                      <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                        {zoomedPage.inkDensityPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Deteksi otomatis:{' '}
                      <strong className="text-zinc-900 dark:text-zinc-100">
                        {COLOR_TIER_META[zoomedPage.detectedTier].label}
                      </strong>
                    </span>
                    {zoomedPage.paperName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px]">
                          {zoomedPage.paperName}
                          {zoomedPage.orientation ? ` (${zoomedPage.orientation})` : ''}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Kategori warna halaman ${zoomedPage.pageNumber}`}
                      value={zoomedPage.manualTierOverride ?? 'auto'}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdatePageTier(
                          file.id,
                          zoomedPage.pageNumber,
                          val === 'auto' ? null : (val as ColorTier)
                        );
                      }}
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <option value="auto">
                        Otomatis ({COLOR_TIER_META[zoomedPage.detectedTier].shortLabel})
                      </option>
                      <option value="bw">Manual: 100% Hitam Putih</option>
                      <option value="color_low">Manual: Warna ≤ 30%</option>
                      <option value="color_mid">Manual: Warna ≤ 60%</option>
                      <option value="color_high">Manual: Warna &gt; 60%</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => onTogglePageIncluded(file.id, zoomedPage.pageNumber)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                        zoomedPage.included
                          ? 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                          : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      {zoomedPage.included ? (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>Ikut Dicetak</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Dikecualikan (Skip)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* AI Insights for Zoomed Page (if AI analysis was run on this file) */}
            {file.aiAnalysis && (() => {
              const aiColor = file.aiAnalysis.colorSuggestions.find(
                (s) => s.pageNumber === zoomedPage.pageNumber
              );
              const aiIsBlank = file.aiAnalysis.blankPageNumbers.includes(zoomedPage.pageNumber);
              const aiIssues = file.aiAnalysis.preflightIssues.filter(
                (i) => i.pageNumber === zoomedPage.pageNumber
              );
              if (!aiColor && !aiIsBlank && aiIssues.length === 0) return null;
              return (
                <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/25">
                  <div className="flex items-center gap-1.5 font-semibold text-indigo-800 dark:text-indigo-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Catatan AI untuk Halaman {zoomedPage.pageNumber}</span>
                  </div>
                  {aiColor && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-700 dark:text-zinc-300">
                      <span>
                        Saran warna: <strong>{COLOR_TIER_META[aiColor.suggestedTier].label}</strong> —{' '}
                        {aiColor.reason}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePageTier(file.id, zoomedPage.pageNumber, aiColor.suggestedTier)
                        }
                        className="inline-flex h-6 items-center rounded-md bg-indigo-600 px-2 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Terapkan Saran Warna
                      </button>
                    </div>
                  )}
                  {aiIsBlank && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                      <span>AI mendeteksi halaman ini kosong/hampir kosong.</span>
                      {zoomedPage.included && (
                        <button
                          type="button"
                          onClick={() => onTogglePageIncluded(file.id, zoomedPage.pageNumber)}
                          className="inline-flex h-6 items-center rounded-md border border-amber-300 bg-amber-50 px-2 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                        >
                          Kecualikan (Skip)
                        </button>
                      )}
                    </div>
                  )}
                  {aiIssues.map((iss, idx) => (
                    <p key={idx} className="text-[11px] text-zinc-700 dark:text-zinc-300">
                      <strong>{iss.title}:</strong> {iss.detail}
                    </p>
                  ))}
                </div>
              );
            })()}
          </div>
        ) : (
          <>
            {/* Filter bar */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
              {filterButtons.map((btn) => {
                const active = filter === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setFilter(btn.key)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {btn.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Page Grid */}
            {visiblePages.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Tidak ada halaman yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="grid max-h-[56vh] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
                {visiblePages.map((page) => {
                  const effTier = getEffectivePageTier(page, colorSettings);
                  const isManual = page.manualTierOverride !== null;
                  const canZoom = Boolean(page.previewDataUrl || page.thumbnailDataUrl);

                  return (
                    <div
                      key={page.pageNumber}
                      className={`flex flex-col rounded-xl border p-2.5 transition-colors ${
                        !page.included
                          ? 'border-zinc-200 bg-zinc-50/70 opacity-60 dark:border-zinc-800 dark:bg-zinc-950/60'
                          : isManual
                            ? 'border-indigo-300 bg-indigo-50/30 dark:border-indigo-800 dark:bg-indigo-950/20'
                            : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-1 text-xs">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            Hal. {page.pageNumber}
                          </span>
                          {page.paperName && (
                            <span className="ml-1.5 font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
                              {page.paperName}
                              {page.orientation === 'Landscape' ? ' L' : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5">
                          {canZoom && (
                            <button
                              type="button"
                              onClick={() => setZoomedPageNumber(page.pageNumber)}
                              title="Perbesar halaman & cek sorotan warna"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-indigo-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
                            >
                              <ZoomIn className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onTogglePageIncluded(file.id, page.pageNumber)}
                            title={
                              page.included
                                ? 'Kecualikan halaman ini'
                                : 'Sertakan kembali halaman ini'
                            }
                            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                          >
                            {page.included ? (
                              <>
                                <Eye className="h-3 w-3" />
                                <span>Cetak</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3 text-rose-500" />
                                <span className="text-rose-600 dark:text-rose-400">Skip</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Clickable Thumbnail to Open Zoom Viewer */}
                      <button
                        type="button"
                        disabled={!canZoom}
                        onClick={() => canZoom && setZoomedPageNumber(page.pageNumber)}
                        title={canZoom ? 'Klik untuk perbesar pratinjau halaman' : undefined}
                        className="group relative mb-2 flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 transition-colors hover:border-indigo-400 disabled:cursor-default dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-indigo-500"
                      >
                        {page.thumbnailDataUrl ? (
                          <>
                            <img
                              src={page.thumbnailDataUrl}
                              alt={`Pratinjau halaman ${page.pageNumber}`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                            <span className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md bg-zinc-900/75 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                              <ZoomIn className="h-3 w-3" />
                              <span>Perbesar</span>
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-zinc-400">Tanpa pratinjau</span>
                        )}
                      </button>

                      {/* Metrics */}
                      <div className="mb-2 flex items-center justify-between gap-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        <span className="truncate">
                          Warna:{' '}
                          <strong className={`font-mono ${TIER_ACCENT[effTier]}`}>
                            {page.detectedColorPct.toFixed(2)}%
                          </strong>
                          {page.detectedColorPct > 0 &&
                            page.detectedColorPct < 1 &&
                            page.manualTierOverride === null && (
                              <span
                                title="Warna kurang dari 1% otomatis masuk Hitam Putih"
                                className="ml-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400"
                              >
                                (BW)
                              </span>
                            )}
                        </span>
                        <span
                          className="shrink-0"
                          title="Total area tinta/toner termasuk hitam"
                        >
                          Tinta {page.inkDensityPct.toFixed(0)}%
                        </span>
                      </div>

                      {/* Subtle AI Hint per grid page */}
                      {file.aiAnalysis && (() => {
                        const aiColor = file.aiAnalysis.colorSuggestions.find(
                          (s) => s.pageNumber === page.pageNumber
                        );
                        const aiBlank = file.aiAnalysis.blankPageNumbers.includes(page.pageNumber);
                        if (!aiColor && !aiBlank) return null;
                        return (
                          <div className="mb-1.5 flex items-center gap-1 truncate text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300">
                            <Sparkles className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              {aiBlank
                                ? 'AI: Halaman kosong'
                                : aiColor
                                  ? `AI: Saran ${COLOR_TIER_META[aiColor.suggestedTier].shortLabel}`
                                  : ''}
                            </span>
                          </div>
                        );
                      })()}

                      {/* Manual Tier Override Selector */}
                      <select
                        aria-label={`Kategori warna halaman ${page.pageNumber}`}
                        value={page.manualTierOverride ?? 'auto'}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdatePageTier(
                            file.id,
                            page.pageNumber,
                            val === 'auto' ? null : (val as ColorTier)
                          );
                        }}
                        className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                      >
                        <option value="auto">
                          Otomatis ({COLOR_TIER_META[page.detectedTier].shortLabel})
                        </option>
                        <option value="bw">Manual: 100% Hitam Putih</option>
                        <option value="color_low">Manual: Warna ≤ 30%</option>
                        <option value="color_mid">Manual: Warna ≤ 60%</option>
                        <option value="color_high">Manual: Warna &gt; 60%</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
