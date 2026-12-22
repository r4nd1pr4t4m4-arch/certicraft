import {
  DEFAULT_CROP_STATE,
  getPhotoInnerRectMm,
  normalizeFrameConfig,
  normalizeQuarterTurn,
} from './presets';
import type { PhotoCropState, PhotoFrameConfig, PhotoItem } from './types';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat file gambar.'));
    img.src = src;
  });
}

/**
 * Draws a cropped photo into a target canvas context at exact pixel box `(dx, dy, dw, dh)`.
 * Supports rigid 0° / 90° / 180° / 270° clockwise tile rotation plus arbitrary user crop rotation.
 * Works identically for both live preview and 300 DPI PDF raster export.
 */
export function drawCroppedPhotoOnCtx(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  crop: PhotoCropState,
  rotation: boolean | number = 0
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();

  if (crop.bgColor && crop.bgColor !== 'transparent') {
    ctx.fillStyle = crop.bgColor;
    ctx.fillRect(dx, dy, dw, dh);
  }

  const cx = dx + dw / 2;
  const cy = dy + dh / 2;
  ctx.translate(cx, cy);

  const quarterDeg = normalizeQuarterTurn(rotation);
  if (quarterDeg !== 0) {
    ctx.rotate((quarterDeg * Math.PI) / 180);
  }

  // Working box in pre-tile-rotation coordinates
  const isOddQuarter = quarterDeg === 90 || quarterDeg === 270;
  const targetW = isOddQuarter ? dh : dw;
  const targetH = isOddQuarter ? dw : dh;

  const brightness = crop.brightness ?? 100;
  const contrast = crop.contrast ?? 100;
  if (brightness !== 100 || contrast !== 100) {
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
  }

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  const rad = ((crop.rotationDeg || 0) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  // Exact cover scale so the rotated image always fills all 4 corners of the target frame at zoom=1
  const coverScale = Math.max(
    (targetW * absCos + targetH * absSin) / natW,
    (targetW * absSin + targetH * absCos) / natH
  );
  const scale = coverScale * Math.max(1, crop.zoom || 1);

  const drawnW = natW * scale;
  const drawnH = natH * scale;
  const effW = drawnW * absCos + drawnH * absSin;
  const effH = drawnW * absSin + drawnH * absCos;
  const maxPanX = Math.max(0, (effW - targetW) / 2);
  const maxPanY = Math.max(0, (effH - targetH) / 2);

  const tx = (crop.offsetX || 0) * maxPanX;
  const ty = (crop.offsetY || 0) * maxPanY;

  ctx.translate(tx, ty);
  if (crop.rotationDeg) {
    ctx.rotate(rad);
  }
  if (crop.flipX) {
    ctx.scale(-1, 1);
  }

  ctx.drawImage(img, -drawnW / 2, -drawnH / 2, drawnW, drawnH);
  ctx.restore();
}

/**
 * Draws a white-framed (Outset/Inset) cropped photo inside outer cut box `(xMm, yMm, wMm, hMm)` at `pxPerMm`.
 * Supports full 0° / 90° / 180° / 270° clockwise tile rotation of outer box, white frame sides, and photo together.
 * Shared identically by live canvas preview, Studio card thumbnails, and 300 DPI PDF export.
 */
export function drawFramedPhotoOnCtx(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  xMm: number,
  yMm: number,
  outerWMm: number,
  outerHMm: number,
  crop: PhotoCropState,
  frame: PhotoFrameConfig | undefined,
  rotation: boolean | number,
  pxPerMm: number
) {
  const ox = xMm * pxPerMm;
  const oy = yMm * pxPerMm;
  const ow = outerWMm * pxPerMm;
  const oh = outerHMm * pxPerMm;
  const quarterDeg = normalizeQuarterTurn(rotation);

  // White background forms the clean Outset/Inset frame border
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(ox, oy, ow, oh);

  const normalized = normalizeFrameConfig(frame);
  if (!normalized) {
    drawCroppedPhotoOnCtx(ctx, img, ox, oy, ow, oh, crop, quarterDeg);
    return;
  }

  const inner = getPhotoInnerRectMm(outerWMm, outerHMm, normalized, quarterDeg);
  drawCroppedPhotoOnCtx(
    ctx,
    img,
    (xMm + inner.xMm) * pxPerMm,
    (yMm + inner.yMm) * pxPerMm,
    inner.wMm * pxPerMm,
    inner.hMm * pxPerMm,
    crop,
    quarterDeg
  );
}

export async function renderCroppedPhotoBlob(
  item: Pick<PhotoItem, 'srcDataUrl' | 'crop' | 'frame'>,
  outerWidthMm: number,
  outerHeightMm: number,
  dpi = 300,
  rotation: boolean | number = 0
): Promise<{ dataUrl: string; widthPx: number; heightPx: number }> {
  const img = await loadImage(item.srcDataUrl);
  const pxPerMm = dpi / 25.4;
  // Note: outerWidthMm/outerHeightMm here are already the placed box dimensions
  const wPx = Math.max(64, Math.round(outerWidthMm * pxPerMm));
  const hPx = Math.max(64, Math.round(outerHeightMm * pxPerMm));

  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia di browser ini.');

  drawFramedPhotoOnCtx(
    ctx,
    img,
    0,
    0,
    outerWidthMm,
    outerHeightMm,
    item.crop,
    item.frame,
    rotation,
    pxPerMm
  );

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.94),
    widthPx: wPx,
    heightPx: hPx,
  };
}

function makeSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeSamplePortraitSvg(
  bgTop: string,
  bgBottom: string,
  shirtColor: string,
  skinTone: string,
  hairColor: string,
  label: string
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBottom}"/>
      </linearGradient>
    </defs>
    <rect width="600" height="800" fill="url(#bg)"/>
    <ellipse cx="300" cy="790" rx="225" ry="205" fill="${shirtColor}"/>
    <path d="M240 580 L300 660 L360 580 Z" fill="#F8FAFC"/>
    <rect x="262" y="480" width="76" height="105" rx="28" fill="${skinTone}"/>
    <ellipse cx="300" cy="345" rx="112" ry="138" fill="${skinTone}"/>
    <path d="M188 335 C188 180 412 180 412 335 C412 270 365 245 300 245 C235 245 188 270 188 335 Z" fill="${hairColor}"/>
    <circle cx="256" cy="342" r="10" fill="#1E293B"/>
    <circle cx="344" cy="342" r="10" fill="#1E293B"/>
    <path d="M265 408 Q300 434 335 408" fill="none" stroke="#9A3412" stroke-width="6" stroke-linecap="round"/>
    <text x="300" y="758" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="600" fill="rgba(255,255,255,0.85)">${label}</text>
  </svg>`;
}

function makeSamplePostcardSvg(
  skyTop: string,
  skyBottom: string,
  hillA: string,
  hillB: string,
  sunColor: string,
  title: string
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${skyTop}"/>
        <stop offset="100%" stop-color="${skyBottom}"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="800" fill="url(#sky)"/>
    <circle cx="920" cy="210" r="95" fill="${sunColor}" opacity="0.92"/>
    <path d="M0 540 Q300 350 640 490 T1200 430 L1200 800 L0 800 Z" fill="${hillA}"/>
    <path d="M0 620 Q360 470 760 600 T1200 540 L1200 800 L0 800 Z" fill="${hillB}"/>
    <text x="72" y="725" font-family="sans-serif" font-size="40" font-weight="700" fill="rgba(255,255,255,0.92)">${title}</text>
  </svg>`;
}

export type PhotoStarterId = 'pasfoto_mix' | 'postcard_pack';

export function createSamplePhotoStarter(starterId: PhotoStarterId): PhotoItem[] {
  if (starterId === 'postcard_pack') {
    return [
      {
        id: 'sample-pc-1',
        name: 'Contoh Postcard Senja',
        srcDataUrl: makeSvgDataUrl(
          makeSamplePostcardSvg('#1E3A8A', '#F97316', '#7C2D12', '#451A03', '#FEF08A', 'Postcard 4R · Senja')
        ),
        naturalWidth: 1200,
        naturalHeight: 800,
        presetId: 'postcard_4r',
        widthMm: 102,
        heightMm: 152,
        copies: 2,
        label: 'Senja 4R',
        crop: { ...DEFAULT_CROP_STATE },
      },
      {
        id: 'sample-pc-2',
        name: 'Contoh Polaroid Pagi',
        srcDataUrl: makeSvgDataUrl(
          makeSamplePostcardSvg('#0369A1', '#BAE6FD', '#047857', '#064E3B', '#FEF9C3', 'Polaroid · Pagi')
        ),
        naturalWidth: 1200,
        naturalHeight: 800,
        presetId: 'polaroid_mini',
        widthMm: 54,
        heightMm: 86,
        copies: 4,
        label: 'Polaroid',
        frame: { mode: 'inset', sameAllSides: false, topMm: 3, rightMm: 3, bottomMm: 12, leftMm: 3 },
        crop: { ...DEFAULT_CROP_STATE },
      },
    ];
  }

  return [
    {
      id: 'sample-pf-1',
      name: 'Contoh Pasfoto 4×6 Merah',
      srcDataUrl: makeSvgDataUrl(
        makeSamplePortraitSvg('#DC2626', '#B91C1C', '#1E293B', '#F1C7A2', '#1F2937', 'CONTOH 4×6')
      ),
      naturalWidth: 600,
      naturalHeight: 800,
      presetId: 'pasfoto_4x6',
      widthMm: 38.1,
      heightMm: 55.9,
      copies: 6,
      label: '4×6 Merah',
      crop: { ...DEFAULT_CROP_STATE },
    },
    {
      id: 'sample-pf-2',
      name: 'Contoh Pasfoto 3×4 Biru',
      srcDataUrl: makeSvgDataUrl(
        makeSamplePortraitSvg('#2563EB', '#1D4ED8', '#0F172A', '#EBB990', '#27272A', 'CONTOH 3×4')
      ),
      naturalWidth: 600,
      naturalHeight: 800,
      presetId: 'pasfoto_3x4',
      widthMm: 27.9,
      heightMm: 38.1,
      copies: 6,
      label: '3×4 Biru',
      crop: { ...DEFAULT_CROP_STATE },
    },
    {
      id: 'sample-pf-3',
      name: 'Contoh Pasfoto 2×3 Hijau',
      srcDataUrl: makeSvgDataUrl(
        makeSamplePortraitSvg('#059669', '#047857', '#18181B', '#E5B288', '#1C1917', 'CONTOH 2×3')
      ),
      naturalWidth: 600,
      naturalHeight: 800,
      presetId: 'pasfoto_2x3',
      widthMm: 21.6,
      heightMm: 27.9,
      copies: 6,
      label: '2×3',
      crop: { ...DEFAULT_CROP_STATE },
    },
  ];
}
