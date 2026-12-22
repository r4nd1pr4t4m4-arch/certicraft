import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  Copy,
  ImagePlus,
  Layers,
  Move,
  PanelLeft,
  PanelRight,
  PanelTop,
  Plus,
  RotateCcw,
  RotateCw,
  Slash,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CALENDAR_THEMES,
  MAX_CALENDAR_PAGE_IMAGES,
  getEffectiveCalendarMedia,
  getEffectivePageMediaStyle,
  getStoredPageImages,
} from '@/src/lib/calendar/presets';
import {
  computeCalendarSlotBoxes,
  computeCollageTileBoxes,
  drawCroppedCalendarImage,
  type CalendarPageLayout,
} from '@/src/lib/calendar/sheet-renderer';
import type {
  CalendarCollageLayout,
  CalendarConfig,
  CalendarImageAsset,
  CalendarImageScope,
  CalendarImageSlot,
  CalendarLogoAsset,
  CalendarMediaConfig,
  CalendarOverlayMode,
  CalendarPageMediaLayout,
} from '@/src/lib/calendar/types';

interface CalendarMediaTabProps {
  config: CalendarConfig;
  pages: CalendarPageLayout[];
  activePageIdx: number;
  imageCache: Map<string, HTMLImageElement>;
  imagesVersion: number;
  onSelectPage: (pageIdx: number) => void;
  onUpdateMedia: (updater: (prev: CalendarMediaConfig) => CalendarMediaConfig) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function createImageAssetId(): string {
  return `cal_img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function readAndResizeImageFile(
  file: File,
  opts: { maxEdge: number; preserveAlpha: boolean }
): Promise<{
  srcDataUrl: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar berformat JPG, PNG, atau WebP.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran file maksimal 15 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Gagal membaca file gambar.'));
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak valid atau rusak.'));
    el.src = rawDataUrl;
  });

  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;
  const maxDim = Math.max(srcW, srcH);
  const scale = maxDim > opts.maxEdge ? opts.maxEdge / maxDim : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      srcDataUrl: rawDataUrl,
      name: file.name,
      naturalWidth: srcW,
      naturalHeight: srcH,
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (!opts.preserveAlpha) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const mime = opts.preserveAlpha ? 'image/png' : 'image/jpeg';
  const outUrl = opts.preserveAlpha
    ? canvas.toDataURL(mime)
    : canvas.toDataURL(mime, 0.88);

  return {
    srcDataUrl: outUrl,
    name: file.name,
    naturalWidth: targetW,
    naturalHeight: targetH,
  };
}

const SLOT_OPTIONS: {
  id: CalendarImageSlot;
  label: string;
  shortLabel: string;
  icon: typeof Slash;
}[] = [
  { id: 'none', label: 'Tanpa', shortLabel: '—', icon: Slash },
  { id: 'top', label: 'Atas', shortLabel: 'Atas', icon: PanelTop },
  { id: 'left', label: 'Kiri', shortLabel: 'Kiri', icon: PanelLeft },
  { id: 'right', label: 'Kanan', shortLabel: 'Kanan', icon: PanelRight },
  { id: 'background', label: 'Latar', shortLabel: 'Latar', icon: Layers },
];

const OVERLAY_OPTIONS: { id: CalendarOverlayMode; label: string }[] = [
  { id: 'none', label: 'Tanpa' },
  { id: 'dark', label: 'Gelap' },
  { id: 'light', label: 'Terang' },
  { id: 'theme', label: 'Tema' },
];

const COLLAGE_OPTIONS: { id: CalendarCollageLayout; label: string }[] = [
  { id: 'auto', label: 'Otomatis' },
  { id: 'row', label: 'Sejajar' },
  { id: 'column', label: 'Bertumpuk' },
  { id: 'feature', label: 'Sorotan' },
];

function getSlotShortLabel(slot: CalendarImageSlot): string {
  return SLOT_OPTIONS.find((s) => s.id === slot)?.shortLabel ?? '—';
}

function getDefaultPerImageStyle(slot: CalendarImageSlot) {
  if (slot === 'background') {
    return {
      opacity: 0.28,
      overlayMode: 'light' as CalendarOverlayMode,
      overlayOpacity: 0.35,
      borderRadiusMm: 0,
    };
  }
  return {
    opacity: 1,
    overlayMode: 'none' as CalendarOverlayMode,
    overlayOpacity: 0.35,
    borderRadiusMm: 2.2,
  };
}

export function CalendarMediaTab({
  config,
  pages,
  activePageIdx,
  imageCache,
  imagesVersion,
  onSelectPage,
  onUpdateMedia,
  onToast,
}: CalendarMediaTabProps) {
  const media = useMemo(() => getEffectiveCalendarMedia(config), [config]);
  const pageStyle = useMemo(
    () => getEffectivePageMediaStyle(media, activePageIdx),
    [media, activePageIdx]
  );
  const theme = CALENDAR_THEMES[config.themeId] ?? CALENDAR_THEMES.classic;
  const slotBoxes = useMemo(
    () => computeCalendarSlotBoxes(config, activePageIdx),
    [config, activePageIdx]
  );
  const activeImages = useMemo(
    () => getStoredPageImages(media, activePageIdx),
    [media, activePageIdx]
  );
  const activePage = pages[activePageIdx];

  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const safeSelectedIdx =
    activeImages.length > 0 ? Math.min(selectedImgIdx, activeImages.length - 1) : 0;
  const activeImage = activeImages[safeSelectedIdx] ?? null;

  // Keep selected index valid when switching pages or deleting images
  useEffect(() => {
    if (activeImages.length === 0) {
      setSelectedImgIdx(0);
    } else if (selectedImgIdx >= activeImages.length) {
      setSelectedImgIdx(activeImages.length - 1);
    }
  }, [activeImages.length, activePageIdx, selectedImgIdx]);

  const addPhotosInputRef = useRef<HTMLInputElement>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement>(null);
  const leftLogoInputRef = useRef<HTMLInputElement>(null);
  const rightLogoInputRef = useRef<HTMLInputElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isDropHover, setIsDropHover] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingLogoSide, setUploadingLogoSide] = useState<'left' | 'right' | null>(null);

  // Compute exact tile box for the currently selected image in the collage
  const activeTileBox = useMemo(() => {
    if (!slotBoxes.imageBox || activeImages.length === 0) return slotBoxes.imageBox;
    const tiles = computeCollageTileBoxes(
      slotBoxes.imageBox,
      activeImages.length,
      pageStyle.collageLayout ?? 'auto',
      pageStyle.collageGapMm ?? 2.2
    );
    return tiles[safeSelectedIdx] ?? slotBoxes.imageBox;
  }, [
    slotBoxes.imageBox,
    activeImages.length,
    pageStyle.collageLayout,
    pageStyle.collageGapMm,
    safeSelectedIdx,
  ]);

  const previewAspect = useMemo(() => {
    if (!activeTileBox || activeTileBox.hMm <= 0) return 16 / 9;
    const raw = activeTileBox.wMm / activeTileBox.hMm;
    return Math.max(0.62, Math.min(2.6, raw));
  }, [activeTileBox]);

  // Mutate active page layout style (per-page if slotScope === 'per_page', else global)
  const mutateActiveStyle = (
    updater: (prev: CalendarPageMediaLayout) => CalendarPageMediaLayout
  ) => {
    onUpdateMedia((prev) => {
      const currentStyle = getEffectivePageMediaStyle(prev, activePageIdx);
      const nextStyle = updater(currentStyle);
      if (prev.slotScope === 'per_page' && pages.length > 1) {
        return {
          ...prev,
          pageLayouts: {
            ...(prev.pageLayouts ?? {}),
            [activePageIdx]: nextStyle,
          },
        };
      }
      return {
        ...prev,
        slot: nextStyle.slot,
        areaRatioPct: nextStyle.areaRatioPct,
        opacity: nextStyle.opacity,
        overlayMode: nextStyle.overlayMode,
        overlayOpacity: nextStyle.overlayOpacity,
        collageLayout: nextStyle.collageLayout,
        collageGapMm: nextStyle.collageGapMm,
      };
    });
  };

  // Mutate the list of up to 4 images for the active scope (all_pages or activePageIdx)
  const mutateActiveImageList = (
    updater: (prevList: CalendarImageAsset[]) => CalendarImageAsset[]
  ) => {
    onUpdateMedia((prev) => {
      const currentList = getStoredPageImages(prev, activePageIdx);
      const nextList = updater(currentList).slice(0, MAX_CALENDAR_PAGE_IMAGES);
      if (prev.scope === 'per_page') {
        const nextSets: Record<number, CalendarImageAsset[]> = {
          ...(prev.pageImageSets ?? {}),
        };
        if (nextList.length > 0) {
          nextSets[activePageIdx] = nextList;
        } else {
          delete nextSets[activePageIdx];
        }
        return {
          ...prev,
          pageImageSets: nextSets,
          pageImages: {},
        };
      }
      return {
        ...prev,
        sharedImages: nextList,
        sharedImage: null,
      };
    });
  };

  // Mutate only the currently selected image (safeSelectedIdx)
  const mutateSelectedImage = (
    updater: (img: CalendarImageAsset) => CalendarImageAsset
  ) => {
    mutateActiveImageList((list) => {
      const target = list[safeSelectedIdx];
      if (!target) return list;
      const next = [...list];
      next[safeSelectedIdx] = updater(target);
      return next;
    });
  };

  // Render WYSIWYG interactive focal crop preview for the selected image tile
  useEffect(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !activeImage) return;
    const imgEl = imageCache.get(activeImage.srcDataUrl);
    if (!imgEl || !imgEl.complete || imgEl.naturalWidth <= 0) return;

    const baseW = 300;
    const baseH = Math.round(baseW / previewAspect);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const wPx = Math.round(baseW * dpr);
    const hPx = Math.round(baseH * dpr);
    if (canvas.width !== wPx) canvas.width = wPx;
    if (canvas.height !== hPx) canvas.height = hPx;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, wPx, hPx);
    ctx.fillStyle = '#F4F4F5';
    ctx.fillRect(0, 0, wPx, hPx);

    const tileWMm = Math.max(15, activeTileBox?.wMm ?? 120);
    const previewPxPerMm = wPx / tileWMm;
    const tileRadiusPx = Math.max(0, (activeImage.borderRadiusMm ?? 2.2) * previewPxPerMm);

    drawCroppedCalendarImage(ctx, imgEl, activeImage, 0, 0, wPx, hPx, {
      radiusPx: tileRadiusPx,
      opacity: activeImage.opacity ?? pageStyle.opacity,
      overlayMode: activeImage.overlayMode ?? pageStyle.overlayMode,
      overlayOpacity: activeImage.overlayOpacity ?? pageStyle.overlayOpacity,
      themeHeaderBg: theme.headerBg,
      caption: activeImage.caption,
      pxPerMm: previewPxPerMm,
    });

    // Subtle rule-of-thirds crop guide lines
    ctx.save();
    ctx.strokeStyle = isDraggingPhoto ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = Math.max(1, dpr * 0.8);
    for (const frac of [1 / 3, 2 / 3]) {
      ctx.beginPath();
      ctx.moveTo(wPx * frac, 0);
      ctx.lineTo(wPx * frac, hPx);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, hPx * frac);
      ctx.lineTo(wPx, hPx * frac);
      ctx.stroke();
    }
    ctx.restore();
  }, [
    activeImage,
    activeTileBox,
    imageCache,
    imagesVersion,
    previewAspect,
    pageStyle.opacity,
    pageStyle.overlayMode,
    pageStyle.overlayOpacity,
    theme.headerBg,
    isDraggingPhoto,
  ]);

  const handleSlotScopeChange = (nextScope: CalendarImageScope) => {
    onUpdateMedia((prev) => {
      if ((prev.slotScope ?? 'all_pages') === nextScope) return prev;
      if (nextScope === 'per_page') {
        const baseStyle: CalendarPageMediaLayout = {
          slot: prev.slot,
          areaRatioPct: prev.areaRatioPct,
          opacity: prev.opacity,
          overlayMode: prev.overlayMode,
          overlayOpacity: prev.overlayOpacity,
          collageLayout: prev.collageLayout ?? 'auto',
          collageGapMm: prev.collageGapMm ?? 2.2,
        };
        const nextLayouts: Record<number, CalendarPageMediaLayout> = {
          ...(prev.pageLayouts ?? {}),
        };
        if (Object.keys(nextLayouts).length === 0) {
          for (let i = 0; i < pages.length; i++) {
            nextLayouts[i] = { ...baseStyle };
          }
        }
        return { ...prev, slotScope: 'per_page', pageLayouts: nextLayouts };
      }
      const activeStyle = getEffectivePageMediaStyle(prev, activePageIdx);
      return {
        ...prev,
        slotScope: 'all_pages',
        slot: activeStyle.slot,
        areaRatioPct: activeStyle.areaRatioPct,
        opacity: activeStyle.opacity,
        overlayMode: activeStyle.overlayMode,
        overlayOpacity: activeStyle.overlayOpacity,
        collageLayout: activeStyle.collageLayout ?? 'auto',
        collageGapMm: activeStyle.collageGapMm ?? 2.2,
      };
    });
  };

  const handleSlotChange = (nextSlot: CalendarImageSlot) => {
    const prevSlot = pageStyle.slot;
    onUpdateMedia((prev) => {
      const currentStyle = getEffectivePageMediaStyle(prev, activePageIdx);
      const nextStyle: CalendarPageMediaLayout = { ...currentStyle, slot: nextSlot };

      if (nextSlot === 'background') {
        if (currentStyle.opacity > 0.55 && currentStyle.overlayMode === 'none') {
          nextStyle.opacity = 0.28;
          nextStyle.overlayMode = 'light';
          nextStyle.overlayOpacity = 0.35;
        }
      } else if (prevSlot === 'background' && nextSlot !== 'none') {
        if (currentStyle.opacity <= 0.4 && currentStyle.overlayMode === 'light') {
          nextStyle.opacity = 1;
          nextStyle.overlayMode = 'none';
        }
      }

      // Gently adapt existing active-page images when toggling to/from background for immediate readability
      const adaptImages = (list: CalendarImageAsset[]) =>
        list.map((img) => {
          if (nextSlot === 'background') {
            if ((img.opacity ?? 1) > 0.55 && (img.overlayMode ?? 'none') === 'none') {
              return {
                ...img,
                opacity: 0.28,
                overlayMode: 'light' as CalendarOverlayMode,
                overlayOpacity: 0.35,
                borderRadiusMm: 0,
              };
            }
          } else if (prevSlot === 'background' && nextSlot !== 'none') {
            if ((img.opacity ?? 1) <= 0.4 && img.overlayMode === 'light') {
              return {
                ...img,
                opacity: 1,
                overlayMode: 'none' as CalendarOverlayMode,
                borderRadiusMm: img.borderRadiusMm === 0 ? 2.2 : img.borderRadiusMm,
              };
            }
          }
          return img;
        });

      const currentImgs = getStoredPageImages(prev, activePageIdx);
      const nextImgs = adaptImages(currentImgs);

      const updatedBase: CalendarMediaConfig =
        prev.slotScope === 'per_page' && pages.length > 1
          ? {
              ...prev,
              pageLayouts: {
                ...(prev.pageLayouts ?? {}),
                [activePageIdx]: nextStyle,
              },
            }
          : {
              ...prev,
              slot: nextStyle.slot,
              areaRatioPct: nextStyle.areaRatioPct,
              opacity: nextStyle.opacity,
              overlayMode: nextStyle.overlayMode,
              overlayOpacity: nextStyle.overlayOpacity,
              collageLayout: nextStyle.collageLayout,
              collageGapMm: nextStyle.collageGapMm,
            };

      if (currentImgs.length === 0) return updatedBase;

      if (prev.scope === 'per_page') {
        return {
          ...updatedBase,
          pageImageSets: {
            ...(prev.pageImageSets ?? {}),
            [activePageIdx]: nextImgs,
          },
          pageImages: {},
        };
      }
      return {
        ...updatedBase,
        sharedImages: nextImgs,
        sharedImage: null,
      };
    });
  };

  const handleCopyLayoutToAllPages = () => {
    const activeLayout = { ...pageStyle };
    onUpdateMedia((prev) => {
      const nextLayouts: Record<number, CalendarPageMediaLayout> = {};
      for (let i = 0; i < pages.length; i++) {
        nextLayouts[i] = { ...activeLayout };
      }
      return { ...prev, pageLayouts: nextLayouts };
    });
    onToast(
      `Tata letak slot Halaman ${activePageIdx + 1} diterapkan ke semua ${pages.length} halaman.`,
      'success'
    );
  };

  const handlePhotoScopeChange = (nextScope: CalendarImageScope) => {
    onUpdateMedia((prev) => {
      if (prev.scope === nextScope) return prev;
      if (nextScope === 'per_page') {
        const existingSets = { ...(prev.pageImageSets ?? {}) };
        const hasAnySet = Object.values(existingSets).some((arr) => arr && arr.length > 0);
        const sharedList = getStoredPageImages({ ...prev, scope: 'all_pages' }, activePageIdx);
        if (!hasAnySet && sharedList.length > 0) {
          existingSets[activePageIdx] = sharedList.map((img) => ({ ...img }));
        }
        return {
          ...prev,
          scope: 'per_page',
          pageImageSets: existingSets,
          pageImages: {},
        };
      }
      const existingShared = getStoredPageImages({ ...prev, scope: 'all_pages' }, activePageIdx);
      let fallbackList = existingShared;
      if (fallbackList.length === 0) {
        const currentPageList = getStoredPageImages({ ...prev, scope: 'per_page' }, activePageIdx);
        if (currentPageList.length > 0) {
          fallbackList = currentPageList;
        } else {
          const firstNonEmpty = Object.values(prev.pageImageSets ?? {}).find(
            (arr) => Array.isArray(arr) && arr.length > 0
          );
          fallbackList = firstNonEmpty ? firstNonEmpty.map((img) => ({ ...img })) : [];
        }
      }
      return {
        ...prev,
        scope: 'all_pages',
        sharedImages: fallbackList.slice(0, MAX_CALENDAR_PAGE_IMAGES),
        sharedImage: null,
      };
    });
  };

  const handleAddPhotoFiles = async (fileList: FileList | File[] | null | undefined) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const remainingSlots = MAX_CALENDAR_PAGE_IMAGES - activeImages.length;
    if (remainingSlots <= 0) {
      onToast('Maksimal 4 gambar per halaman sudah terisi. Hapus atau ganti foto yang ada.', 'info');
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    const skippedCount = files.length - filesToProcess.length;
    const defaults = getDefaultPerImageStyle(pageStyle.slot);

    setUploadingPhoto(true);
    try {
      const addedAssets: CalendarImageAsset[] = [];
      for (const file of filesToProcess) {
        const parsed = await readAndResizeImageFile(file, {
          maxEdge: 1600,
          preserveAlpha: false,
        });
        addedAssets.push({
          id: createImageAssetId(),
          ...parsed,
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          rotationDeg: 0,
          opacity: defaults.opacity,
          overlayMode: defaults.overlayMode,
          overlayOpacity: defaults.overlayOpacity,
          borderRadiusMm: defaults.borderRadiusMm,
          caption: '',
        });
      }

      if (addedAssets.length > 0) {
        const nextFocusIdx = Math.min(
          MAX_CALENDAR_PAGE_IMAGES - 1,
          activeImages.length + addedAssets.length - 1
        );
        mutateActiveImageList((prevList) => [...prevList, ...addedAssets]);
        setSelectedImgIdx(nextFocusIdx);
        const pageLabel =
          media.scope === 'per_page' ? `Halaman ${activePageIdx + 1}` : 'kalender';
        if (skippedCount > 0) {
          onToast(
            `${addedAssets.length} foto ditambahkan ke ${pageLabel} (${skippedCount} file dilewati karena batas maks. 4 foto).`,
            'info'
          );
        } else {
          onToast(
            addedAssets.length === 1
              ? `Foto berhasil ditambahkan ke ${pageLabel}.`
              : `${addedAssets.length} foto berhasil ditambahkan ke ${pageLabel}.`,
            'success'
          );
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat foto.', 'error');
    } finally {
      setUploadingPhoto(false);
      if (addPhotosInputRef.current) addPhotosInputRef.current.value = '';
    }
  };

  const handleReplaceSelectedPhoto = async (file: File | null | undefined) => {
    if (!file || !activeImage) return;
    setUploadingPhoto(true);
    try {
      const parsed = await readAndResizeImageFile(file, {
        maxEdge: 1600,
        preserveAlpha: false,
      });
      mutateSelectedImage((prev) => ({
        ...prev,
        ...parsed,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
        rotationDeg: 0,
      }));
      onToast(`Gambar ${safeSelectedIdx + 1} berhasil diganti.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengganti foto.', 'error');
    } finally {
      setUploadingPhoto(false);
      if (replacePhotoInputRef.current) replacePhotoInputRef.current.value = '';
    }
  };

  const handleMoveSelectedImage = (direction: -1 | 1) => {
    const targetIdx = safeSelectedIdx + direction;
    if (targetIdx < 0 || targetIdx >= activeImages.length) return;
    mutateActiveImageList((list) => {
      const next = [...list];
      const temp = next[safeSelectedIdx];
      next[safeSelectedIdx] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
    setSelectedImgIdx(targetIdx);
  };

  const handleDeleteSelectedImage = () => {
    if (!activeImage) return;
    const deletedNum = safeSelectedIdx + 1;
    mutateActiveImageList((list) => list.filter((_, i) => i !== safeSelectedIdx));
    setSelectedImgIdx((prev) => Math.max(0, Math.min(prev, activeImages.length - 2)));
    onToast(`Gambar ${deletedNum} dihapus dari galeri.`, 'info');
  };

  const handleCopyActiveSetToAllPages = () => {
    if (activeImages.length === 0) return;
    onUpdateMedia((prev) => {
      const nextSets: Record<number, CalendarImageAsset[]> = {};
      for (let i = 0; i < pages.length; i++) {
        nextSets[i] = activeImages.map((img) => ({ ...img }));
      }
      return { ...prev, pageImageSets: nextSets, pageImages: {} };
    });
    onToast(
      `${activeImages.length} foto dari Halaman ${activePageIdx + 1} diterapkan ke semua ${pages.length} halaman.`,
      'success'
    );
  };

  const handleLogoFileSelected = async (
    side: 'left' | 'right',
    file: File | null | undefined
  ) => {
    if (!file) return;
    setUploadingLogoSide(side);
    try {
      const parsed = await readAndResizeImageFile(file, {
        maxEdge: 800,
        preserveAlpha: true,
      });
      onUpdateMedia((prev) => {
        const existing = side === 'left' ? prev.logo : prev.secondaryLogo;
        const nextLogo: CalendarLogoAsset = {
          ...parsed,
          position: side,
          scalePct: existing?.scalePct ?? 85,
        };
        return side === 'left'
          ? { ...prev, logo: nextLogo }
          : { ...prev, secondaryLogo: nextLogo };
      });
      onToast(
        side === 'left'
          ? 'Logo 1 (Kiri Header) berhasil ditambahkan.'
          : 'Logo 2 (Kanan Header) berhasil ditambahkan.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat logo.', 'error');
    } finally {
      setUploadingLogoSide(null);
      if (side === 'left' && leftLogoInputRef.current) leftLogoInputRef.current.value = '';
      if (side === 'right' && rightLogoInputRef.current) rightLogoInputRef.current.value = '';
    }
  };

  const handleSwapLogos = () => {
    onUpdateMedia((prev) => ({
      ...prev,
      logo: prev.secondaryLogo ? { ...prev.secondaryLogo, position: 'left' } : null,
      secondaryLogo: prev.logo ? { ...prev.logo, position: 'right' } : null,
    }));
    onToast('Posisi Logo Kiri dan Kanan berhasil ditukar.', 'info');
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeImage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingPhoto(true);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startOffsetX: activeImage.offsetX || 0,
      startOffsetY: activeImage.offsetY || 0,
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !activeImage || drag.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const sensitivity = 2.2 / Math.max(1, activeImage.zoom || 1);
    const nextX = Math.max(
      -1,
      Math.min(1, drag.startOffsetX + (dx / rect.width) * sensitivity * 1.4)
    );
    const nextY = Math.max(
      -1,
      Math.min(1, drag.startOffsetY + (dy / rect.height) * sensitivity * 1.4)
    );

    mutateSelectedImage((prev) => ({
      ...prev,
      offsetX: Math.round(nextX * 100) / 100,
      offsetY: Math.round(nextY * 100) / 100,
    }));
  };

  const handleCropPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
      dragStateRef.current = null;
      setIsDraggingPhoto(false);
    }
  };

  const pageRangeSummary = useMemo(() => {
    if (!activePage || activePage.months.length === 0) return '';
    if (activePage.months.length === 1) {
      return `${activePage.months[0].label} ${activePage.months[0].year}`;
    }
    const first = activePage.months[0];
    const last = activePage.months[activePage.months.length - 1];
    return `${first.label} – ${last.label}`;
  }, [activePage]);

  const isMultiPage = pages.length > 1;
  const isPerPageSlot = isMultiPage && media.slotScope === 'per_page';
  const isPerPagePhoto = isMultiPage && media.scope === 'per_page';
  const showPageNavigator = isMultiPage && (isPerPageSlot || isPerPagePhoto);
  const isSplitSlot =
    pageStyle.slot === 'top' || pageStyle.slot === 'left' || pageStyle.slot === 'right';
  const hasAnyLogo = Boolean(media.logo || media.secondaryLogo);

  const selectedOpacity = activeImage?.opacity ?? pageStyle.opacity;
  const selectedOverlayMode = activeImage?.overlayMode ?? pageStyle.overlayMode;
  const selectedOverlayOpacity = activeImage?.overlayOpacity ?? pageStyle.overlayOpacity;
  const selectedRadiusMm =
    activeImage?.borderRadiusMm ?? (pageStyle.slot === 'background' ? 0 : 2.2);
  const selectedCaption = activeImage?.caption ?? '';

  const renderLogoSlotCard = (
    side: 'left' | 'right',
    logoAsset: CalendarLogoAsset | null | undefined,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const isLeft = side === 'left';
    const label = isLeft ? 'Logo 1 · Kiri Header' : 'Logo 2 · Kanan Header';
    const isUploading = uploadingLogoSide === side;

    return (
      <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-zinc-700 dark:text-zinc-300">{label}</span>
          {logoAsset && (
            <button
              type="button"
              onClick={() => {
                onUpdateMedia((prev) =>
                  isLeft ? { ...prev, logo: null } : { ...prev, secondaryLogo: null }
                );
                onToast(
                  isLeft ? 'Logo 1 (Kiri) dihapus.' : 'Logo 2 (Kanan) dihapus.',
                  'info'
                );
              }}
              className="font-medium text-red-600 hover:underline dark:text-red-400"
            >
              Hapus
            </button>
          )}
        </div>

        {!logoAsset ? (
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-zinc-700 dark:bg-zinc-950/60 dark:text-zinc-300 dark:hover:border-indigo-600"
          >
            <Upload className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>
              {isUploading
                ? 'Memuat logo...'
                : isLeft
                ? 'Unggah Logo Kiri'
                : 'Unggah Logo Kanan'}
            </span>
          </button>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-200 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-800">
                <img
                  src={logoAsset.srcDataUrl}
                  alt={logoAsset.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                  {logoAsset.name}
                </div>
                <div className="font-mono text-[10px] text-zinc-500 tabular-nums">
                  {logoAsset.naturalWidth}×{logoAsset.naturalHeight} px
                </div>
              </div>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
                className="h-7 shrink-0 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                Ganti
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-600 dark:text-zinc-400">
                  Ukuran Logo
                </span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {logoAsset.scalePct}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={130}
                step={5}
                value={logoAsset.scalePct}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  onUpdateMedia((prev) =>
                    isLeft
                      ? prev.logo
                        ? { ...prev, logo: { ...prev.logo, scalePct: pct } }
                        : prev
                      : prev.secondaryLogo
                      ? { ...prev, secondaryLogo: { ...prev.secondaryLogo, scalePct: pct } }
                      : prev
                  );
                }}
                className="mt-1 w-full accent-indigo-600"
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Hidden file inputs */}
      <input
        ref={addPhotosInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => void handleAddPhotoFiles(e.target.files)}
        className="hidden"
      />
      <input
        ref={replacePhotoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => void handleReplaceSelectedPhoto(e.target.files?.[0])}
        className="hidden"
      />
      <input
        ref={leftLogoInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        onChange={(e) => void handleLogoFileSelected('left', e.target.files?.[0])}
        className="hidden"
      />
      <input
        ref={rightLogoInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        onChange={(e) => void handleLogoFileSelected('right', e.target.files?.[0])}
        className="hidden"
      />

      {/* 1. Cakupan Multi-Halaman */}
      {isMultiPage && (
        <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
          <div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Posisi Slot Foto
              </span>
              <span className="font-mono text-zinc-500 tabular-nums">
                {pages.length} hal.
              </span>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-md bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => handleSlotScopeChange('all_pages')}
                className={`h-7 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  !isPerPageSlot
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Sama Semua Hal.
              </button>
              <button
                type="button"
                onClick={() => handleSlotScopeChange('per_page')}
                className={`h-7 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isPerPageSlot
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Beda Tiap Hal.
              </button>
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
              Sumber Foto
            </span>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-md bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => handlePhotoScopeChange('all_pages')}
                className={`h-7 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  !isPerPagePhoto
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Foto Sama Semua
              </button>
              <button
                type="button"
                onClick={() => handlePhotoScopeChange('per_page')}
                className={`h-7 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isPerPagePhoto
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Foto Beda Tiap Hal.
              </button>
            </div>
          </div>

          {showPageNavigator && (
            <div className="space-y-1.5 border-t border-zinc-200/80 pt-2 dark:border-zinc-800">
              <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                  Halaman {activePageIdx + 1} / {pages.length}
                </span>
                <span className="truncate pl-2">{pageRangeSummary}</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {pages.map((p) => {
                  const pStyle = getEffectivePageMediaStyle(media, p.pageIndex);
                  const photoCount = isPerPagePhoto
                    ? getStoredPageImages(media, p.pageIndex).length
                    : 0;
                  const isCurrent = p.pageIndex === activePageIdx;
                  return (
                    <button
                      key={p.pageIndex}
                      type="button"
                      onClick={() => onSelectPage(p.pageIndex)}
                      className={`flex flex-col items-center justify-center rounded border py-1 text-center transition-colors ${
                        isCurrent
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <span className="font-mono text-[11px] font-semibold leading-none tabular-nums">
                        {p.pageIndex + 1}
                      </span>
                      {(isPerPageSlot || isPerPagePhoto) && (
                        <span
                          className={`mt-0.5 font-mono text-[9px] leading-none tabular-nums ${
                            isCurrent
                              ? 'text-indigo-100'
                              : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {isPerPageSlot && isPerPagePhoto
                            ? `${getSlotShortLabel(pStyle.slot)} · ${photoCount}/4`
                            : isPerPageSlot
                            ? getSlotShortLabel(pStyle.slot)
                            : `${photoCount}/4`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Slot Penempatan Gambar */}
      <div>
        <div className="flex items-center justify-between text-xs">
          <label className="font-medium text-zinc-700 dark:text-zinc-300">
            {isPerPageSlot
              ? `Slot Penempatan Foto · Hal. ${activePageIdx + 1}`
              : 'Slot Penempatan Foto'}
          </label>
          {isPerPageSlot && (
            <button
              type="button"
              onClick={handleCopyLayoutToAllPages}
              className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Samakan Semua
            </button>
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-5 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
          {SLOT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = pageStyle.slot === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSlotChange(opt.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-md py-1.5 text-[10px] font-semibold transition-colors ${
                  active
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="leading-none">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Area Pengaturan Slot & Galeri Hingga 4 Foto */}
      {pageStyle.slot !== 'none' && (
        <div className="space-y-3.5">
          {/* Proporsi Area Gambar (Atas / Kiri / Kanan) */}
          {isSplitSlot && (
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {pageStyle.slot === 'top' ? 'Tinggi Area Gambar' : 'Lebar Area Gambar'}
                </span>
                <span className="font-mono text-zinc-500 tabular-nums">
                  {pageStyle.areaRatioPct}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={60}
                step={1}
                value={pageStyle.areaRatioPct}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  mutateActiveStyle((prev) => ({ ...prev, areaRatioPct: pct }));
                }}
                className="mt-1.5 w-full accent-indigo-600"
              />
            </div>
          )}

          {/* Strip Galeri 4 Slot Foto */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDropHover(true);
            }}
            onDragLeave={() => setIsDropHover(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDropHover(false);
              void handleAddPhotoFiles(e.dataTransfer.files);
            }}
            className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800"
          >
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                  {isPerPagePhoto
                    ? `Galeri Foto · Hal. ${activePageIdx + 1}`
                    : 'Galeri Foto'}
                </span>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                  · {activeImages.length}/{MAX_CALENDAR_PAGE_IMAGES}
                </span>
              </div>
              {activeImages.length < MAX_CALENDAR_PAGE_IMAGES && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => addPhotosInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <Plus className="h-3 w-3" />
                  <span>{uploadingPhoto ? 'Memuat...' : 'Tambah Foto'}</span>
                </button>
              )}
            </div>

            {activeImages.length === 0 ? (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => addPhotosInputRef.current?.click()}
                className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                  isDropHover
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'border-zinc-300 bg-zinc-50/50 hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-zinc-700 dark:bg-zinc-900/40 dark:hover:border-indigo-600'
                }`}
              >
                <ImagePlus className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {uploadingPhoto
                    ? 'Memproses foto...'
                    : isPerPagePhoto
                    ? `Unggah 1–4 Foto Halaman ${activePageIdx + 1}`
                    : 'Unggah 1–4 Foto Kalender'}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Bisa pilih sekaligus hingga 4 file JPG, PNG, WebP
                </span>
              </button>
            ) : (
              <div className="space-y-2.5">
                {/* 4-slot thumbnail switcher */}
                <div className="grid grid-cols-4 gap-1.5">
                  {Array.from({ length: MAX_CALENDAR_PAGE_IMAGES }, (_, idx) => {
                    const item = activeImages[idx];
                    const isSelected = Boolean(item) && idx === safeSelectedIdx;
                    if (item) {
                      return (
                        <button
                          key={item.id ?? idx}
                          type="button"
                          onClick={() => setSelectedImgIdx(idx)}
                          className={`group relative aspect-square overflow-hidden rounded-lg border transition-all ${
                            isSelected
                              ? 'border-indigo-600 ring-2 ring-indigo-600/30 dark:border-indigo-400'
                              : 'border-zinc-200 hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-500'
                          }`}
                          title={`Pilih Gambar ${idx + 1}: ${item.name}`}
                        >
                          <img
                            src={item.srcDataUrl}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                          <span
                            className={`absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded font-mono text-[10px] font-bold tabular-nums ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-zinc-900/75 text-white'
                            }`}
                          >
                            {idx + 1}
                          </span>
                        </button>
                      );
                    }

                    return (
                      <button
                        key={`empty_${idx}`}
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={() => addPhotosInputRef.current?.click()}
                        className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-zinc-500 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/30 ${
                          isDropHover
                            ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                            : 'border-zinc-300 bg-zinc-50/60 dark:bg-zinc-900/40'
                        }`}
                        title={`Tambah Gambar ${idx + 1}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span className="font-mono text-[10px] font-medium tabular-nums">
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Pola Kolase & Jarak Antar-Foto (tampil saat >= 2 gambar) */}
                {activeImages.length >= 2 && (
                  <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
                    <div>
                      <span className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                        Pola Kolase ({activeImages.length} Foto)
                      </span>
                      <div className="mt-1 grid grid-cols-4 gap-1 rounded-md bg-zinc-200/70 p-0.5 dark:bg-zinc-800">
                        {COLLAGE_OPTIONS.map((opt) => {
                          const currentLayout = pageStyle.collageLayout ?? 'auto';
                          const active =
                            currentLayout === opt.id ||
                            (opt.id === 'auto' && currentLayout === 'grid');
                          const displayLabel =
                            opt.id === 'auto' && activeImages.length === 4
                              ? 'Grid 2×2'
                              : opt.label;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                mutateActiveStyle((prev) => ({
                                  ...prev,
                                  collageLayout: opt.id,
                                }))
                              }
                              className={`h-6.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100'
                                  : 'text-zinc-600 dark:text-zinc-400'
                              }`}
                            >
                              {displayLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-zinc-600 dark:text-zinc-400">
                          Jarak Antar-Foto
                        </span>
                        <span className="font-mono text-zinc-500 tabular-nums">
                          {(pageStyle.collageGapMm ?? 2.2).toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.5}
                        value={pageStyle.collageGapMm ?? 2.2}
                        onChange={(e) => {
                          const gap = Number(e.target.value);
                          mutateActiveStyle((prev) => ({
                            ...prev,
                            collageGapMm: gap,
                          }));
                        }}
                        className="mt-1 w-full accent-indigo-600"
                      />
                    </div>
                  </div>
                )}

                {isPerPagePhoto && (
                  <button
                    type="button"
                    onClick={handleCopyActiveSetToAllPages}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <Copy className="h-3 w-3" />
                    <span>
                      Terapkan Set Foto Ini ({activeImages.length} Foto) ke Semua Halaman
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4. Editor Pengaturan Khusus Per Gambar (Gambar 1..4 Terpilih) */}
          {activeImage && (
            <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
                  Pengaturan Gambar {safeSelectedIdx + 1}
                </span>
                <span
                  className="max-w-[130px] truncate font-mono text-[10px] text-zinc-500"
                  title={activeImage.name}
                >
                  {activeImage.name}
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                <span className="flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                  <Move className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                  Geser langsung untuk atur fokus
                </span>
                {activeImages.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeSelectedIdx <= 0}
                      onClick={() => handleMoveSelectedImage(-1)}
                      title="Pindah ke posisi sebelumnya"
                      className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={safeSelectedIdx >= activeImages.length - 1}
                      onClick={() => handleMoveSelectedImage(1)}
                      title="Pindah ke posisi berikutnya"
                      className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* WYSIWYG Draggable Crop Canvas matching exact collage tile aspect ratio */}
              <div className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900">
                <canvas
                  ref={cropCanvasRef}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerUp}
                  onPointerCancel={handleCropPointerUp}
                  style={{ aspectRatio: `${previewAspect}` }}
                  className={`block w-full touch-none select-none ${
                    isDraggingPhoto ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                />
              </div>

              {/* Quick per-image action buttons */}
              <div className="grid grid-cols-4 gap-1">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => replacePhotoInputRef.current?.click()}
                  className="flex h-8 items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  title="Ganti foto ini"
                >
                  <Upload className="h-3 w-3 shrink-0" />
                  <span>Ganti</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    mutateSelectedImage((prev) => ({
                      ...prev,
                      rotationDeg: (((prev.rotationDeg ?? 0) + 90) % 360) as
                        | 0
                        | 90
                        | 180
                        | 270,
                    }))
                  }
                  className="flex h-8 items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  title="Putar foto 90 derajat"
                >
                  <RotateCw className="h-3 w-3 shrink-0" />
                  <span>90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const defs = getDefaultPerImageStyle(pageStyle.slot);
                    mutateSelectedImage((prev) => ({
                      ...prev,
                      zoom: 1,
                      offsetX: 0,
                      offsetY: 0,
                      rotationDeg: 0,
                      opacity: defs.opacity,
                      overlayMode: defs.overlayMode,
                      overlayOpacity: defs.overlayOpacity,
                      borderRadiusMm: defs.borderRadiusMm,
                      caption: '',
                    }));
                  }}
                  className="flex h-8 items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  title="Reset pengaturan foto ini"
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelectedImage}
                  className="flex h-8 items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/30"
                  title="Hapus foto ini"
                >
                  <Trash2 className="h-3 w-3 shrink-0" />
                  <span>Hapus</span>
                </button>
              </div>

              {/* Zoom & Offset Sliders (Per Image) */}
              <div className="space-y-2.5">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Zoom Foto
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {(activeImage.zoom || 1).toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={activeImage.zoom || 1}
                    onChange={(e) => {
                      const z = Number(e.target.value);
                      mutateSelectedImage((prev) => ({ ...prev, zoom: z }));
                    }}
                    className="mt-1 w-full accent-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-600 dark:text-zinc-400">Geser X</span>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        {Math.round((activeImage.offsetX || 0) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.02}
                      value={activeImage.offsetX || 0}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        mutateSelectedImage((prev) => ({ ...prev, offsetX: v }));
                      }}
                      className="mt-1 w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-600 dark:text-zinc-400">Geser Y</span>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        {Math.round((activeImage.offsetY || 0) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-1}
                      max={1}
                      step={0.02}
                      value={activeImage.offsetY || 0}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        mutateSelectedImage((prev) => ({ ...prev, offsetY: v }));
                      }}
                      className="mt-1 w-full accent-indigo-600"
                    />
                  </div>
                </div>
              </div>

              {/* Opasitas & Overlay (Per Image) */}
              <div className="space-y-2.5 border-t border-zinc-200/80 pt-2.5 dark:border-zinc-800">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Opasitas Gambar
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {Math.round(selectedOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={1}
                    value={Math.round(selectedOpacity * 100)}
                    onChange={(e) => {
                      const op = Number(e.target.value) / 100;
                      mutateSelectedImage((prev) => ({ ...prev, opacity: op }));
                    }}
                    className="mt-1 w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Overlay Keterbacaan
                  </label>
                  <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                    {OVERLAY_OPTIONS.map((ov) => (
                      <button
                        key={ov.id}
                        type="button"
                        onClick={() =>
                          mutateSelectedImage((prev) => ({
                            ...prev,
                            overlayMode: ov.id,
                          }))
                        }
                        className={`h-7 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                          selectedOverlayMode === ov.id
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {ov.label}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedOverlayMode !== 'none' && (
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Intensitas Overlay
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                        {Math.round(selectedOverlayOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={85}
                      step={1}
                      value={Math.round(selectedOverlayOpacity * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        mutateSelectedImage((prev) => ({ ...prev, overlayOpacity: v }));
                      }}
                      className="mt-1 w-full accent-indigo-600"
                    />
                  </div>
                )}
              </div>

              {/* Sudut Bingkai & Teks Keterangan / Caption (Per Image) */}
              <div className="space-y-2.5 border-t border-zinc-200/80 pt-2.5 dark:border-zinc-800">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Sudut Bingkai
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {selectedRadiusMm.toFixed(1)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.5}
                    value={selectedRadiusMm}
                    onChange={(e) => {
                      const r = Number(e.target.value);
                      mutateSelectedImage((prev) => ({ ...prev, borderRadiusMm: r }));
                    }}
                    className="mt-1 w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="calendar-image-caption"
                      className="font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Teks Keterangan (Caption)
                    </label>
                    <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                      {selectedCaption.length}/120
                    </span>
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="calendar-image-caption"
                      type="text"
                      maxLength={120}
                      value={selectedCaption}
                      onChange={(e) => {
                        const txt = e.target.value;
                        mutateSelectedImage((prev) => ({ ...prev, caption: txt }));
                      }}
                      placeholder="Contoh: Kegiatan Upacara Bendera..."
                      className="h-8.5 w-full rounded-lg border border-zinc-200 bg-white pr-7 pl-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    {selectedCaption && (
                      <button
                        type="button"
                        onClick={() =>
                          mutateSelectedImage((prev) => ({ ...prev, caption: '' }))
                        }
                        title="Hapus keterangan"
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. Slot 2 Logo Instansi di Header */}
      <div className="space-y-2.5 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Building2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Logo Instansi di Header</span>
          </div>
          {hasAnyLogo && (
            <button
              type="button"
              onClick={handleSwapLogos}
              title="Tukar posisi Logo Kiri dan Logo Kanan"
              className="inline-flex h-6 items-center gap-1 rounded border border-zinc-200 bg-white px-2 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>Tukar</span>
            </button>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          Logo 1 tampil di kiri dan Logo 2 di kanan mengapit judul sehingga tidak saling tumpang tindih.
        </p>

        {renderLogoSlotCard('left', media.logo, leftLogoInputRef)}
        {renderLogoSlotCard('right', media.secondaryLogo, rightLogoInputRef)}
      </div>
    </div>
  );
}
