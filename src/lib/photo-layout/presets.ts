import type {
  PhotoCropState,
  PhotoFrameConfig,
  PhotoItem,
  PhotoLayoutConfig,
  PhotoPaperPresetId,
  PhotoQuarterTurnDeg,
  PhotoSizePresetId,
  PhotoVariant,
} from './types';

export interface PaperSpec {
  id: Exclude<PhotoPaperPresetId, 'custom'>;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const PHOTO_PAPER_PRESETS: Record<Exclude<PhotoPaperPresetId, 'custom'>, PaperSpec> = {
  a4: { id: 'a4', label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  f4: { id: 'f4', label: 'F4 / Folio (215 × 330 mm)', widthMm: 215, heightMm: 330 },
  '4r': { id: '4r', label: '4R (102 × 152 mm)', widthMm: 102, heightMm: 152 },
  '5r': { id: '5r', label: '5R (127 × 178 mm)', widthMm: 127, heightMm: 178 },
  a5: { id: 'a5', label: 'A5 (148 × 210 mm)', widthMm: 148, heightMm: 210 },
  a3: { id: 'a3', label: 'A3 (297 × 420 mm)', widthMm: 297, heightMm: 420 },
  letter: { id: 'letter', label: 'Letter (216 × 279 mm)', widthMm: 215.9, heightMm: 279.4 },
};

export interface PhotoSizeSpec {
  id: PhotoSizePresetId;
  label: string;
  shortLabel: string;
  group: 'Pasfoto' | 'Paspor & ID' | 'Cetak & Postcard' | 'Kustom';
  widthMm: number;
  heightMm: number;
  isPortraitGuide?: boolean;
}

export const PHOTO_SIZE_PRESETS: PhotoSizeSpec[] = [
  { id: 'pasfoto_2x3', label: '2×3 cm (21,6 × 27,9 mm)', shortLabel: '2×3 cm', group: 'Pasfoto', widthMm: 21.6, heightMm: 27.9, isPortraitGuide: true },
  { id: 'pasfoto_3x4', label: '3×4 cm (27,9 × 38,1 mm)', shortLabel: '3×4 cm', group: 'Pasfoto', widthMm: 27.9, heightMm: 38.1, isPortraitGuide: true },
  { id: 'pasfoto_4x6', label: '4×6 cm (38,1 × 55,9 mm)', shortLabel: '4×6 cm', group: 'Pasfoto', widthMm: 38.1, heightMm: 55.9, isPortraitGuide: true },
  { id: 'passport_id', label: 'Paspor ID/EU (35 × 45 mm)', shortLabel: 'Paspor 35×45', group: 'Paspor & ID', widthMm: 35, heightMm: 45, isPortraitGuide: true },
  { id: 'passport_us', label: 'Paspor AS (50,8 × 50,8 mm)', shortLabel: 'Paspor 2×2"', group: 'Paspor & ID', widthMm: 50.8, heightMm: 50.8, isPortraitGuide: true },
  { id: 'visa_cn', label: 'Visa (33 × 48 mm)', shortLabel: 'Visa 33×48', group: 'Paspor & ID', widthMm: 33, heightMm: 48, isPortraitGuide: true },
  { id: 'ktp_sim', label: 'Kartu ID / KTP (85,6 × 54 mm)', shortLabel: 'Kartu ID', group: 'Paspor & ID', widthMm: 85.6, heightMm: 54 },
  { id: 'polaroid_mini', label: 'Polaroid Mini (54 × 86 mm)', shortLabel: 'Polaroid Mini', group: 'Cetak & Postcard', widthMm: 54, heightMm: 86 },
  { id: 'postcard_4r', label: 'Postcard 4R (102 × 152 mm)', shortLabel: '4R 10×15', group: 'Cetak & Postcard', widthMm: 102, heightMm: 152 },
  { id: 'photo_5r', label: 'Foto 5R (127 × 178 mm)', shortLabel: '5R 13×18', group: 'Cetak & Postcard', widthMm: 127, heightMm: 178 },
  { id: 'square_80', label: 'Persegi (80 × 80 mm)', shortLabel: '8×8 cm', group: 'Cetak & Postcard', widthMm: 80, heightMm: 80 },
  { id: 'custom', label: 'Kustom (mm)', shortLabel: 'Kustom', group: 'Kustom', widthMm: 40, heightMm: 60 },
];

export const DEFAULT_CROP_STATE: PhotoCropState = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  flipX: false,
  brightness: 100,
  contrast: 100,
};

export const DEFAULT_FRAME_CONFIG: PhotoFrameConfig = {
  mode: 'outset',
  sameAllSides: true,
  topMm: 1,
  rightMm: 1,
  bottomMm: 1,
  leftMm: 1,
};

export const DEFAULT_PHOTO_LAYOUT_CONFIG: PhotoLayoutConfig = {
  paperPreset: 'a4',
  orientation: 'portrait',
  customWidthMm: 210,
  customHeightMm: 297,
  marginMm: 6,
  gapMm: 0,
  autoRotate: true,
  cuttingGuides: 'crop_marks',
  drawPhotoBorder: true,
  borderColor: '#CBD5E1',
  sheetBgColor: '#FFFFFF',
  showSheetInfo: true,
};

export function getPhotoPaperDimensionsMm(config: PhotoLayoutConfig): {
  widthMm: number;
  heightMm: number;
} {
  if (config.paperPreset === 'custom') {
    return {
      widthMm: Math.max(40, Math.min(1000, config.customWidthMm || 210)),
      heightMm: Math.max(40, Math.min(1000, config.customHeightMm || 297)),
    };
  }
  const spec = PHOTO_PAPER_PRESETS[config.paperPreset];
  return config.orientation === 'landscape'
    ? { widthMm: spec.heightMm, heightMm: spec.widthMm }
    : { widthMm: spec.widthMm, heightMm: spec.heightMm };
}

export function normalizeFrameConfig(frame?: PhotoFrameConfig): PhotoFrameConfig | null {
  if (!frame) return null;
  const topMm = Math.max(0, Math.min(30, Number(frame.topMm) || 0));
  const rightMm = frame.sameAllSides ? topMm : Math.max(0, Math.min(30, Number(frame.rightMm) || 0));
  const bottomMm = frame.sameAllSides ? topMm : Math.max(0, Math.min(30, Number(frame.bottomMm) || 0));
  const leftMm = frame.sameAllSides ? topMm : Math.max(0, Math.min(30, Number(frame.leftMm) || 0));
  if (topMm <= 0 && rightMm <= 0 && bottomMm <= 0 && leftMm <= 0) return null;
  return {
    mode: frame.mode === 'inset' ? 'inset' : 'outset',
    sameAllSides: Boolean(frame.sameAllSides),
    topMm,
    rightMm,
    bottomMm,
    leftMm,
  };
}

export function normalizeQuarterTurn(rotation?: number | boolean): PhotoQuarterTurnDeg {
  if (typeof rotation === 'boolean') {
    return rotation ? 90 : 0;
  }
  if (!rotation || !Number.isFinite(rotation)) return 0;
  const snapped = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  if (snapped === 90 || snapped === 180 || snapped === 270) return snapped;
  return 0;
}

export function getTotalPlacementRotationDeg(
  item: Pick<PhotoItem, 'tileRotationDeg'>,
  placementAutoRotated: boolean
): PhotoQuarterTurnDeg {
  const base = normalizeQuarterTurn(item.tileRotationDeg);
  return normalizeQuarterTurn(base + (placementAutoRotated ? 90 : 0));
}

/**
 * Total physical cut box in mm used by packing and cutting guides.
 * Outset adds frame thickness around the outside; Inset keeps cut box at item.widthMm x item.heightMm.
 * When `tileRotationDeg` is 90° or 270° (and not ignored), width and height are swapped cleanly
 * while keeping the canonical `presetId`, `widthMm`, and `heightMm` intact.
 */
export function getPhotoOuterBoxMm(
  item: Pick<PhotoItem, 'widthMm' | 'heightMm' | 'frame' | 'tileRotationDeg'>,
  options?: { ignoreTileRotation?: boolean }
): { widthMm: number; heightMm: number } {
  const f = normalizeFrameConfig(item.frame);
  const baseWidthMm =
    !f || f.mode === 'inset'
      ? Math.max(5, item.widthMm)
      : Math.max(5, item.widthMm + f.leftMm + f.rightMm);
  const baseHeightMm =
    !f || f.mode === 'inset'
      ? Math.max(5, item.heightMm)
      : Math.max(5, item.heightMm + f.topMm + f.bottomMm);

  if (!options?.ignoreTileRotation) {
    const q = normalizeQuarterTurn(item.tileRotationDeg);
    if (q === 90 || q === 270) {
      return { widthMm: baseHeightMm, heightMm: baseWidthMm };
    }
  }

  return { widthMm: baseWidthMm, heightMm: baseHeightMm };
}

/**
 * Returns the 4 frame side thicknesses rotated clockwise by 0°, 90°, 180°, or 270°.
 */
export function getRotatedFrameSidesMm(
  frame: PhotoFrameConfig | undefined,
  rotation: boolean | number
): { top: number; right: number; bottom: number; left: number } {
  const f = normalizeFrameConfig(frame);
  if (!f) return { top: 0, right: 0, bottom: 0, left: 0 };
  const q = normalizeQuarterTurn(rotation);
  if (q === 90) {
    return { top: f.leftMm, right: f.topMm, bottom: f.rightMm, left: f.bottomMm };
  }
  if (q === 180) {
    return { top: f.bottomMm, right: f.leftMm, bottom: f.topMm, left: f.rightMm };
  }
  if (q === 270) {
    return { top: f.rightMm, right: f.bottomMm, bottom: f.leftMm, left: f.topMm };
  }
  return { top: f.topMm, right: f.rightMm, bottom: f.bottomMm, left: f.leftMm };
}

/**
 * Computes inner photo rect in mm inside an outer box `(0, 0, boxW, boxH)` at the given quarter-turn rotation.
 */
export function getPhotoInnerRectMm(
  boxWMm: number,
  boxHMm: number,
  frame: PhotoFrameConfig | undefined,
  rotation: boolean | number
): { xMm: number; yMm: number; wMm: number; hMm: number } {
  const sides = getRotatedFrameSidesMm(frame, rotation);
  const wMm = Math.max(1, boxWMm - sides.left - sides.right);
  const hMm = Math.max(1, boxHMm - sides.top - sides.bottom);
  return {
    xMm: Math.min(boxWMm - 1, sides.left),
    yMm: Math.min(boxHMm - 1, sides.top),
    wMm,
    hMm,
  };
}

/**
 * Rotates frame sides 90° clockwise.
 */
export function rotateFrameConfig90Cw(frame?: PhotoFrameConfig): PhotoFrameConfig | undefined {
  if (!frame) return undefined;
  return {
    ...frame,
    topMm: frame.leftMm,
    rightMm: frame.topMm,
    bottomMm: frame.rightMm,
    leftMm: frame.bottomMm,
  };
}

export function getActiveFrameLabel(frame?: PhotoFrameConfig): string | null {
  const f = normalizeFrameConfig(frame);
  if (!f) return null;
  const modeLabel = f.mode === 'inset' ? 'Dalam' : 'Luar';
  if (f.sameAllSides) {
    return `${modeLabel} ${f.topMm} mm`;
  }
  return `${modeLabel} ${f.topMm}/${f.rightMm}/${f.bottomMm}/${f.leftMm}`;
}

export function resolveItemVariant(item: PhotoItem, variantId?: string): PhotoVariant {
  if (item.groupMode === 'different' && item.variants?.length) {
    const matched = variantId ? item.variants.find((v) => v.id === variantId) : undefined;
    if (matched) return matched;
    return item.variants[0];
  }
  return {
    id: item.id,
    name: item.name,
    srcDataUrl: item.srcDataUrl,
    naturalWidth: item.naturalWidth,
    naturalHeight: item.naturalHeight,
    crop: item.crop,
  };
}
