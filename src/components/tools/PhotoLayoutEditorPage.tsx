import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Copy,
  Crop,
  Download,
  Frame,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minus,
  Moon,
  Plus,
  RotateCw,
  Scissors,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { QuotaUpgradeModal, type UpgradeReason } from '@/src/components/cloud/QuotaUpgradeModal';
import { createPaperConfig } from '@/src/lib/canvas/coordinate-math';
import { syncTemplateToCloud } from '@/src/lib/cloud/cloud-service';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { storageRepo } from '@/src/lib/storage';
import { createId } from '@/src/lib/utils/id';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  createSamplePhotoStarter,
  drawFramedPhotoOnCtx,
} from '@/src/lib/photo-layout/crop-renderer';
import { packPhotosIntoSheets } from '@/src/lib/photo-layout/packing';
import { exportPhotoLayoutToPdf300Dpi } from '@/src/lib/photo-layout/pdf-exporter';
import {
  DEFAULT_CROP_STATE,
  DEFAULT_PHOTO_LAYOUT_CONFIG,
  PHOTO_PAPER_PRESETS,
  PHOTO_SIZE_PRESETS,
  getActiveFrameLabel,
  getPhotoOuterBoxMm,
  getPhotoPaperDimensionsMm,
  getTotalPlacementRotationDeg,
  normalizeQuarterTurn,
  resolveItemVariant,
} from '@/src/lib/photo-layout/presets';
import type {
  PhotoCropState,
  PhotoCuttingGuideStyle,
  PhotoFrameConfig,
  PhotoGroupMode,
  PhotoItem,
  PhotoLayoutConfig,
  PhotoPaperPresetId,
  PhotoPlacement,
  PhotoSizePresetId,
  PhotoVariant,
} from '@/src/lib/photo-layout/types';
import type { TemplateRecord } from '@/src/types/template';
import { PhotoCropModal, type PhotoEditApplyPayload } from './PhotoCropModal';
import { PhotoFrameModal } from './PhotoFrameModal';
import {
  buildPhotoEditorRoute,
  type AppNavigate,
  type PhotoEditorTab,
} from '@/src/lib/routing/app-routes';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Gagal membaca file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function probeImageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1000, height: img.naturalHeight || 1000 });
    img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
    img.src = src;
  });
}

interface ReplaceTarget {
  itemId: string;
  variantId?: string;
}

interface PhotoLayoutEditorPageProps {
  templateId: string;
  routeTab: PhotoEditorTab;
  onBackDashboard: () => void;
  onNavigate: AppNavigate;
}

export function PhotoLayoutEditorPage({
  templateId,
  routeTab,
  onBackDashboard,
  onNavigate,
}: PhotoLayoutEditorPageProps) {
  const { theme, toggleTheme, toast } = useUiStore();
  const {
    user,
    subscription,
    pricing,
    signInWithGoogle,
    refreshAccount,
    getCloudUsageBytes,
    isGracefulCloudReadOnly,
  } = useAccountStore();

  const [record, setRecord] = useState<TemplateRecord | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('Tata Letak Foto');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [config, setConfig] = useState<PhotoLayoutConfig>(DEFAULT_PHOTO_LAYOUT_CONFIG);
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);

  const [sheetIdx, setSheetIdx] = useState(0);
  const [cropTarget, setCropTarget] = useState<{ itemId: string; variantId?: string | null } | null>(null);
  const [frameTargetId, setFrameTargetId] = useState<string | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const panelTab: PhotoEditorTab = routeTab;
  const setPanelTab = useCallback(
    (nextTab: PhotoEditorTab) => {
      onNavigate(buildPhotoEditorRoute(templateId, nextTab), {
        preserveScroll: true,
      });
    },
    [onNavigate, templateId]
  );

  // Canvas Zoom state
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [zoomScale, setZoomScale] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const [hoveredPlacement, setHoveredPlacement] = useState<PhotoPlacement | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const addVariantInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<ReplaceTarget | null>(null);
  const addVariantGroupIdRef = useRef<string | null>(null);

  const canvasViewportRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imagesVersion, setImagesVersion] = useState(0);
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  // Load project from IndexedDB
  useEffect(() => {
    let active = true;
    hydratedRef.current = false;
    setNotFound(false);

    storageRepo.getTemplate(templateId).then((tpl) => {
      if (!active) return;
      if (!tpl) {
        setNotFound(true);
        return;
      }
      const proj = tpl.photoLayoutProject;
      setRecord(tpl);
      setTitle(tpl.name);
      setConfig({ ...DEFAULT_PHOTO_LAYOUT_CONFIG, ...(proj?.config ?? {}) });
      setItems(proj?.items ?? []);
      setSheetIdx(0);
      setZoomMode('fit');
      hydratedRef.current = true;
    });

    return () => {
      active = false;
    };
  }, [templateId]);

  const buildUpdatedRecord = useCallback(
    (base: TemplateRecord): TemplateRecord => {
      const dims = getPhotoPaperDimensionsMm(config);
      const orientation = dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait';
      const paperPreset =
        config.paperPreset === 'a4'
          ? 'a4'
          : config.paperPreset === 'f4'
          ? 'f4'
          : 'custom';
      const paper =
        paperPreset === 'custom'
          ? createPaperConfig('custom', orientation, dims.widthMm, dims.heightMm)
          : createPaperConfig(paperPreset, orientation);

      return {
        ...base,
        kind: 'photo_layout',
        name: title.trim() || 'Tata Letak Foto Tanpa Judul',
        paper,
        photoLayoutProject: {
          config,
          items,
        },
        updatedAt: new Date().toISOString(),
      };
    },
    [title, config, items]
  );

  const persistNow = useCallback(async (): Promise<TemplateRecord | null> => {
    if (!record || !hydratedRef.current) return null;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setIsSaving(true);
    try {
      const updated = buildUpdatedRecord(record);
      await storageRepo.saveTemplate(updated);
      setRecord(updated);
      return updated;
    } finally {
      setIsSaving(false);
    }
  }, [record, buildUpdatedRecord]);

  // Debounced auto-save to IndexedDB
  useEffect(() => {
    if (!record || !hydratedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setIsSaving(true);
    saveTimerRef.current = window.setTimeout(() => {
      const updated = buildUpdatedRecord(record);
      void storageRepo.saveTemplate(updated).finally(() => setIsSaving(false));
    }, 550);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [title, config, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preload all unique image sources (primary + variants) for crisp canvas rendering
  useEffect(() => {
    let active = true;
    const urls = new Set<string>();
    for (const item of items) {
      if (item.srcDataUrl) urls.add(item.srcDataUrl);
      if (item.variants) {
        for (const v of item.variants) {
          if (v.srcDataUrl) urls.add(v.srcDataUrl);
        }
      }
    }
    const missing = Array.from(urls).filter((url) => !imageCacheRef.current.has(url));
    if (missing.length === 0) return;

    missing.forEach((src) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!active) return;
        imageCacheRef.current.set(src, img);
        setImagesVersion((v) => v + 1);
      };
      img.src = src;
    });

    return () => {
      active = false;
    };
  }, [items]);

  const layout = useMemo(() => packPhotosIntoSheets(items, config), [items, config]);
  const safeSheetIdx = Math.min(sheetIdx, Math.max(0, layout.sheets.length - 1));
  const currentSheet = layout.sheets[safeSheetIdx] ?? null;

  // Compute responsive Fit scale based on viewport container dimensions
  const baseDisplayScalePxPerMm = useMemo(() => {
    const maxMm = Math.max(layout.paperWidthMm, layout.paperHeightMm);
    return 1400 / maxMm; // crisp backing resolution for zoom up to ~200%+
  }, [layout.paperWidthMm, layout.paperHeightMm]);

  const paperAspect = layout.paperWidthMm / Math.max(1, layout.paperHeightMm);

  useEffect(() => {
    const viewport = canvasViewportRef.current;
    if (!viewport) return;
    const computeFit = () => {
      const pad = 40;
      const vw = Math.max(180, viewport.clientWidth - pad);
      const vh = Math.max(180, viewport.clientHeight - pad);
      const logicalW = layout.paperWidthMm * 3.2; // 100% baseline ≈ 672px wide for A4
      const logicalH = layout.paperHeightMm * 3.2;
      const fit = Math.min(vw / logicalW, vh / logicalH, 1.5);
      setFitScale(Math.max(0.35, Math.min(2.5, Number(fit.toFixed(2)))));
    };
    computeFit();
    const ro = new ResizeObserver(computeFit);
    ro.observe(viewport);
    return () => ro.disconnect();
  }, [layout.paperWidthMm, layout.paperHeightMm, panelTab]);

  const effectiveZoom = zoomMode === 'fit' ? fitScale : zoomScale;
  const displayWidthPx = Math.round(layout.paperWidthMm * 3.2 * effectiveZoom);
  const displayHeightPx = Math.round(displayWidthPx / Math.max(0.1, paperAspect));

  const handleZoomStep = useCallback(
    (delta: number) => {
      setZoomMode('manual');
      setZoomScale((prev) => {
        const base = zoomMode === 'fit' ? fitScale : prev;
        return Math.max(0.5, Math.min(3, Math.round((base + delta) * 20) / 20));
      });
    },
    [zoomMode, fitScale]
  );

  // Ctrl/Cmd + Wheel zoom inside canvas viewport
  useEffect(() => {
    const viewport = canvasViewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      handleZoomStep(e.deltaY < 0 ? 0.15 : -0.15);
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [handleZoomStep]);

  // Draw sheet preview with white frames, variants, clean shared-channel crop marks, and hover highlight
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const pxPerMm = baseDisplayScalePxPerMm;
    const wPx = Math.round(layout.paperWidthMm * pxPerMm);
    const hPx = Math.round(layout.paperHeightMm * pxPerMm);
    if (canvas.width !== wPx) canvas.width = wPx;
    if (canvas.height !== hPx) canvas.height = hPx;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = config.sheetBgColor || '#FFFFFF';
    ctx.fillRect(0, 0, wPx, hPx);

    if (!currentSheet) return;
    const itemById = new Map(items.map((i) => [i.id, i]));

    for (const p of currentSheet.placements) {
      const item = itemById.get(p.itemId);
      if (!item) continue;
      const variant = resolveItemVariant(item, p.variantId);
      const x = p.xMm * pxPerMm;
      const y = p.yMm * pxPerMm;
      const w = p.wMm * pxPerMm;
      const h = p.hMm * pxPerMm;

      const img = imageCacheRef.current.get(variant.srcDataUrl);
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
        ctx.fillStyle = '#E4E4E7';
        ctx.fillRect(x, y, w, h);
      }

      if (config.drawPhotoBorder) {
        ctx.strokeStyle = config.borderColor || '#CBD5E1';
        ctx.lineWidth = Math.max(0.8, 0.16 * pxPerMm);
        ctx.strokeRect(x, y, w, h);
      }

      if (config.cuttingGuides === 'dashed' || config.cuttingGuides === 'both') {
        ctx.save();
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.65)';
        ctx.lineWidth = Math.max(0.8, 0.15 * pxPerMm);
        ctx.setLineDash([2.2 * pxPerMm, 1.8 * pxPerMm]);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
    }

    // Clean outer shared-channel crop marks (print-shop style)
    if (config.cuttingGuides === 'crop_marks' || config.cuttingGuides === 'both') {
      ctx.save();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(1, 0.22 * pxPerMm);
      ctx.beginPath();
      for (const s of currentSheet.cutGuides) {
        ctx.moveTo(s.x1Mm * pxPerMm, s.y1Mm * pxPerMm);
        ctx.lineTo(s.x2Mm * pxPerMm, s.y2Mm * pxPerMm);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Subtle interactive hover highlight (click to replace photo)
    if (hoveredPlacement) {
      const hp = hoveredPlacement;
      const hx = hp.xMm * pxPerMm;
      const hy = hp.yMm * pxPerMm;
      const hw = hp.wMm * pxPerMm;
      const hh = hp.hMm * pxPerMm;
      ctx.save();
      ctx.strokeStyle = '#4F46E5';
      ctx.lineWidth = Math.max(2.2, 0.55 * pxPerMm);
      ctx.strokeRect(hx, hy, hw, hh);
      ctx.fillStyle = 'rgba(79, 70, 229, 0.08)';
      ctx.fillRect(hx, hy, hw, hh);
      ctx.restore();
    }
  }, [
    currentSheet,
    items,
    config,
    layout.paperWidthMm,
    layout.paperHeightMm,
    baseDisplayScalePxPerMm,
    imagesVersion,
    hoveredPlacement,
  ]);

  // Map pointer position over canvas to placement hit
  const hitTestCanvas = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>): PhotoPlacement | null => {
      if (!currentSheet) return null;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const xMm = ((e.clientX - rect.left) / rect.width) * layout.paperWidthMm;
      const yMm = ((e.clientY - rect.top) / rect.height) * layout.paperHeightMm;
      for (let i = currentSheet.placements.length - 1; i >= 0; i--) {
        const p = currentSheet.placements[i];
        if (xMm >= p.xMm && xMm <= p.xMm + p.wMm && yMm >= p.yMm && yMm <= p.yMm + p.hMm) {
          return p;
        }
      }
      return null;
    },
    [currentSheet, layout.paperWidthMm, layout.paperHeightMm]
  );

  // Trigger single-photo replace picker for either sidebar thumbnail or canvas click
  const openReplacePicker = useCallback((target: ReplaceTarget) => {
    replaceTargetRef.current = target;
    replaceInputRef.current?.click();
  }, []);

  const handleReplaceFileSelected = useCallback(
    async (file: File) => {
      const target = replaceTargetRef.current;
      replaceTargetRef.current = null;
      if (!target) return;
      if (!file.type.startsWith('image/')) {
        toast('Pilih file gambar berformat JPG, PNG, atau WebP.', 'info');
        return;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const dims = await probeImageSize(dataUrl);
        const cleanName = file.name.replace(/\.[^.]+$/, '');

        setItems((prev) =>
          prev.map((item) => {
            if (item.id !== target.itemId) return item;
            if (item.groupMode === 'different' && target.variantId) {
              const nextVariants = (item.variants ?? []).map((v) =>
                v.id === target.variantId
                  ? {
                      ...v,
                      name: cleanName,
                      srcDataUrl: dataUrl,
                      naturalWidth: dims.width,
                      naturalHeight: dims.height,
                      crop: { ...DEFAULT_CROP_STATE },
                    }
                  : v
              );
              const first = nextVariants[0];
              return {
                ...item,
                variants: nextVariants,
                ...(first
                  ? {
                      name: first.name,
                      srcDataUrl: first.srcDataUrl,
                      naturalWidth: first.naturalWidth,
                      naturalHeight: first.naturalHeight,
                      crop: first.crop,
                    }
                  : {}),
              };
            }
            return {
              ...item,
              name: cleanName,
              srcDataUrl: dataUrl,
              naturalWidth: dims.width,
              naturalHeight: dims.height,
              crop: { ...DEFAULT_CROP_STATE },
            };
          })
        );
        toast('Foto berhasil diganti.', 'success');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Gagal mengganti foto.', 'error');
      }
    },
    [toast]
  );

  // Add new photo group cards
  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        toast('Pilih file gambar berformat JPG, PNG, atau WebP.', 'info');
        return;
      }
      const added: PhotoItem[] = [];
      for (const file of files) {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const dims = await probeImageSize(dataUrl);
          added.push({
            id: createId(),
            name: file.name.replace(/\.[^.]+$/, ''),
            srcDataUrl: dataUrl,
            naturalWidth: dims.width,
            naturalHeight: dims.height,
            presetId: 'pasfoto_3x4',
            widthMm: 27.9,
            heightMm: 38.1,
            copies: 6,
            groupMode: 'same',
            crop: { ...DEFAULT_CROP_STATE },
          });
        } catch (err) {
          toast(err instanceof Error ? err.message : `Gagal memuat ${file.name}.`, 'error');
        }
      }
      if (added.length > 0) {
        setItems((prev) => [...prev, ...added]);
        toast(`${added.length} grup foto ditambahkan.`, 'success');
      }
    },
    [toast]
  );

  // Add multiple different photos inside a single group's `variants[]`
  const handleAddVariantsToGroup = useCallback(
    async (fileList: FileList | File[]) => {
      const groupId = addVariantGroupIdRef.current;
      addVariantGroupIdRef.current = null;
      if (!groupId) return;

      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) return;

      const newVariants: PhotoVariant[] = [];
      for (const file of files) {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const dims = await probeImageSize(dataUrl);
          newVariants.push({
            id: createId(),
            name: file.name.replace(/\.[^.]+$/, ''),
            srcDataUrl: dataUrl,
            naturalWidth: dims.width,
            naturalHeight: dims.height,
            crop: { ...DEFAULT_CROP_STATE },
          });
        } catch (err) {
          toast(err instanceof Error ? err.message : `Gagal memuat ${file.name}.`, 'error');
        }
      }
      if (newVariants.length === 0) return;

      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== groupId) return item;
          const nextVariants = [...(item.variants ?? []), ...newVariants];
          return {
            ...item,
            groupMode: 'different',
            variants: nextVariants,
            copies: Math.max(item.copies, nextVariants.length),
          };
        })
      );
      toast(`${newVariants.length} foto ditambahkan ke grup.`, 'success');
    },
    [toast]
  );

  const updateItem = (id: string, patch: Partial<PhotoItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const applyPresetToItem = (id: string, presetId: PhotoSizePresetId) => {
    const spec = PHOTO_SIZE_PRESETS.find((p) => p.id === presetId);
    if (!spec) return;
    updateItem(id, {
      presetId,
      ...(presetId !== 'custom' ? { widthMm: spec.widthMm, heightMm: spec.heightMm } : {}),
    });
  };

  const handleToggleGroupMode = (item: PhotoItem, mode: PhotoGroupMode) => {
    if ((item.groupMode ?? 'same') === mode) return;
    if (mode === 'different') {
      const existing = item.variants ?? [];
      const seeded: PhotoVariant[] =
        existing.length > 0
          ? existing
          : [
              {
                id: createId(),
                name: item.name,
                srcDataUrl: item.srcDataUrl,
                naturalWidth: item.naturalWidth,
                naturalHeight: item.naturalHeight,
                crop: { ...item.crop },
              },
            ];
      updateItem(item.id, {
        groupMode: 'different',
        variants: seeded,
        copies: Math.max(item.copies, seeded.length),
      });
    } else {
      const first = item.variants?.[0];
      updateItem(item.id, {
        groupMode: 'same',
        ...(first
          ? {
              name: first.name,
              srcDataUrl: first.srcDataUrl,
              naturalWidth: first.naturalWidth,
              naturalHeight: first.naturalHeight,
              crop: { ...first.crop },
            }
          : {}),
      });
    }
  };

  const handleDuplicateGroup = (item: PhotoItem) => {
    const dup: PhotoItem = {
      ...item,
      id: createId(),
      name: `${item.name} (Salinan)`,
      crop: { ...item.crop },
      frame: item.frame ? { ...item.frame } : undefined,
      variants: item.variants
        ? item.variants.map((v) => ({ ...v, id: createId(), crop: { ...v.crop } }))
        : undefined,
    };
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.id === item.id);
      if (idx === -1) return [...prev, dup];
      const next = [...prev];
      next.splice(idx + 1, 0, dup);
      return next;
    });
    toast('Grup foto diduplikasi.', 'success');
  };

  // Explicit card "Putar" button: rotate the entire photo tile (outer box, white frame, and image) 90° CW
  // while preserving preset size label and keeping Auto-Rotate compatible
  const handleRotateGroup = (item: PhotoItem) => {
    const nextDeg = normalizeQuarterTurn((item.tileRotationDeg ?? 0) + 90);
    updateItem(item.id, { tileRotationDeg: nextDeg });
    toast(
      nextDeg === 0
        ? 'Orientasi foto & bingkai dikembalikan ke 0°.'
        : `Foto & bingkai diputar ${nextDeg}°.`,
      'info'
    );
  };

  const handleSetGroupCopies = (item: PhotoItem, nextRaw: number) => {
    const next = Math.max(1, Math.min(200, Math.floor(nextRaw || 1)));
    if (item.groupMode === 'different') {
      const curVars = item.variants ?? [];
      updateItem(item.id, {
        copies: next,
        variants: curVars.length > next ? curVars.slice(0, next) : curVars,
      });
    } else {
      updateItem(item.id, { copies: next });
    }
  };

  const handleSyncCloud = async () => {
    if (!user) {
      try {
        await signInWithGoogle();
        toast('Berhasil masuk. Klik ikon awan lagi untuk menyinkronkan proyek foto.', 'info');
      } catch {
        toast('Masuk dengan Google terlebih dahulu untuk Cloud Sync.', 'info');
      }
      return;
    }
    if (isGracefulCloudReadOnly()) {
      setUpgradeReason('cloud_full');
      return;
    }
    setSyncingCloud(true);
    try {
      const saved = await persistNow();
      if (!saved) return;
      await syncTemplateToCloud({
        uid: user.uid,
        template: saved,
        subscription,
        pricing,
        currentUsageBytes: getCloudUsageBytes(),
      });
      await refreshAccount();
      toast(`Proyek "${saved.name}" tersinkron ke Cloud (foto asli lokal tetap utuh).`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan proyek ke Cloud.';
      toast(msg, 'error');
      if (msg.includes('Kuota') || msg.includes('baca-saja')) setUpgradeReason('cloud_full');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleExportPdf = async () => {
    if (layout.sheets.length === 0) {
      toast('Tambahkan minimal satu foto sebelum mengunduh PDF.', 'info');
      return;
    }
    setExporting(true);
    setExportProgress(`1/${layout.sheets.length}`);
    try {
      const blob = await exportPhotoLayoutToPdf300Dpi(items, config, layout, (cur, total) => {
        setExportProgress(`${cur}/${total}`);
      });
      const safeName = (title || 'TataLetakFoto').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
      triggerBlobDownload(blob, `${safeName}_${layout.sheets.length}lembar_300DPI.pdf`);
      toast(`PDF ${layout.sheets.length} lembar (300 DPI, tanpa watermark) siap dicetak.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengekspor PDF foto.', 'error');
    } finally {
      setExporting(false);
      setExportProgress('');
    }
  };

  const handleCommitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed) setTitle(trimmed);
    setEditingTitle(false);
  };

  const cropTargetItem = useMemo(
    () => (cropTarget ? items.find((i) => i.id === cropTarget.itemId) ?? null : null),
    [items, cropTarget]
  );

  const frameTargetItem = useMemo(
    () => (frameTargetId ? items.find((i) => i.id === frameTargetId) ?? null : null),
    [items, frameTargetId]
  );

  if (notFound) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <LayoutGrid className="h-10 w-10 text-zinc-400" />
        <h1 className="mt-3 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Proyek tata letak foto tidak ditemukan
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Template mungkin sudah dihapus atau berasal dari perangkat lain.
        </p>
        <button
          type="button"
          onClick={onBackDashboard}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Studio
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      {/* 3-Area Editor TopBar */}
      <header className="z-30 shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex h-12 items-center justify-between gap-2 px-2.5 sm:px-4 lg:h-14 lg:gap-3">
          {/* Zone 1: Back + Logo + Editable Title + Save Status */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:flex-initial">
            <button
              type="button"
              onClick={async () => {
                await persistNow();
                onBackDashboard();
              }}
              title="Kembali ke Studio myCertiCraft"
              className="group flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              <BrandLogo variant="mark" size="sm" className="hidden sm:inline-flex" />
            </button>

            <div className="min-w-0 flex-1 lg:max-w-[260px] lg:flex-initial">
              {editingTitle ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={handleCommitTitle}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitTitle();
                      if (e.key === 'Escape') setEditingTitle(false);
                    }}
                    className="h-8 w-full min-w-0 rounded-md border border-indigo-500 bg-white px-2 text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={handleCommitTitle}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(title);
                    setEditingTitle(true);
                  }}
                  title="Klik untuk mengganti nama proyek"
                  className="block max-w-full truncate rounded-md px-1.5 py-1 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {record ? title : 'Memuat...'}
                </button>
              )}
            </div>

            <span className="hidden text-[11px] text-zinc-400 xl:inline whitespace-nowrap">
              {isSaving ? 'Menyimpan...' : 'Tersimpan lokal'}
            </span>
          </div>

          {/* Zone 2: Live Compact Metrics on Desktop */}
          <div className="hidden items-center gap-3 text-xs text-zinc-600 tabular-nums lg:flex dark:text-zinc-400">
            <span>
              <strong className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {layout.sheets.length}
              </strong>{' '}
              lembar
              {layout.sheetsSaved > 0 && (
                <span className="ml-1 text-emerald-600 dark:text-emerald-400">
                  (hemat {layout.sheetsSaved})
                </span>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {layout.totalPlaced}
              </strong>{' '}
              foto
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Efisiensi{' '}
              <strong className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {layout.overallEfficiencyPct.toFixed(1)}%
              </strong>
            </span>
          </div>

          {/* Zone 3: Theme + Cloud Sync + Free 300 DPI PDF Export */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 sm:h-9 sm:w-9 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              disabled={syncingCloud || !record}
              onClick={handleSyncCloud}
              title="Simpan / perbarui proyek di Cloud myCertiCraft"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {syncingCloud ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudUpload className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Cloud</span>
            </button>

            <button
              type="button"
              disabled={exporting || layout.sheets.length === 0}
              onClick={handleExportPdf}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0 sm:h-9 sm:px-3.5"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{exportProgress || 'PDF...'}</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Unduh PDF 300 DPI</span>
                  <span className="sm:hidden">PDF</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleReplaceFileSelected(f);
          e.target.value = '';
        }}
      />
      <input
        ref={addVariantInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleAddVariantsToGroup(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Full-Screen Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left Sidebar: Photo Group Panel & Paper Settings */}
        <aside
          onDragOver={(e) => {
            if (panelTab !== 'photos') return;
            e.preventDefault();
            setDraggingFiles(true);
          }}
          onDragLeave={() => setDraggingFiles(false)}
          onDrop={(e) => {
            if (panelTab !== 'photos') return;
            e.preventDefault();
            setDraggingFiles(false);
            if (e.dataTransfer.files.length > 0) void handleFilesSelected(e.dataTransfer.files);
          }}
          className={`flex max-h-[45dvh] shrink-0 flex-col border-b bg-white lg:max-h-none lg:w-[376px] lg:border-r lg:border-b-0 dark:bg-zinc-950 ${
            draggingFiles
              ? 'border-indigo-500 ring-2 ring-inset ring-indigo-500/30'
              : 'border-zinc-200 dark:border-zinc-800'
          }`}
        >
          <div className="grid shrink-0 grid-cols-2 border-b border-zinc-200 bg-zinc-50/70 p-1 dark:border-zinc-800 dark:bg-zinc-900/60">
            {(
              [
                { id: 'photos', label: `Grup Foto (${items.length})` },
                { id: 'paper', label: 'Kertas & Potong' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPanelTab(t.id)}
                className={`h-8 rounded-md text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  panelTab === t.id
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {panelTab === 'photos' && (
              <>
                {/* Reference-inspired Section Header */}
                <div>
                  <div className="flex items-center justify-between border-b-2 border-zinc-900 pb-2 dark:border-zinc-100">
                    <h2 className="text-[11px] font-bold tracking-[0.14em] text-zinc-900 uppercase dark:text-zinc-100">
                      GRUP FOTO
                    </h2>
                    {items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setItems([])}
                        className="text-[11px] font-medium text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  {/* Full-width Primary Add Photo Button */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Tambah foto</span>
                  </button>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <div className="flex items-center gap-1.5">
                      <span>Contoh:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setItems(createSamplePhotoStarter('pasfoto_mix'));
                          setSheetIdx(0);
                        }}
                        className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Pasfoto
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          setItems(createSamplePhotoStarter('postcard_pack'));
                          setSheetIdx(0);
                        }}
                        className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Postcard
                      </button>
                    </div>
                    <span>Seret &amp; lepas file aktif</span>
                  </div>
                </div>

                {items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 px-4 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                    <ImagePlus className="mx-auto h-7 w-7 text-zinc-400" />
                    <p className="mt-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Belum ada grup foto
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Klik tombol &ldquo;Tambah foto&rdquo; atau jatuhkan gambar JPG, PNG, WebP di
                      sini.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {items.map((item) => {
                      const isOversized = layout.oversizedItemIds.includes(item.id);
                      const isDifferent = item.groupMode === 'different';
                      const variants = item.variants ?? [];
                      const emptySlots = isDifferent ? Math.max(0, item.copies - variants.length) : 0;
                      const frameLabel = getActiveFrameLabel(item.frame);
                      const tileRot = normalizeQuarterTurn(item.tileRotationDeg);
                      const primaryThumbRotClass =
                        tileRot === 90
                          ? 'rotate-90 scale-[1.16]'
                          : tileRot === 180
                          ? 'rotate-180'
                          : tileRot === 270
                          ? '-rotate-90 scale-[1.16]'
                          : '';
                      const slotThumbRotClass =
                        tileRot === 90
                          ? 'rotate-90 scale-[1.34]'
                          : tileRot === 180
                          ? 'rotate-180'
                          : tileRot === 270
                          ? '-rotate-90 scale-[1.34]'
                          : '';
                      const primaryThumb = isDifferent && variants[0]?.srcDataUrl
                        ? variants[0].srcDataUrl
                        : item.srcDataUrl;
                      const outer = getPhotoOuterBoxMm(item);

                      return (
                        <article
                          key={item.id}
                          className={`rounded-2xl border bg-white p-3.5 shadow-xs transition-colors dark:bg-zinc-900 ${
                            isOversized
                              ? 'border-amber-400 dark:border-amber-700'
                              : 'border-zinc-200 dark:border-zinc-800'
                          }`}
                        >
                          {/* Top Row: Thumbnail (click to replace) + Stepper + Delete + Size Dropdown */}
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                openReplacePicker(
                                  isDifferent && variants[0]
                                    ? { itemId: item.id, variantId: variants[0].id }
                                    : { itemId: item.id }
                                )
                              }
                              title="Klik untuk ganti foto"
                              className="group/thumb relative h-16 w-14 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-zinc-700 dark:bg-zinc-800"
                            >
                              <img
                                src={primaryThumb}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className={`h-full w-full object-cover transition-transform duration-200 ${primaryThumbRotClass}`}
                              />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover/thumb:opacity-100">
                                <Camera className="h-4 w-4" />
                              </span>
                            </button>

                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                {/* Copies Stepper */}
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    aria-label="Kurangi jumlah"
                                    onClick={() => handleSetGroupCopies(item, item.copies - 1)}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    max={200}
                                    aria-label="Jumlah foto"
                                    value={item.copies}
                                    onChange={(e) =>
                                      handleSetGroupCopies(item, Number(e.target.value))
                                    }
                                    className="h-8 w-12 rounded-lg border border-zinc-200 bg-white text-center font-mono text-xs font-semibold tabular-nums text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                                  />
                                  <button
                                    type="button"
                                    aria-label="Tambah jumlah"
                                    onClick={() => handleSetGroupCopies(item, item.copies + 1)}
                                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>

                                {/* Circular Delete Group Button */}
                                <button
                                  type="button"
                                  aria-label={`Hapus grup ${item.name}`}
                                  title="Hapus grup foto"
                                  onClick={() =>
                                    setItems((prev) => prev.filter((x) => x.id !== item.id))
                                  }
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              {/* Size Preset Dropdown */}
                              <select
                                value={item.presetId}
                                onChange={(e) =>
                                  applyPresetToItem(item.id, e.target.value as PhotoSizePresetId)
                                }
                                className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                              >
                                {PHOTO_SIZE_PRESETS.map((spec) => (
                                  <option key={spec.id} value={spec.id}>
                                    {spec.shortLabel}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Custom Width × Height Inputs when preset is custom */}
                          {item.presetId === 'custom' && (
                            <div className="mt-2.5 grid grid-cols-2 gap-2">
                              <label className="flex items-center justify-between gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950">
                                <span className="text-zinc-500">L</span>
                                <input
                                  type="number"
                                  min={10}
                                  max={500}
                                  step={0.5}
                                  value={item.widthMm}
                                  onChange={(e) =>
                                    updateItem(item.id, { widthMm: Number(e.target.value) || 30 })
                                  }
                                  className="w-full bg-transparent text-right font-mono tabular-nums focus:outline-none"
                                />
                                <span className="text-zinc-400">mm</span>
                              </label>
                              <label className="flex items-center justify-between gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950">
                                <span className="text-zinc-500">T</span>
                                <input
                                  type="number"
                                  min={10}
                                  max={500}
                                  step={0.5}
                                  value={item.heightMm}
                                  onChange={(e) =>
                                    updateItem(item.id, { heightMm: Number(e.target.value) || 40 })
                                  }
                                  className="w-full bg-transparent text-right font-mono tabular-nums focus:outline-none"
                                />
                                <span className="text-zinc-400">mm</span>
                              </label>
                            </div>
                          )}

                          {/* Middle Row: Same photo / Different photos Toggle */}
                          <div
                            role="group"
                            aria-label="Mode foto grup"
                            className="mt-3 grid grid-cols-2 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700"
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleGroupMode(item, 'same')}
                              className={`h-8 text-xs font-semibold transition-colors ${
                                !isDifferent
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white text-zinc-600 hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-300'
                              }`}
                            >
                              Foto sama
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleGroupMode(item, 'different')}
                              className={`h-8 border-l border-zinc-200 text-xs font-semibold transition-colors dark:border-zinc-700 ${
                                isDifferent
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white text-zinc-600 hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-300'
                              }`}
                            >
                              Foto berbeda
                            </button>
                          </div>

                          {/* Variant Slots Grid when "Foto berbeda" is active */}
                          {isDifferent && (
                            <div className="mt-2.5 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                                <span>
                                  {variants.length} / {item.copies} foto terisi
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    addVariantGroupIdRef.current = item.id;
                                    addVariantInputRef.current?.click();
                                  }}
                                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  + Tambah banyak
                                </button>
                              </div>
                              <div className="grid grid-cols-4 gap-1.5">
                                {variants.map((v) => (
                                  <div
                                    key={v.id}
                                    className="group/slot relative aspect-[3/4] overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-700"
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openReplacePicker({ itemId: item.id, variantId: v.id })
                                      }
                                      title={`Ganti ${v.name}`}
                                      className="h-full w-full"
                                    >
                                      <img
                                        src={v.srcDataUrl}
                                        alt={v.name}
                                        className={`h-full w-full object-cover transition-transform duration-200 ${slotThumbRotClass}`}
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      title="Edit crop foto ini"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCropTarget({ itemId: item.id, variantId: v.id });
                                      }}
                                      className="absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded bg-black/65 text-white opacity-0 transition-opacity group-hover/slot:opacity-100"
                                    >
                                      <Crop className="h-3 w-3" />
                                    </button>
                                    {variants.length > 1 && (
                                      <button
                                        type="button"
                                        title="Hapus foto dari grup"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const nextVars = variants.filter((x) => x.id !== v.id);
                                          updateItem(item.id, { variants: nextVars });
                                        }}
                                        className="absolute top-1 right-1 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-black/65 text-white opacity-0 transition-opacity group-hover/slot:opacity-100 hover:bg-red-600"
                                      >
                                        <X className="h-2.5 w-2.5" />
                                      </button>
                                    )}
                                  </div>
                                ))}

                                {Array.from({ length: Math.min(emptySlots, 8) }).map((_, i) => (
                                  <button
                                    key={`empty-${i}`}
                                    type="button"
                                    onClick={() => {
                                      addVariantGroupIdRef.current = item.id;
                                      addVariantInputRef.current?.click();
                                    }}
                                    title="Unggah foto ke slot ini"
                                    className="flex aspect-[3/4] flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-[10px] font-medium text-zinc-400 transition-colors hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-950"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>Isi</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Bottom Row: 4 Compact Action Buttons (Edit Foto · Bingkai · Putar · Duplikat) */}
                          <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                            <button
                              type="button"
                              onClick={() =>
                                setCropTarget({
                                  itemId: item.id,
                                  variantId: isDifferent ? variants[0]?.id ?? null : null,
                                })
                              }
                              className="flex flex-col items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white px-1 py-2 text-zinc-700 transition-colors hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                            >
                              <Crop className="h-4 w-4" />
                              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                                Edit Foto
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setFrameTargetId(item.id)}
                              className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 transition-colors ${
                                frameLabel
                                  ? 'border-indigo-500 bg-indigo-50/70 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/35 dark:text-indigo-300'
                                  : 'border-zinc-200 bg-white text-zinc-700 hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200'
                              }`}
                            >
                              <Frame className="h-4 w-4" />
                              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                                Bingkai
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRotateGroup(item)}
                              title="Putar kotak foto, bingkai & gambar 90°"
                              className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 transition-colors ${
                                tileRot !== 0
                                  ? 'border-indigo-500 bg-indigo-50/70 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/35 dark:text-indigo-300'
                                  : 'border-zinc-200 bg-white text-zinc-700 hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200'
                              }`}
                            >
                              <RotateCw className="h-4 w-4" />
                              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap tabular-nums">
                                {tileRot !== 0 ? `Putar ${tileRot}°` : 'Putar'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDuplicateGroup(item)}
                              className="flex flex-col items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white px-1 py-2 text-zinc-700 transition-colors hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                            >
                              <Copy className="h-4 w-4" />
                              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                                Duplikat
                              </span>
                            </button>
                          </div>

                          {/* Subtle meta readout when frame, tile rotation, or oversize warning is active */}
                          {(frameLabel || tileRot !== 0 || isOversized) && (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                              {(frameLabel || tileRot !== 0) && (
                                <span className="font-mono text-zinc-500 tabular-nums dark:text-zinc-400">
                                  {[
                                    frameLabel ? `Bingkai ${frameLabel}` : null,
                                    tileRot !== 0 ? `Putar ${tileRot}°` : null,
                                    `Kotak ${outer.widthMm.toFixed(1)}×${outer.heightMm.toFixed(1)} mm`,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              )}
                              {isOversized && (
                                <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  Melebihi ukuran kertas
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {panelTab === 'paper' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Ukuran Kertas
                    </label>
                    <select
                      value={config.paperPreset}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, paperPreset: e.target.value as PhotoPaperPresetId }))
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      {Object.values(PHOTO_PAPER_PRESETS).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                      <option value="custom">Kustom (mm)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Orientasi
                    </label>
                    <select
                      value={config.orientation}
                      disabled={config.paperPreset === 'custom'}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          orientation: e.target.value as PhotoLayoutConfig['orientation'],
                        }))
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                </div>

                {config.paperPreset === 'custom' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-500">Lebar (mm)</label>
                      <input
                        type="number"
                        min={40}
                        max={1000}
                        value={config.customWidthMm}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, customWidthMm: Number(e.target.value) }))
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500">Tinggi (mm)</label>
                      <input
                        type="number"
                        min={40}
                        max={1000}
                        value={config.customHeightMm}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, customHeightMm: Number(e.target.value) }))
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">Margin Tepi</span>
                    <span className="font-mono text-zinc-500 tabular-nums">{config.marginMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    value={config.marginMm}
                    onChange={(e) => setConfig((p) => ({ ...p, marginMm: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Jarak Antar Foto
                    </span>
                    <span className="font-mono text-zinc-500 tabular-nums">{config.gapMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={15}
                    step={0.5}
                    value={config.gapMm}
                    onChange={(e) => setConfig((p) => ({ ...p, gapMm: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-indigo-600"
                  />
                </div>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div>
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <RotateCw className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      Rotasi Otomatis 90° (Hemat Kertas)
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Menyelipkan blok foto lebih kecil secara rapi ke sisa ruang kertas.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.autoRotate}
                    onChange={(e) => setConfig((p) => ({ ...p, autoRotate: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Scissors className="h-3.5 w-3.5 text-zinc-500" />
                    Garis Potong Cetak
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                    {(
                      [
                        { id: 'crop_marks', label: 'Crop Marks' },
                        { id: 'both', label: 'Keduanya' },
                        { id: 'dashed', label: 'Garis Putus' },
                        { id: 'none', label: 'Tanpa Garis' },
                      ] as { id: PhotoCuttingGuideStyle; label: string }[]
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, cuttingGuides: g.id }))}
                        className={`h-8 rounded-md text-xs font-medium whitespace-nowrap ${
                          config.cuttingGuides === g.id
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <label className="flex cursor-pointer items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Garis Tipis Pembatas Foto
                    </span>
                    <input
                      type="checkbox"
                      checked={config.drawPhotoBorder}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, drawPhotoBorder: e.target.checked }))
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Warna Latar Kertas
                    </span>
                    <input
                      type="color"
                      value={config.sheetBgColor}
                      onChange={(e) => setConfig((p) => ({ ...p, sheetBgColor: e.target.value }))}
                      className="h-7 w-10 cursor-pointer rounded border border-zinc-300 bg-transparent"
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Right Full Sheet Canvas */}
        <main className="studio-canvas-bg relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Canvas Top Toolbar: Paper Info · Zoom Controls · Sheet Pagination */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/90 px-3 py-2 text-xs backdrop-blur sm:px-4 dark:border-zinc-800 dark:bg-zinc-950/80">
            <div className="min-w-0 text-zinc-600 tabular-nums dark:text-zinc-400">
              <span className="font-mono text-zinc-800 dark:text-zinc-200">
                {Math.round(layout.paperWidthMm)}×{Math.round(layout.paperHeightMm)} mm
              </span>
              {currentSheet && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>
                    {currentSheet.placements.length} foto ({currentSheet.efficiencyPct.toFixed(0)}%)
                  </span>
                </>
              )}
              <span className="mx-1.5 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">
                {hoveredPlacement ? 'Klik foto untuk mengganti' : `Sisa ${layout.wastePct.toFixed(0)}%`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Zoom Controls */}
              <div
                role="group"
                aria-label="Kontrol zoom kanvas"
                className="inline-flex items-center rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep(-0.25)}
                  title="Perkecil (Ctrl + Scroll)"
                  aria-label="Perkecil zoom"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('manual');
                    setZoomScale(1);
                  }}
                  title="Setel zoom ke 100%"
                  className="min-w-[46px] px-1 text-center font-mono text-[11px] font-semibold tabular-nums text-zinc-800 hover:text-indigo-600 dark:text-zinc-200"
                >
                  {Math.round(effectiveZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(0.25)}
                  title="Perbesar (Ctrl + Scroll)"
                  aria-label="Perbesar zoom"
                  className="flex h-7 w-7 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('fit')}
                  title="Pas layar"
                  className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-semibold transition-colors ${
                    zoomMode === 'fit'
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Pas</span>
                </button>
              </div>

              {layout.sheets.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeSheetIdx <= 0}
                    onClick={() => setSheetIdx((s) => Math.max(0, s - 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-[11px] font-medium tabular-nums">
                    {safeSheetIdx + 1}/{layout.sheets.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeSheetIdx >= layout.sheets.length - 1}
                    onClick={() => setSheetIdx((s) => Math.min(layout.sheets.length - 1, s + 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Scrollable Zoomable Canvas Viewport */}
          <div
            ref={canvasViewportRef}
            className="flex min-h-0 flex-1 overflow-auto p-5 sm:p-6"
          >
            {layout.sheets.length === 0 ? (
              <div className="m-auto max-w-sm rounded-xl border border-dashed border-zinc-300 bg-white/90 px-6 py-10 text-center dark:border-zinc-700 dark:bg-zinc-900/80">
                <ImagePlus className="mx-auto h-8 w-8 text-zinc-400" />
                <p className="mt-2.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Belum ada foto untuk ditata
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Klik &ldquo;Tambah foto&rdquo; atau pilih contoh Pasfoto / Postcard di panel kiri.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Tambah foto
                </button>
              </div>
            ) : (
              <div className="m-auto shrink-0">
                <canvas
                  ref={previewCanvasRef}
                  onMouseMove={(e) => setHoveredPlacement(hitTestCanvas(e))}
                  onMouseLeave={() => setHoveredPlacement(null)}
                  onClick={(e) => {
                    const hit = hitTestCanvas(e);
                    if (hit) {
                      openReplacePicker({ itemId: hit.itemId, variantId: hit.variantId });
                    }
                  }}
                  title={hoveredPlacement ? 'Klik untuk ganti foto ini' : undefined}
                  style={{ width: displayWidthPx, height: displayHeightPx }}
                  className={`block rounded-sm bg-white shadow-xl ring-1 ring-black/10 transition-shadow ${
                    hoveredPlacement ? 'cursor-pointer' : 'cursor-default'
                  }`}
                />
              </div>
            )}
          </div>
        </main>
      </div>

      <PhotoCropModal
        item={cropTargetItem}
        variantId={cropTarget?.variantId ?? null}
        onClose={() => setCropTarget(null)}
        onRequireUpgrade={(reason) => {
          setCropTarget(null);
          setUpgradeReason(reason);
        }}
        onApply={(id: string, payload: PhotoEditApplyPayload, variantId?: string | null) => {
          setItems((prev) =>
            prev.map((item) => {
              if (item.id !== id) return item;
              if (item.groupMode === 'different' && variantId) {
                return {
                  ...item,
                  variants: (item.variants ?? []).map((v) =>
                    v.id === variantId
                      ? {
                          ...v,
                          crop: payload.crop,
                          srcDataUrl: payload.srcDataUrl,
                          originalSrcDataUrl: payload.originalSrcDataUrl,
                          bgRemoved: payload.bgRemoved,
                          naturalWidth: payload.naturalWidth ?? v.naturalWidth,
                          naturalHeight: payload.naturalHeight ?? v.naturalHeight,
                        }
                      : v
                  ),
                };
              }
              return {
                ...item,
                crop: payload.crop,
                srcDataUrl: payload.srcDataUrl,
                originalSrcDataUrl: payload.originalSrcDataUrl,
                bgRemoved: payload.bgRemoved,
                naturalWidth: payload.naturalWidth ?? item.naturalWidth,
                naturalHeight: payload.naturalHeight ?? item.naturalHeight,
              };
            })
          );
          toast('Edit foto diterapkan.', 'success');
        }}
      />

      <PhotoFrameModal
        item={frameTargetItem}
        onClose={() => setFrameTargetId(null)}
        onApply={(id: string, frame: PhotoFrameConfig | undefined) => {
          updateItem(id, { frame });
          toast(frame ? 'Bingkai putih (mm) diterapkan.' : 'Bingkai dihapus.', 'success');
        }}
      />

      <QuotaUpgradeModal
        reason={upgradeReason}
        onClose={() => setUpgradeReason(null)}
        onNavigatePricing={() => onNavigate('/paket')}
      />
    </div>
  );
}
