import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Trash2,
  ArrowUpRight,
  RotateCw,
  CloudUpload,
  Cloud,
  Loader2,
  Globe,
  Lock,
  ImagePlus,
  Layers,
} from 'lucide-react';
import { getTemplateKind, type TemplateRecord } from '@/src/types/template';
import { renderTemplateThumbnailBlob } from '@/src/lib/export/render-pipeline';
import { frameSvgToDataUrl } from '@/src/lib/frames/built-in-frames';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import {
  buildHolidayPresetNotes,
  buildSchoolAcademicEvents,
  formatCalendarLayoutBadge,
  getCalendarPaperDimensionsMm,
  getEffectiveCalendarSpan,
  mergeDateNotes,
} from '@/src/lib/calendar/presets';
import {
  computeCalendarPages,
  preloadCalendarMediaImages,
  renderCalendarPageToCanvas,
} from '@/src/lib/calendar/sheet-renderer';
import { normalizeCalendarConfig } from '@/src/lib/calendar/starters';
import {
  DEFAULT_PHOTO_LAYOUT_CONFIG,
  getPhotoPaperDimensionsMm,
  getTotalPlacementRotationDeg,
  resolveItemVariant,
} from '@/src/lib/photo-layout/presets';
import { packPhotosIntoSheets } from '@/src/lib/photo-layout/packing';
import { drawFramedPhotoOnCtx } from '@/src/lib/photo-layout/crop-renderer';
import type { PhotoItem } from '@/src/lib/photo-layout/types';

interface TemplateCardProps {
  template: TemplateRecord;
  onOpen: (id: string) => void;
  onDuplicate: (id: string) => void;
  onExportPack: (id: string) => void;
  onDelete: (tpl: TemplateRecord) => void;
  onSyncCloud?: (tpl: TemplateRecord) => void;
  onPublishPublic?: (tpl: TemplateRecord) => void;
  isSyncedToCloud?: boolean;
  syncing?: boolean;
  busy?: boolean;
}

type ThumbStatus = 'loading' | 'ready' | 'empty' | 'error';

function loadPreviewImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function renderPhotoLayoutThumbnailDataUrl(template: TemplateRecord): Promise<string | null> {
  const proj = template.photoLayoutProject;
  const config = { ...DEFAULT_PHOTO_LAYOUT_CONFIG, ...(proj?.config ?? {}) };
  const items: PhotoItem[] = proj?.items ?? [];
  const { widthMm, heightMm } = getPhotoPaperDimensionsMm(config);

  const maxDim = Math.max(widthMm, heightMm);
  const pxPerMm = 520 / maxDim;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(120, Math.round(widthMm * pxPerMm));
  canvas.height = Math.max(120, Math.round(heightMm * pxPerMm));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = config.sheetBgColor || '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (items.length === 0) {
    return null;
  }

  const packed = packPhotosIntoSheets(items, config);
  const sheet = packed.sheets[0];
  if (!sheet) return null;

  const itemMap = new Map(items.map((item) => [item.id, item]));
  const uniqueUrls = new Set<string>();
  for (const p of sheet.placements) {
    const item = itemMap.get(p.itemId);
    if (!item) continue;
    const variant = resolveItemVariant(item, p.variantId);
    if (variant.srcDataUrl) uniqueUrls.add(variant.srcDataUrl);
  }
  const imgMap = new Map<string, HTMLImageElement>();

  await Promise.all(
    Array.from(uniqueUrls).map(async (url) => {
      const img = await loadPreviewImage(url);
      if (img) imgMap.set(url, img);
    })
  );

  for (const p of sheet.placements) {
    const item = itemMap.get(p.itemId);
    if (!item) continue;
    const variant = resolveItemVariant(item, p.variantId);
    const img = imgMap.get(variant.srcDataUrl);

    const x = p.xMm * pxPerMm;
    const y = p.yMm * pxPerMm;
    const w = p.wMm * pxPerMm;
    const h = p.hMm * pxPerMm;

    if (img) {
      const totalRotationDeg = getTotalPlacementRotationDeg(item, p.rotated);
      drawFramedPhotoOnCtx(
        ctx,
        img,
        p.xMm,
        p.yMm,
        p.wMm,
        p.hMm,
        variant.crop,
        item.frame,
        totalRotationDeg,
        pxPerMm
      );
    } else {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(x, y, w, h);
    }

    if (config.drawPhotoBorder) {
      ctx.strokeStyle = config.borderColor || '#CBD5E1';
      ctx.lineWidth = Math.max(0.7, 0.2 * pxPerMm);
      ctx.strokeRect(x, y, w, h);
    }

    if (config.cuttingGuides === 'dashed' || config.cuttingGuides === 'both') {
      ctx.save();
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
      ctx.lineWidth = Math.max(0.6, 0.14 * pxPerMm);
      ctx.setLineDash([1.8 * pxPerMm, 1.5 * pxPerMm]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  if (config.cuttingGuides === 'crop_marks' || config.cuttingGuides === 'both') {
    ctx.save();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(0.7, 0.18 * pxPerMm);
    ctx.beginPath();
    for (const s of sheet.cutGuides) {
      ctx.moveTo(s.x1Mm * pxPerMm, s.y1Mm * pxPerMm);
      ctx.lineTo(s.x2Mm * pxPerMm, s.y2Mm * pxPerMm);
    }
    ctx.stroke();
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

async function renderCalendarThumbnailDataUrl(template: TemplateRecord): Promise<string | null> {
  const proj = template.calendarProject;
  const config = normalizeCalendarConfig(proj?.config);
  const startYear = config.year;
  const endYear = getEffectiveCalendarSpan(config) === 'academic' ? config.year + 1 : config.year;
  const baseNotes = buildHolidayPresetNotes(
    config.holidayPreset,
    startYear,
    endYear,
    config.hijriOffset
  );
  const presetNotes = proj?.includeSchoolPreset
    ? { ...baseNotes, ...buildSchoolAcademicEvents(config.year) }
    : baseNotes;
  const allNotesMap = mergeDateNotes(
    presetNotes,
    proj?.customNotes ?? {},
    proj?.disabledPresetDates ?? []
  );

  const pages = computeCalendarPages(config, allNotesMap);
  const firstPage = pages[0];
  if (!firstPage) return null;

  const imageCache = await preloadCalendarMediaImages(config);
  const { widthMm, heightMm } = getCalendarPaperDimensionsMm(config);
  const pxPerMm = 540 / Math.max(widthMm, heightMm);
  const canvas = document.createElement('canvas');
  renderCalendarPageToCanvas(canvas, config, firstPage, pxPerMm, {
    drawCutGuides: true,
    imageCache,
    showEmptyImagePlaceholder: false,
  });
  return canvas.toDataURL('image/png');
}

export function TemplateCard({
  template,
  onOpen,
  onDuplicate,
  onExportPack,
  onDelete,
  onSyncCloud,
  onPublishPublic,
  isSyncedToCloud,
  syncing,
  busy,
}: TemplateCardProps) {
  const kind = getTemplateKind(template);
  const isCertificate = kind === 'certificate';
  const [previewPageIdx, setPreviewPageIdx] = useState<number>(0);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [thumbStatus, setThumbStatus] = useState<ThumbStatus>('loading');
  const hasTwoPages = isCertificate && template.pages.length >= 2;

  const safePageIdx = hasTwoPages ? Math.min(previewPageIdx, template.pages.length - 1) : 0;

  useEffect(() => {
    if (!hasTwoPages && previewPageIdx !== 0) {
      setPreviewPageIdx(0);
    }
  }, [hasTwoPages, previewPageIdx]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setThumbUrl(null);
    setThumbStatus('loading');

    if (kind === 'certificate') {
      renderTemplateThumbnailBlob(template, safePageIdx)
        .then((blob) => {
          if (!active) return;
          if (!blob) {
            setThumbStatus('empty');
            return;
          }
          createdUrl = URL.createObjectURL(blob);
          setThumbUrl(createdUrl);
          setThumbStatus('ready');
        })
        .catch(() => {
          if (active) {
            setThumbUrl(null);
            setThumbStatus('error');
          }
        });
    } else if (kind === 'calendar') {
      renderCalendarThumbnailDataUrl(template)
        .then((dataUrl) => {
          if (!active) return;
          if (!dataUrl) {
            setThumbStatus('empty');
            return;
          }
          setThumbUrl(dataUrl);
          setThumbStatus('ready');
        })
        .catch(() => {
          if (active) {
            setThumbUrl(null);
            setThumbStatus('error');
          }
        });
    } else {
      renderPhotoLayoutThumbnailDataUrl(template)
        .then((dataUrl) => {
          if (!active) return;
          if (!dataUrl) {
            setThumbStatus('empty');
            return;
          }
          setThumbUrl(dataUrl);
          setThumbStatus('ready');
        })
        .catch(() => {
          if (active) {
            setThumbUrl(null);
            setThumbStatus('error');
          }
        });
    }

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [template, kind, safePageIdx]);

  const paperDims = useMemo(() => {
    if (kind === 'calendar') {
      const cfg = normalizeCalendarConfig(template.calendarProject?.config);
      const dims = getCalendarPaperDimensionsMm(cfg);
      return {
        label: cfg.paperPreset.toUpperCase(),
        widthMm: dims.widthMm,
        heightMm: dims.heightMm,
        orientation: dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait',
      };
    }
    if (kind === 'photo_layout') {
      const cfg = {
        ...DEFAULT_PHOTO_LAYOUT_CONFIG,
        ...(template.photoLayoutProject?.config ?? {}),
      };
      const dims = getPhotoPaperDimensionsMm(cfg);
      return {
        label: cfg.paperPreset.toUpperCase(),
        widthMm: dims.widthMm,
        heightMm: dims.heightMm,
        orientation: dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait',
      };
    }
    return {
      label: template.paper.preset.toUpperCase(),
      widthMm: template.paper.widthMm,
      heightMm: template.paper.heightMm,
      orientation: template.paper.orientation,
    };
  }, [kind, template]);

  const activePage = isCertificate ? template.pages[safePageIdx] ?? template.pages[0] : undefined;
  const fallbackFrameUrl =
    isCertificate && activePage?.background.type === 'frame'
      ? frameSvgToDataUrl(
          activePage.background.frameId,
          template.paper.logicalWidth,
          template.paper.logicalHeight,
          activePage.background.accentColor,
          activePage.background.bgColor
        )
      : null;

  const varCount = isCertificate ? getActiveVariableKeys(template).size : 0;
  const totalPhotoCopies =
    kind === 'photo_layout'
      ? (template.photoLayoutProject?.items ?? []).reduce((sum, item) => {
          if (item.groupMode === 'different') {
            return sum + (item.variants ?? []).filter((v) => Boolean(v.srcDataUrl)).length;
          }
          return sum + Math.max(0, Math.floor(item.copies || 0));
        }, 0)
      : 0;
  const calendarModeLabel =
    kind === 'calendar'
      ? formatCalendarLayoutBadge(template.calendarProject?.config ?? {})
      : '';

  const parsedUpdated = new Date(template.updatedAt);
  const updatedLabel = Number.isNaN(parsedUpdated.getTime())
    ? 'Baru saja'
    : new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(parsedUpdated);

  const isActionDisabled = Boolean(syncing || busy);

  return (
    <article className="studio-surface group flex min-w-0 flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:border-zinc-300 hover:shadow-[0_10px_28px_-14px_rgba(15,23,42,0.14)] dark:hover:border-zinc-700 dark:hover:shadow-[0_12px_30px_-14px_rgba(0,0,0,0.5)]">
      <div className="studio-canvas-bg relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-zinc-200/80 p-5 dark:border-zinc-800/85">
        <button
          type="button"
          onClick={() => onOpen(template.id)}
          aria-label={`Buka editor untuk ${template.name}`}
          className="flex h-full w-full items-center justify-center focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <div
            className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-md border border-black/10 bg-white shadow-sm transition-transform duration-200 group-hover:scale-[1.025]"
            style={{
              aspectRatio: `${paperDims.widthMm} / ${paperDims.heightMm}`,
              height: paperDims.orientation === 'portrait' ? '100%' : 'auto',
              width: paperDims.orientation === 'landscape' ? '92%' : 'auto',
            }}
          >
            {thumbUrl && thumbStatus === 'ready' ? (
              <img
                src={thumbUrl}
                alt={
                  isCertificate
                    ? `Pratinjau ${template.name} Halaman ${safePageIdx + 1}`
                    : `Pratinjau ${template.name}`
                }
                referrerPolicy="no-referrer"
                onError={() => {
                  setThumbUrl(null);
                  setThumbStatus('error');
                }}
                className="h-full w-full object-contain"
              />
            ) : fallbackFrameUrl ? (
              <img
                src={fallbackFrameUrl}
                alt={`Bingkai ${template.name}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-80"
              />
            ) : kind === 'photo_layout' && totalPhotoCopies === 0 ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-zinc-50 px-2 text-center text-[11px] text-zinc-400">
                <ImagePlus className="h-5 w-5 text-zinc-300" />
                <span>Belum ada foto</span>
              </div>
            ) : thumbStatus === 'loading' ? (
              <div className="flex h-full w-full items-center justify-center bg-zinc-50 text-xs text-zinc-400">
                Memuat pratinjau...
              </div>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-zinc-50 px-2 text-center text-[11px] text-zinc-400">
                <Layers className="h-5 w-5 text-zinc-300" />
                <span>{paperDims.label}</span>
              </div>
            )}
          </div>
        </button>

        {/* Quick Flip Page 1 / Page 2 for Duplex Certificates */}
        {hasTwoPages && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPreviewPageIdx((p) => (p === 0 ? 1 : 0));
            }}
            aria-label={
              safePageIdx === 0
                ? `Lihat halaman 2 untuk ${template.name}`
                : `Kembali ke halaman 1 untuk ${template.name}`
            }
            title={safePageIdx === 0 ? 'Intip Halaman 2 (Belakang)' : 'Kembali ke Halaman 1'}
            className="absolute right-2.5 bottom-2.5 inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200/90 bg-white/95 px-2.5 text-[11px] font-semibold text-zinc-700 shadow-sm backdrop-blur transition-colors hover:border-indigo-500 hover:text-indigo-700 sm:h-7 sm:px-2 dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200"
          >
            <RotateCw className="h-3 w-3" />
            <span>{safePageIdx === 0 ? 'Hal. 1 → 2' : 'Hal. 2 → 1'}</span>
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between p-5">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onOpen(template.id)}
            className="group/title flex w-full items-start justify-between gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-md"
          >
            <h3 className="min-w-0 line-clamp-2 break-words text-[15px] font-semibold leading-snug tracking-[-0.01em] text-zinc-900 transition-colors group-hover/title:text-indigo-600 dark:text-zinc-100 dark:group-hover/title:text-indigo-400">
              {template.name}
            </h3>
            <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover/title:translate-x-0.5 group-hover/title:-translate-y-0.5 group-hover/title:text-indigo-600 dark:group-hover/title:text-indigo-400" />
          </button>

          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
            {kind === 'certificate' ? (
              <>
                <span>{template.pages.length} Halaman</span>
                <span aria-hidden="true">·</span>
                <span>
                  {paperDims.label} ({Math.round(paperDims.widthMm)}×{Math.round(paperDims.heightMm)}{' '}
                  mm)
                </span>
                <span aria-hidden="true">·</span>
                <span>{varCount} Variabel</span>
              </>
            ) : kind === 'calendar' ? (
              <>
                <span>Kalender</span>
                <span aria-hidden="true">·</span>
                <span>
                  {paperDims.label} ({Math.round(paperDims.widthMm)}×{Math.round(paperDims.heightMm)}{' '}
                  mm)
                </span>
                <span aria-hidden="true">·</span>
                <span>{calendarModeLabel}</span>
              </>
            ) : (
              <>
                <span>Tata Letak Foto</span>
                <span aria-hidden="true">·</span>
                <span>
                  {paperDims.label} ({Math.round(paperDims.widthMm)}×{Math.round(paperDims.heightMm)}{' '}
                  mm)
                </span>
                <span aria-hidden="true">·</span>
                <span>{totalPhotoCopies} Foto</span>
              </>
            )}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3.5 dark:border-zinc-800/80">
          <span className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            Diubah {updatedLabel}
          </span>

          <div className="flex items-center gap-1">
            {isCertificate && onPublishPublic && (
              <button
                type="button"
                disabled={isActionDisabled}
                onClick={() => onPublishPublic(template)}
                aria-label={
                  template.isRemixLocked
                    ? `Proteksi Remix aktif pada ${template.name}`
                    : `Bagikan ${template.name} ke Galeri Publik`
                }
                title={
                  template.isRemixLocked
                    ? 'Salinan Galeri Publik (Proteksi Remix: tidak dapat dipublikasikan ulang)'
                    : 'Bagikan ke Galeri Template Publik & Raih Komisi'
                }
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-50 sm:h-8 sm:w-8 ${
                  template.isRemixLocked
                    ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30'
                    : 'text-zinc-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-zinc-400 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400'
                }`}
              >
                {template.isRemixLocked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {onSyncCloud && (
              <button
                type="button"
                disabled={isActionDisabled}
                onClick={() => onSyncCloud(template)}
                aria-label={
                  isSyncedToCloud
                    ? `Perbarui salinan Cloud untuk ${template.name}`
                    : `Sinkronkan ${template.name} ke Cloud`
                }
                title={
                  isSyncedToCloud
                    ? 'Perbarui Salinan di Cloud myCertiCraft'
                    : 'Sinkronkan ke Cloud myCertiCraft'
                }
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-50 sm:h-8 sm:w-8 ${
                  isSyncedToCloud
                    ? 'text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-indigo-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400'
                }`}
              >
                {syncing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isSyncedToCloud ? (
                  <Cloud className="h-3.5 w-3.5" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              disabled={isActionDisabled}
              onClick={() => onDuplicate(template.id)}
              aria-label={`Duplikat template ${template.name}`}
              title="Duplikat Template"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50 sm:h-8 sm:w-8 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {isCertificate && (
              <button
                type="button"
                disabled={isActionDisabled}
                onClick={() => onExportPack(template.id)}
                aria-label={`Ekspor .certpack untuk ${template.name}`}
                title="Ekspor .certpack"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50 sm:h-8 sm:w-8 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={isActionDisabled}
              onClick={() => onDelete(template)}
              aria-label={`Hapus template ${template.name}`}
              title="Hapus Template"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 sm:h-8 sm:w-8 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
