import {
  getIsoWeekNumber,
  getLocalizedMonthName,
  getLocalizedWeekdayNames,
  isRtlLocale,
} from './date-engines';
import {
  CALENDAR_THEMES,
  buildMonthGrid,
  formatShortDateId,
  getCalendarMonthsSequence,
  getCalendarPaperDimensionsMm,
  getEffectiveCalendarMarginsMm,
  getEffectiveCalendarMedia,
  getEffectiveCalendarSpan,
  getEffectiveMonthsPerPage,
  getEffectivePageMediaStyle,
  getStoredPageImages,
  isSafeCalendarImageSrc,
  isWeekendDay,
} from './presets';
import type {
  CalendarCollageLayout,
  CalendarConfig,
  CalendarImageAsset,
  CalendarLogoAsset,
  CalendarMediaConfig,
  CalendarMonthData,
  CalendarOverlayMode,
  CuttingGuideStyle,
  DateNoteRecord,
} from './types';

export interface CalendarPageCutBox {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

export interface CalendarPageLayout {
  pageIndex: number;
  totalPages: number;
  months: CalendarMonthData[];
  cutBoxes: CalendarPageCutBox[];
}

export interface CalendarSlotBoxes {
  innerBox: CalendarPageCutBox;
  imageBox: CalendarPageCutBox | null;
  calendarBox: CalendarPageCutBox;
}

export function getActivePageImages(
  media: CalendarMediaConfig,
  pageIndex: number
): CalendarImageAsset[] {
  const style = getEffectivePageMediaStyle(media, pageIndex);
  if (style.slot === 'none') return [];
  return getStoredPageImages(media, pageIndex);
}

/**
 * Computes responsive, non-overlapping collage sub-boxes inside `imageBox` for 1 to 4 images.
 */
export function computeCollageTileBoxes(
  imageBox: CalendarPageCutBox,
  count: number,
  collageLayout: CalendarCollageLayout = 'auto',
  gapMm = 2.2
): CalendarPageCutBox[] {
  const n = Math.max(0, Math.min(4, Math.floor(count)));
  if (n === 0) return [];
  if (n === 1) return [{ ...imageBox }];

  const { xMm: x, yMm: y, wMm: w, hMm: h } = imageBox;
  const maxSafeGap = Math.max(0, Math.min(w, h) * 0.18);
  const gap = Math.max(0, Math.min(gapMm, maxSafeGap));
  const isWide = w >= h;

  const splitRow = (box: CalendarPageCutBox, k: number): CalendarPageCutBox[] => {
    const tileW = (box.wMm - gap * (k - 1)) / k;
    return Array.from({ length: k }, (_, i) => ({
      xMm: box.xMm + i * (tileW + gap),
      yMm: box.yMm,
      wMm: tileW,
      hMm: box.hMm,
    }));
  };

  const splitCol = (box: CalendarPageCutBox, k: number): CalendarPageCutBox[] => {
    const tileH = (box.hMm - gap * (k - 1)) / k;
    return Array.from({ length: k }, (_, i) => ({
      xMm: box.xMm,
      yMm: box.yMm + i * (tileH + gap),
      wMm: box.wMm,
      hMm: tileH,
    }));
  };

  if (n === 2) {
    if (collageLayout === 'row') return splitRow(imageBox, 2);
    if (collageLayout === 'column') return splitCol(imageBox, 2);
    if (collageLayout === 'feature') {
      if (isWide) {
        const w0 = (w - gap) * 0.6;
        const w1 = w - gap - w0;
        return [
          { xMm: x, yMm: y, wMm: w0, hMm: h },
          { xMm: x + w0 + gap, yMm: y, wMm: w1, hMm: h },
        ];
      }
      const h0 = (h - gap) * 0.6;
      const h1 = h - gap - h0;
      return [
        { xMm: x, yMm: y, wMm: w, hMm: h0 },
        { xMm: x, yMm: y + h0 + gap, wMm: w, hMm: h1 },
      ];
    }
    return isWide ? splitRow(imageBox, 2) : splitCol(imageBox, 2);
  }

  if (n === 3) {
    if (collageLayout === 'row') return splitRow(imageBox, 3);
    if (collageLayout === 'column') return splitCol(imageBox, 3);
    // 'auto' | 'feature' | 'grid' -> 1 primary + 2 secondary
    if (isWide) {
      const w0 = (w - gap) * 0.56;
      const w1 = w - gap - w0;
      const rightBox: CalendarPageCutBox = {
        xMm: x + w0 + gap,
        yMm: y,
        wMm: w1,
        hMm: h,
      };
      return [{ xMm: x, yMm: y, wMm: w0, hMm: h }, ...splitCol(rightBox, 2)];
    }
    const h0 = (h - gap) * 0.56;
    const h1 = h - gap - h0;
    const bottomBox: CalendarPageCutBox = {
      xMm: x,
      yMm: y + h0 + gap,
      wMm: w,
      hMm: h1,
    };
    return [{ xMm: x, yMm: y, wMm: w, hMm: h0 }, ...splitRow(bottomBox, 2)];
  }

  // n === 4
  if (collageLayout === 'row') return splitRow(imageBox, 4);
  if (collageLayout === 'column') return splitCol(imageBox, 4);
  if (collageLayout === 'feature') {
    if (isWide) {
      const w0 = (w - gap) * 0.55;
      const w1 = w - gap - w0;
      const rightBox: CalendarPageCutBox = {
        xMm: x + w0 + gap,
        yMm: y,
        wMm: w1,
        hMm: h,
      };
      return [{ xMm: x, yMm: y, wMm: w0, hMm: h }, ...splitCol(rightBox, 3)];
    }
    const h0 = (h - gap) * 0.55;
    const h1 = h - gap - h0;
    const bottomBox: CalendarPageCutBox = {
      xMm: x,
      yMm: y + h0 + gap,
      wMm: w,
      hMm: h1,
    };
    return [{ xMm: x, yMm: y, wMm: w, hMm: h0 }, ...splitRow(bottomBox, 3)];
  }

  // 'auto' | 'grid' -> 2x2 grid
  const tileW = (w - gap) / 2;
  const tileH = (h - gap) / 2;
  return [
    { xMm: x, yMm: y, wMm: tileW, hMm: tileH },
    { xMm: x + tileW + gap, yMm: y, wMm: tileW, hMm: tileH },
    { xMm: x, yMm: y + tileH + gap, wMm: tileW, hMm: tileH },
    { xMm: x + tileW + gap, yMm: y + tileH + gap, wMm: tileW, hMm: tileH },
  ];
}

export function computeCalendarSlotBoxes(
  config: CalendarConfig,
  pageIndex = 0
): CalendarSlotBoxes {
  const { widthMm, heightMm } = getCalendarPaperDimensionsMm(config);
  const margins = getEffectiveCalendarMarginsMm(config);
  const innerW = Math.max(40, widthMm - margins.left - margins.right);
  const innerH = Math.max(40, heightMm - margins.top - margins.bottom);
  const clampedLeft = Math.min(margins.left, Math.max(0, widthMm - innerW));
  const clampedTop = Math.min(margins.top, Math.max(0, heightMm - innerH));

  const innerBox: CalendarPageCutBox = {
    xMm: clampedLeft,
    yMm: clampedTop,
    wMm: innerW,
    hMm: innerH,
  };

  const media = getEffectiveCalendarMedia(config);
  const pageStyle = getEffectivePageMediaStyle(media, pageIndex);
  if (pageStyle.slot === 'none') {
    return { innerBox, imageBox: null, calendarBox: innerBox };
  }

  if (pageStyle.slot === 'background') {
    return {
      innerBox,
      imageBox: { xMm: 0, yMm: 0, wMm: widthMm, hMm: heightMm },
      calendarBox: innerBox,
    };
  }

  const ratio = Math.max(0.15, Math.min(0.6, pageStyle.areaRatioPct / 100));
  const gapMm = 3.8;

  if (pageStyle.slot === 'top') {
    const imgH = (innerBox.hMm - gapMm) * ratio;
    const calH = innerBox.hMm - imgH - gapMm;
    return {
      innerBox,
      imageBox: { xMm: innerBox.xMm, yMm: innerBox.yMm, wMm: innerBox.wMm, hMm: imgH },
      calendarBox: {
        xMm: innerBox.xMm,
        yMm: innerBox.yMm + imgH + gapMm,
        wMm: innerBox.wMm,
        hMm: calH,
      },
    };
  }

  const imgW = (innerBox.wMm - gapMm) * ratio;
  const calW = innerBox.wMm - imgW - gapMm;

  if (pageStyle.slot === 'left') {
    return {
      innerBox,
      imageBox: { xMm: innerBox.xMm, yMm: innerBox.yMm, wMm: imgW, hMm: innerBox.hMm },
      calendarBox: {
        xMm: innerBox.xMm + imgW + gapMm,
        yMm: innerBox.yMm,
        wMm: calW,
        hMm: innerBox.hMm,
      },
    };
  }

  // right
  return {
    innerBox,
    imageBox: {
      xMm: innerBox.xMm + calW + gapMm,
      yMm: innerBox.yMm,
      wMm: imgW,
      hMm: innerBox.hMm,
    },
    calendarBox: {
      xMm: innerBox.xMm,
      yMm: innerBox.yMm,
      wMm: calW,
      hMm: innerBox.hMm,
    },
  };
}

function getGridDimensionsForCount(
  perPage: number,
  availWMm: number,
  availHMm: number
): { cols: number; rows: number } {
  const isWide = availWMm >= availHMm;
  if (perPage === 1) return { cols: 1, rows: 1 };
  if (perPage === 2) return isWide ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
  if (perPage === 3) return isWide ? { cols: 3, rows: 1 } : { cols: 1, rows: 3 };
  if (perPage === 4) return { cols: 2, rows: 2 };
  if (perPage === 6) return isWide ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
  return isWide ? { cols: 4, rows: 3 } : { cols: 3, rows: 4 };
}

export function computeCalendarPages(
  config: CalendarConfig,
  allNotesMap: Record<string, DateNoteRecord[]>
): CalendarPageLayout[] {
  const media = getEffectiveCalendarMedia(config);
  const perPage = getEffectiveMonthsPerPage(config);
  const seq = getCalendarMonthsSequence(config);
  const monthsData = seq.map(({ year, month }) =>
    buildMonthGrid(year, month, config, allNotesMap, getLocalizedMonthName(year, month, config.locale))
  );

  const totalPages = Math.ceil(monthsData.length / perPage);
  const pages: CalendarPageLayout[] = [];
  const hasAnyLogo = Boolean(media.logo?.srcDataUrl || media.secondaryLogo?.srcDataUrl);
  const gapMm = perPage >= 6 ? 3 : 4.5;

  for (let p = 0; p < totalPages; p++) {
    const { innerBox, calendarBox } = computeCalendarSlotBoxes(config, p);
    const pageStyle = getEffectivePageMediaStyle(media, p);
    const hasSplitImage =
      pageStyle.slot === 'top' || pageStyle.slot === 'left' || pageStyle.slot === 'right';
    const hasMultiCardCutBoxes =
      !hasSplitImage && !hasAnyLogo && (perPage === 2 || perPage === 3 || perPage === 4);

    const chunk = monthsData.slice(p * perPage, p * perPage + perPage);
    let cutBoxes: CalendarPageCutBox[];
    if (hasMultiCardCutBoxes) {
      const { cols, rows } = getGridDimensionsForCount(perPage, calendarBox.wMm, calendarBox.hMm);
      const cardW = (calendarBox.wMm - gapMm * (cols - 1)) / cols;
      const cardH = (calendarBox.hMm - gapMm * (rows - 1)) / rows;
      cutBoxes = chunk.map((_, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        return {
          xMm: calendarBox.xMm + c * (cardW + gapMm),
          yMm: calendarBox.yMm + r * (cardH + gapMm),
          wMm: cardW,
          hMm: cardH,
        };
      });
    } else {
      cutBoxes = [innerBox];
    }
    pages.push({ pageIndex: p, totalPages, months: chunk, cutBoxes });
  }

  return pages;
}

export { isSafeCalendarImageSrc };

export function collectCalendarMediaUrls(config: CalendarConfig): string[] {
  const media = getEffectiveCalendarMedia(config);
  const urls = new Set<string>();
  const addSafe = (src: unknown) => {
    if (isSafeCalendarImageSrc(src)) {
      urls.add(src.trim());
    }
  };
  if (media.sharedImages) {
    for (const img of media.sharedImages) {
      addSafe(img?.srcDataUrl);
    }
  }
  addSafe(media.sharedImage?.srcDataUrl);
  if (media.pageImageSets) {
    for (const list of Object.values(media.pageImageSets)) {
      if (Array.isArray(list)) {
        for (const img of list) {
          addSafe(img?.srcDataUrl);
        }
      }
    }
  }
  if (media.pageImages) {
    for (const img of Object.values(media.pageImages)) {
      addSafe(img?.srcDataUrl);
    }
  }
  addSafe(media.logo?.srcDataUrl);
  addSafe(media.secondaryLogo?.srcDataUrl);
  return Array.from(urls);
}

export async function preloadCalendarMediaImages(
  config: CalendarConfig
): Promise<Map<string, HTMLImageElement>> {
  const urls = collectCalendarMediaUrls(config);
  const cache = new Map<string, HTMLImageElement>();
  await Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((resolve) => {
          if (!isSafeCalendarImageSrc(src)) {
            resolve();
            return;
          }
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            cache.set(src, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = src;
        })
    )
  );
  return cache;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

type TextMeasurer = Pick<CanvasRenderingContext2D, 'measureText'>;

function fitText(ctx: TextMeasurer, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return s.length > 1 ? `${s}…` : s;
}

/**
 * Automatically wraps text across up to `maxLines` lines so no line exceeds `maxWidth`.
 * Strips dangling `·` separators at line breaks and applies graceful ellipsis only on the final line if still overflowing.
 */
export function wrapTextLines(
  ctx: TextMeasurer,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || maxWidth <= 0 || maxLines <= 0) return [];
  if (maxLines === 1 || ctx.measureText(normalized).width <= maxWidth) {
    return [fitText(ctx, normalized, maxWidth)];
  }

  const tokens = normalized.split(' ');
  const lines: string[] = [];
  let current = '';
  let idx = 0;

  const cleanLineEdge = (line: string) => line.replace(/\s*·\s*$/, '').trim();

  while (idx < tokens.length) {
    const token = tokens[idx];

    // On the final allowed line, fit all remaining text cleanly with ellipsis if needed
    if (lines.length === maxLines - 1) {
      const restTokens = current ? [current, ...tokens.slice(idx)] : tokens.slice(idx);
      const remainder = restTokens.join(' ').replace(/^\s*·\s*/, '').trim();
      if (remainder) {
        lines.push(fitText(ctx, remainder, maxWidth));
      }
      current = '';
      break;
    }

    // Avoid starting a fresh line with a lone middle-dot separator
    if (!current && token === '·') {
      idx += 1;
      continue;
    }

    const candidate = current ? `${current} ${token}` : token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      idx += 1;
      continue;
    }

    if (current) {
      const pushed = cleanLineEdge(current);
      if (pushed) lines.push(pushed);
      current = '';
      // Re-evaluate current token on the new line (or skip if lone separator)
      if (token === '·') {
        idx += 1;
      }
      continue;
    }

    // Single token alone is wider than maxWidth: break token by character
    let sliceLen = token.length - 1;
    while (sliceLen > 1 && ctx.measureText(token.slice(0, sliceLen)).width > maxWidth) {
      sliceLen -= 1;
    }
    const head = token.slice(0, Math.max(1, sliceLen));
    const tail = token.slice(Math.max(1, sliceLen));
    lines.push(head);
    if (tail) {
      tokens[idx] = tail;
    } else {
      idx += 1;
    }
  }

  if (current) {
    const pushed = cleanLineEdge(current);
    if (pushed) lines.push(pushed);
  }

  return lines.slice(0, maxLines);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(15, 23, 42, ${alpha})`;
}

export function drawCroppedCalendarImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  asset: CalendarImageAsset,
  x: number,
  y: number,
  w: number,
  h: number,
  options: {
    radiusPx: number;
    opacity: number;
    overlayMode: CalendarOverlayMode;
    overlayOpacity: number;
    themeHeaderBg: string;
    caption?: string;
    captionFontFamily?: string;
    pxPerMm?: number;
    borderColor?: string;
    borderWidthPx?: number;
  }
) {
  if (w <= 0 || h <= 0) return;
  const natW = img.naturalWidth || asset.naturalWidth || 1;
  const natH = img.naturalHeight || asset.naturalHeight || 1;
  const rot = asset.rotationDeg ?? 0;
  const isRotatedQuarter = rot === 90 || rot === 270;
  const effW = isRotatedQuarter ? natH : natW;
  const effH = isRotatedQuarter ? natW : natH;

  const coverScale = Math.max(w / effW, h / effH);
  const zoom = Math.max(1, Math.min(3, asset.zoom || 1));
  const scale = coverScale * zoom;

  const drawnEffW = effW * scale;
  const drawnEffH = effH * scale;
  const maxPanX = Math.max(0, (drawnEffW - w) / 2);
  const maxPanY = Math.max(0, (drawnEffH - h) / 2);
  const panX = Math.max(-1, Math.min(1, asset.offsetX || 0)) * maxPanX;
  const panY = Math.max(-1, Math.min(1, asset.offsetY || 0)) * maxPanY;

  ctx.save();
  if (options.radiusPx > 0) {
    drawRoundedRect(ctx, x, y, w, h, options.radiusPx);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = Math.max(0.1, Math.min(1, options.opacity));

  ctx.translate(x + w / 2 + panX, y + h / 2 + panY);
  if (rot !== 0) {
    ctx.rotate((rot * Math.PI) / 180);
  }
  const drawW = natW * scale;
  const drawH = natH * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;

  // Contrast overlay / scrim
  if (options.overlayMode !== 'none' && options.overlayOpacity > 0) {
    const a = Math.max(0, Math.min(0.85, options.overlayOpacity));
    if (options.overlayMode === 'dark') {
      ctx.fillStyle = `rgba(15, 23, 42, ${a})`;
    } else if (options.overlayMode === 'light') {
      ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
    } else {
      ctx.fillStyle = hexToRgba(options.themeHeaderBg, a);
    }
    ctx.fillRect(x, y, w, h);
  }

  // Per-image caption with measured dark gradient scrim and auto-wrap (up to 2 lines)
  const captionText = (options.caption ?? '').trim();
  if (captionText && w >= 28 && h >= 24) {
    const pxMm = options.pxPerMm ?? Math.max(1, Math.min(w, h) / 40);
    const fontFamily =
      options.captionFontFamily || '"Plus Jakarta Sans", system-ui, sans-serif';
    const fontSize = Math.max(
      6.5,
      Math.min(2.6 * pxMm, Math.min(w, h) * 0.11, h * 0.18)
    );
    const padX = Math.max(4, Math.min(2.6 * pxMm, w * 0.08));
    const padBottom = Math.max(3, Math.min(2.0 * pxMm, h * 0.07));
    const lineH = fontSize * 1.24;

    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    const maxCaptionLines = h >= lineH * 4.2 ? 2 : 1;
    const lines = wrapTextLines(ctx, captionText, Math.max(16, w - padX * 2), maxCaptionLines);
    if (lines.length > 0) {
      const textBlockH = lines.length * lineH;
      const scrimH = Math.min(h * 0.56, textBlockH + padBottom * 2 + fontSize * 1.3);
      const scrimTop = y + h - scrimH;
      const grad = ctx.createLinearGradient(0, scrimTop, 0, y + h);
      grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
      grad.addColorStop(0.45, 'rgba(15, 23, 42, 0.56)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.82)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, scrimTop, w, scrimH);

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const firstLineCenterY = y + h - padBottom - textBlockH + lineH / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, x + padX, firstLineCenterY + idx * lineH);
      });
    }
  }

  ctx.restore();

  if (options.borderColor) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, options.radiusPx);
    ctx.strokeStyle = options.borderColor;
    ctx.lineWidth = options.borderWidthPx ?? 1;
    ctx.stroke();
    ctx.restore();
  }
}

interface ComputedLogoMetric {
  img: HTMLImageElement;
  drawW: number;
  drawH: number;
  reservePx: number;
}

function computeSideLogoMetric(
  logo: CalendarLogoAsset | null | undefined,
  imageCache: Map<string, HTMLImageElement> | undefined,
  bandW: number,
  refBandH: number,
  gap: number
): ComputedLogoMetric | null {
  if (!imageCache || !logo?.srcDataUrl) return null;
  const img = imageCache.get(logo.srcDataUrl);
  if (!img || !img.complete || img.naturalWidth <= 0) return null;

  const scaleFactor = Math.max(0.5, Math.min(1.3, (logo.scalePct || 85) / 100));
  const maxLogoH = refBandH * 0.74 * Math.min(1.15, scaleFactor);
  // Cap each side at 20% of band width so Left and Right logos can NEVER overlap each other or crowd out title text
  const maxLogoW = Math.min(bandW * 0.2, maxLogoH * 3.0);
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);

  let drawH = maxLogoH;
  let drawW = drawH * aspect;
  if (drawW > maxLogoW) {
    drawW = maxLogoW;
    drawH = drawW / aspect;
  }

  return {
    img,
    drawW,
    drawH,
    reservePx: drawW + gap,
  };
}

function measureHeaderLogoReserves(
  leftLogo: CalendarLogoAsset | null | undefined,
  rightLogo: CalendarLogoAsset | null | undefined,
  imageCache: Map<string, HTMLImageElement> | undefined,
  bandW: number,
  refBandH: number,
  padX: number
): { leftReservePx: number; rightReservePx: number; hasLeft: boolean; hasRight: boolean } {
  const gap = Math.max(4, padX * 0.75);
  const left = computeSideLogoMetric(leftLogo, imageCache, bandW, refBandH, gap);
  const right = computeSideLogoMetric(rightLogo, imageCache, bandW, refBandH, gap);
  return {
    leftReservePx: left?.reservePx ?? 0,
    rightReservePx: right?.reservePx ?? 0,
    hasLeft: Boolean(left),
    hasRight: Boolean(right),
  };
}

function drawHeaderLogos(
  ctx: CanvasRenderingContext2D,
  leftLogo: CalendarLogoAsset | null | undefined,
  rightLogo: CalendarLogoAsset | null | undefined,
  imageCache: Map<string, HTMLImageElement> | undefined,
  bandX: number,
  bandY: number,
  bandW: number,
  bandH: number,
  padX: number,
  refBandH = bandH
): { leftReservePx: number; rightReservePx: number; hasLeft: boolean; hasRight: boolean } {
  const gap = Math.max(4, padX * 0.75);
  const left = computeSideLogoMetric(leftLogo, imageCache, bandW, refBandH, gap);
  const right = computeSideLogoMetric(rightLogo, imageCache, bandW, refBandH, gap);

  const paint = (metric: ComputedLogoMetric | null, side: 'left' | 'right') => {
    if (!metric) return;
    const ly = bandY + (bandH - metric.drawH) / 2;
    const lx = side === 'left' ? bandX + padX : bandX + bandW - padX - metric.drawW;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(metric.img, lx, ly, metric.drawW, metric.drawH);
    ctx.restore();
  };

  paint(left, 'left');
  paint(right, 'right');

  return {
    leftReservePx: left?.reservePx ?? 0,
    rightReservePx: right?.reservePx ?? 0,
    hasLeft: Boolean(left),
    hasRight: Boolean(right),
  };
}

function drawCanvasCuttingGuides(
  ctx: CanvasRenderingContext2D,
  cutBoxes: CalendarPageCutBox[],
  pxPerMm: number,
  style: CuttingGuideStyle
) {
  if (style === 'none') return;
  ctx.save();
  const markLen = 4.2 * pxPerMm;
  const markOffset = 1.2 * pxPerMm;

  for (const box of cutBoxes) {
    const x = box.xMm * pxPerMm;
    const y = box.yMm * pxPerMm;
    const w = box.wMm * pxPerMm;
    const h = box.hMm * pxPerMm;

    if (style === 'dashed' || style === 'both') {
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.72)';
      ctx.lineWidth = Math.max(0.8, 0.18 * pxPerMm);
      ctx.setLineDash([2.2 * pxPerMm, 1.8 * pxPerMm]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }

    if (style === 'crop_marks' || style === 'both') {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(1, 0.22 * pxPerMm);
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x - markOffset - markLen, y);
      ctx.lineTo(x - markOffset, y);
      ctx.moveTo(x, y - markOffset - markLen);
      ctx.lineTo(x, y - markOffset);
      // Top-right
      ctx.moveTo(x + w + markOffset, y);
      ctx.lineTo(x + w + markOffset + markLen, y);
      ctx.moveTo(x + w, y - markOffset - markLen);
      ctx.lineTo(x + w, y - markOffset);
      // Bottom-left
      ctx.moveTo(x - markOffset - markLen, y + h);
      ctx.lineTo(x - markOffset, y + h);
      ctx.moveTo(x, y + h + markOffset);
      ctx.lineTo(x, y + h + markOffset + markLen);
      // Bottom-right
      ctx.moveTo(x + w + markOffset, y + h);
      ctx.lineTo(x + w + markOffset + markLen, y + h);
      ctx.moveTo(x + w, y + h + markOffset);
      ctx.lineTo(x + w, y + h + markOffset + markLen);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export interface RenderedDateHitbox {
  dateIso: string;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

export interface RenderCalendarPageOptions {
  drawCutGuides?: boolean;
  fontFamily?: string;
  selectedDateIso?: string | null;
  imageCache?: Map<string, HTMLImageElement>;
  showEmptyImagePlaceholder?: boolean;
}

/**
 * Renders one calendar page onto an HTML5 Canvas at arbitrary `pxPerMm`.
 * Supports 1, 2, 3, 4, 6, and 12 months per page, structured image slots,
 * institution header logo, and returns clickable date hitboxes in mm.
 */
export function renderCalendarPageToCanvas(
  canvas: HTMLCanvasElement,
  config: CalendarConfig,
  page: CalendarPageLayout,
  pxPerMm: number,
  options?: RenderCalendarPageOptions
): RenderedDateHitbox[] {
  const { widthMm, heightMm } = getCalendarPaperDimensionsMm(config);
  const wPx = Math.round(widthMm * pxPerMm);
  const hPx = Math.round(heightMm * pxPerMm);
  if (canvas.width !== wPx) canvas.width = wPx;
  if (canvas.height !== hPx) canvas.height = hPx;

  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const theme = CALENDAR_THEMES[config.themeId] ?? CALENDAR_THEMES.classic;
  const accent = config.accentColor || theme.accent;
  const font = options?.fontFamily || '"Plus Jakarta Sans", system-ui, sans-serif';
  const rtl = isRtlLocale(config.locale);
  const span = getEffectiveCalendarSpan(config);
  const perPage = getEffectiveMonthsPerPage(config);
  const media = getEffectiveCalendarMedia(config);
  const pageStyle = getEffectivePageMediaStyle(media, page.pageIndex);
  const activePageImages = getActivePageImages(media, page.pageIndex);
  const loadedActivePairs = activePageImages
    .map((asset) => ({
      asset,
      imgEl: options?.imageCache?.get(asset.srcDataUrl),
    }))
    .filter(
      (item): item is { asset: CalendarImageAsset; imgEl: HTMLImageElement } =>
        Boolean(item.imgEl && item.imgEl.complete && item.imgEl.naturalWidth > 0)
    );
  const hasFullBgImage = pageStyle.slot === 'background' && loadedActivePairs.length > 0;
  const hitboxes: RenderedDateHitbox[] = [];

  // Paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, wPx, hPx);

  const { imageBox, calendarBox } = computeCalendarSlotBoxes(config, page.pageIndex);

  // 1. Draw Background Image Collage (if full-bleed background slot)
  if (pageStyle.slot === 'background' && imageBox) {
    if (activePageImages.length > 0) {
      const tileBoxes = computeCollageTileBoxes(
        imageBox,
        activePageImages.length,
        pageStyle.collageLayout ?? 'auto',
        pageStyle.collageGapMm ?? 2.2
      );
      activePageImages.forEach((asset, idx) => {
        const tile = tileBoxes[idx];
        const imgEl = options?.imageCache?.get(asset.srcDataUrl);
        if (!tile || !imgEl || !imgEl.complete || imgEl.naturalWidth <= 0) return;
        const tileRadPx = Math.max(0, (asset.borderRadiusMm ?? 0) * pxPerMm);
        drawCroppedCalendarImage(
          ctx,
          imgEl,
          asset,
          tile.xMm * pxPerMm,
          tile.yMm * pxPerMm,
          tile.wMm * pxPerMm,
          tile.hMm * pxPerMm,
          {
            radiusPx: tileRadPx,
            opacity: asset.opacity ?? pageStyle.opacity,
            overlayMode: asset.overlayMode ?? pageStyle.overlayMode,
            overlayOpacity: asset.overlayOpacity ?? pageStyle.overlayOpacity,
            themeHeaderBg: theme.headerBg,
            caption: asset.caption,
            captionFontFamily: font,
            pxPerMm,
          }
        );
      });
    } else if (options?.showEmptyImagePlaceholder) {
      ctx.save();
      ctx.fillStyle = 'rgba(79, 70, 229, 0.04)';
      ctx.fillRect(0, 0, wPx, hPx);
      ctx.restore();
    }
  }

  // 2. Draw Split Image Collage Slot (top / left / right)
  if (
    imageBox &&
    (pageStyle.slot === 'top' || pageStyle.slot === 'left' || pageStyle.slot === 'right')
  ) {
    const ix = imageBox.xMm * pxPerMm;
    const iy = imageBox.yMm * pxPerMm;
    const iw = imageBox.wMm * pxPerMm;
    const ih = imageBox.hMm * pxPerMm;
    const defaultRad = 2.2 * pxPerMm;

    if (activePageImages.length > 0) {
      const tileBoxes = computeCollageTileBoxes(
        imageBox,
        activePageImages.length,
        pageStyle.collageLayout ?? 'auto',
        pageStyle.collageGapMm ?? 2.2
      );
      activePageImages.forEach((asset, idx) => {
        const tile = tileBoxes[idx];
        const imgEl = options?.imageCache?.get(asset.srcDataUrl);
        if (!tile || !imgEl || !imgEl.complete || imgEl.naturalWidth <= 0) return;
        const tx = tile.xMm * pxPerMm;
        const ty = tile.yMm * pxPerMm;
        const tw = tile.wMm * pxPerMm;
        const th = tile.hMm * pxPerMm;
        const tileRadPx = Math.max(0, (asset.borderRadiusMm ?? 2.2) * pxPerMm);
        drawCroppedCalendarImage(ctx, imgEl, asset, tx, ty, tw, th, {
          radiusPx: tileRadPx,
          opacity: asset.opacity ?? pageStyle.opacity,
          overlayMode: asset.overlayMode ?? pageStyle.overlayMode,
          overlayOpacity: asset.overlayOpacity ?? pageStyle.overlayOpacity,
          themeHeaderBg: theme.headerBg,
          caption: asset.caption,
          captionFontFamily: font,
          pxPerMm,
          borderColor: theme.border,
          borderWidthPx: Math.max(0.6, 0.18 * pxPerMm),
        });
      });
    } else if (options?.showEmptyImagePlaceholder) {
      ctx.save();
      drawRoundedRect(ctx, ix, iy, iw, ih, defaultRad);
      ctx.fillStyle = 'rgba(79, 70, 229, 0.05)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(79, 70, 229, 0.35)';
      ctx.lineWidth = Math.max(1, 0.3 * pxPerMm);
      ctx.setLineDash([2.5 * pxPerMm, 2 * pxPerMm]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#4F46E5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const phFontSize = Math.max(8, Math.min(15, Math.min(iw, ih) * 0.09));
      ctx.font = `600 ${phFontSize}px ${font}`;
      const phText =
        media.scope === 'per_page' || media.slotScope === 'per_page'
          ? `Area Gambar Hal. ${page.pageIndex + 1} (Maks. 4 Foto) — Unggah di Tab Gambar`
          : 'Area Gambar Kalender (Maks. 4 Foto) — Unggah Foto di Tab Gambar';
      const phLines = wrapTextLines(ctx, phText, Math.max(20, iw - 12), 3);
      const phLineH = phFontSize * 1.25;
      const phStartY = iy + ih / 2 - ((phLines.length - 1) * phLineH) / 2;
      phLines.forEach((line, idx) => {
        ctx.fillText(line, ix + iw / 2, phStartY + idx * phLineH);
      });
      ctx.restore();
    }
  }

  const cardSurfaceBg = hasFullBgImage
    ? hexToRgba(theme.bg, 0.88)
    : theme.bg;
  const cardSubSurfaceBg = hasFullBgImage
    ? hexToRgba(theme.surface, 0.9)
    : theme.surface;

  const weekdays = getLocalizedWeekdayNames(
    config.locale,
    config.weekStart,
    perPage <= 2 ? 'short' : 'narrow'
  );
  const orderedWeekdays = rtl ? [...weekdays].reverse() : weekdays;

  const drawSingleMonth = (
    monthData: CalendarMonthData,
    xMm: number,
    yMm: number,
    boxWMm: number,
    boxHMm: number,
    compact: boolean,
    includeLogoInMonthHeader = false
  ) => {
    const x = xMm * pxPerMm;
    const y = yMm * pxPerMm;
    const w = boxWMm * pxPerMm;
    const h = boxHMm * pxPerMm;

    // Card surface
    drawRoundedRect(ctx, x, y, w, h, (compact ? 1.2 : 2) * pxPerMm);
    ctx.fillStyle = cardSurfaceBg;
    ctx.fill();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = Math.max(0.6, (compact ? 0.16 : 0.24) * pxPerMm);
    ctx.stroke();

    const padX = (compact ? 1.8 : 4.2) * pxPerMm;
    const baseHeaderH = compact
      ? Math.max(5.4 * pxPerMm, h * 0.15)
      : Math.max(12.5 * pxPerMm, Math.min(24 * pxPerMm, h * 0.13));

    const logoReserves = includeLogoInMonthHeader
      ? measureHeaderLogoReserves(
          media.logo,
          media.secondaryLogo,
          options?.imageCache,
          w,
          baseHeaderH,
          padX
        )
      : { leftReservePx: 0, rightReservePx: 0, hasLeft: false, hasRight: false };

    const leftLogoPad = logoReserves.leftReservePx;
    const rightLogoPad = logoReserves.rightReservePx;
    const hasRightLogo = logoReserves.hasRight;

    const titleSize = compact
      ? Math.max(4.8, Math.min(baseHeaderH * 0.44, w * 0.088))
      : Math.max(8.5, Math.min(baseHeaderH * 0.36, w * 0.056));
    const subSize = compact
      ? Math.max(3.4, titleSize * 0.56)
      : Math.max(5.6, titleSize * 0.42);

    const semesterTag =
      span === 'academic'
        ? monthData.month >= 7
          ? ' · Smt. Ganjil'
          : ' · Smt. Genap'
        : '';
    const monthTitle = `${monthData.label} ${monthData.year}${compact ? '' : semesterTag}`;
    const safeLeft = x + padX + leftLogoPad;
    const safeRight = x + w - padX - rightLogoPad;
    const usableHeaderW = Math.max(20, safeRight - safeLeft);

    const subParts: string[] = [];
    if (config.showHijri) subParts.push(monthData.hijriRangeLabel);
    if (config.showJavanese) subParts.push(monthData.javaneseRangeLabel);
    const subJoined = subParts.join(' · ');
    const extraTitle = !compact && perPage === 1 && config.title.trim() ? config.title.trim() : '';

    ctx.font = `700 ${titleSize}px ${font}`;
    const titleFullW = ctx.measureText(monthTitle).width;
    ctx.font = `500 ${subSize}px ${font}`;
    const subFullW = subJoined ? ctx.measureText(subJoined).width : 0;
    const minInlineGap = compact ? Math.max(3, 1.8 * pxPerMm) : Math.max(6, 5.0 * pxPerMm);

    type HeaderLayoutMode = 'centered_stacked' | 'inline_split' | 'stacked';
    let layoutMode: HeaderLayoutMode;
    let titleLines: string[] = [];
    let subLines: string[] = [];
    const titleLineH = titleSize * (compact ? 1.14 : 1.16);
    const subLineH = subSize * (compact ? 1.16 : 1.24);
    let blockGap = 0;
    let headerH = baseHeaderH;

    if (!compact && includeLogoInMonthHeader && hasRightLogo) {
      layoutMode = 'centered_stacked';
      const maxCorridorW = usableHeaderW * 0.96;
      ctx.font = `700 ${titleSize}px ${font}`;
      titleLines = wrapTextLines(ctx, monthTitle, maxCorridorW, 2);
      const combinedSub = [extraTitle, subJoined].filter(Boolean).join(' · ');
      if (combinedSub) {
        ctx.font = `500 ${subSize}px ${font}`;
        subLines = wrapTextLines(ctx, combinedSub, maxCorridorW, 2);
      }
      blockGap = subLines.length > 0 ? Math.max(2, subSize * 0.44) : 0;
      const padY = Math.max(2.2 * pxPerMm, titleSize * 0.26);
      const contentH = titleLines.length * titleLineH + blockGap + subLines.length * subLineH;
      headerH = Math.min(h * 0.28, Math.max(baseHeaderH, contentH + padY * 2));
    } else if (
      !extraTitle &&
      titleFullW <= usableHeaderW &&
      (!subJoined || titleFullW + subFullW + minInlineGap <= usableHeaderW)
    ) {
      layoutMode = 'inline_split';
      titleLines = [monthTitle];
      subLines = subJoined ? [subJoined] : [];
      headerH = baseHeaderH;
    } else {
      layoutMode = 'stacked';
      ctx.font = `700 ${titleSize}px ${font}`;
      titleLines = wrapTextLines(ctx, monthTitle, usableHeaderW, 2);
      const secondaryText = compact
        ? subJoined
        : [extraTitle, subJoined].filter(Boolean).join(' · ');
      if (secondaryText) {
        ctx.font = `500 ${subSize}px ${font}`;
        const maxSubLines = compact ? (titleLines.length === 1 ? 2 : 1) : 2;
        subLines = wrapTextLines(ctx, secondaryText, usableHeaderW, maxSubLines);
      }
      blockGap = subLines.length > 0 ? Math.max(compact ? 1.0 : 2.0, subSize * (compact ? 0.3 : 0.42)) : 0;
      const padY = compact
        ? Math.max(1.1 * pxPerMm, titleSize * 0.22)
        : Math.max(2.2 * pxPerMm, titleSize * 0.26);
      const contentH = titleLines.length * titleLineH + blockGap + subLines.length * subLineH;
      const maxHeaderH = h * (compact ? 0.26 : 0.28);
      headerH = Math.min(maxHeaderH, Math.max(baseHeaderH, contentH + padY * 2));
    }

    // Month header band (uses final dynamic headerH)
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, (compact ? 1.2 : 2) * pxPerMm);
    ctx.clip();
    ctx.fillStyle = compact ? cardSubSurfaceBg : theme.headerBg;
    ctx.fillRect(x, y, w, headerH);
    if (compact) {
      ctx.fillStyle = accent;
      ctx.fillRect(x, y, w, Math.max(0.9, 0.7 * pxPerMm));
    }
    ctx.restore();

    if (includeLogoInMonthHeader) {
      drawHeaderLogos(
        ctx,
        media.logo,
        media.secondaryLogo,
        options?.imageCache,
        x,
        y,
        w,
        headerH,
        padX,
        baseHeaderH
      );
    }

    // Draw Month Header Text (centered vertically inside dynamic headerH)
    ctx.textBaseline = 'middle';
    const compactTopOffset = compact ? Math.max(0.45, 0.35 * pxPerMm) : 0;

    if (layoutMode === 'inline_split') {
      const centerY = y + headerH * 0.5 + compactTopOffset;
      ctx.font = `700 ${titleSize}px ${font}`;
      ctx.fillStyle = compact ? theme.ink : theme.headerInk;
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillText(titleLines[0] ?? '', rtl ? safeRight : safeLeft, centerY);

      if (subLines.length > 0) {
        ctx.font = `500 ${subSize}px ${font}`;
        ctx.fillStyle = compact ? theme.muted : 'rgba(255,255,255,0.84)';
        ctx.textAlign = rtl ? 'left' : 'right';
        ctx.fillText(subLines[0], rtl ? safeLeft : safeRight, centerY);
      }
    } else {
      const totalBlockH =
        titleLines.length * titleLineH + blockGap + subLines.length * subLineH;
      const minTopY = y + compactTopOffset + (compact ? 0.6 : 1.2) * pxPerMm;
      const startY = Math.max(
        minTopY,
        y + compactTopOffset + (headerH - compactTopOffset - totalBlockH) / 2
      );
      const anchorX =
        layoutMode === 'centered_stacked'
          ? safeLeft + usableHeaderW / 2
          : rtl
            ? safeRight
            : safeLeft;

      ctx.textAlign =
        layoutMode === 'centered_stacked' ? 'center' : rtl ? 'right' : 'left';
      ctx.font = `700 ${titleSize}px ${font}`;
      ctx.fillStyle = compact ? theme.ink : theme.headerInk;
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, anchorX, startY + idx * titleLineH + titleLineH / 2);
      });

      if (subLines.length > 0) {
        const subStartY = startY + titleLines.length * titleLineH + blockGap;
        ctx.font = `500 ${subSize}px ${font}`;
        ctx.fillStyle = compact ? theme.muted : 'rgba(255,255,255,0.84)';
        subLines.forEach((line, idx) => {
          ctx.fillText(line, anchorX, subStartY + idx * subLineH + subLineH / 2);
        });
      }
    }

    // Reserve footer space for month legend in detailed modes
    const showLocalLegend = config.showLegend && !compact && monthData.monthNotes.length > 0;
    const legendHMm = showLocalLegend ? Math.min(24, Math.max(10, boxHMm * 0.14)) : 0;
    const legendH = legendHMm * pxPerMm;

    // Weekday row
    const dowH = compact
      ? Math.max(3.4 * pxPerMm, h * 0.095)
      : Math.max(6.4 * pxPerMm, Math.min(10 * pxPerMm, h * 0.062));
    const gridX = x + padX * 0.5;
    const gridY = y + headerH + dowH;
    const gridW = w - padX;
    const gridH = h - headerH - dowH - legendH - (compact ? 1.0 : 2.2) * pxPerMm;

    const showWkCol = config.showWeekNumbers && !compact;
    const wkColW = showWkCol ? gridW * 0.058 : 0;
    const colW = (gridW - wkColW) / 7;
    const rowCount = monthData.weeks.length;
    const rowH = gridH / rowCount;

    // Draw weekday headers
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const dowFontSize = compact
      ? Math.max(3.6, Math.min(dowH * 0.52, colW * 0.34))
      : Math.max(6, Math.min(dowH * 0.46, colW * 0.24));
    ctx.font = `700 ${dowFontSize}px ${font}`;

    if (showWkCol) {
      const baseLang = (config.locale || 'id').split('-')[0].toLowerCase();
      const wkHeader = baseLang === 'id' || baseLang === 'jv' || baseLang === 'ms' ? 'M' : 'W';
      ctx.fillStyle = theme.muted;
      ctx.fillText(wkHeader, gridX + wkColW / 2, y + headerH + dowH / 2);
    }

    orderedWeekdays.forEach((wd, i) => {
      const cx = gridX + wkColW + i * colW + colW / 2;
      ctx.fillStyle = isWeekendDay(wd.dayOfWeek, config.weekendPattern)
        ? theme.holidayInk
        : theme.muted;
      ctx.fillText(wd.label, cx, y + headerH + dowH / 2);
    });

    // Horizontal hairline under weekday header
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = Math.max(0.5, 0.14 * pxPerMm);
    ctx.beginPath();
    ctx.moveTo(gridX, gridY);
    ctx.lineTo(gridX + gridW, gridY);
    ctx.stroke();

    // Draw date cells
    for (let r = 0; r < rowCount; r++) {
      const week = rtl ? [...monthData.weeks[r]].reverse() : monthData.weeks[r];
      const ry = gridY + r * rowH;

      if (showWkCol) {
        const refCell = monthData.weeks[r][3] ?? monthData.weeks[r][0];
        ctx.fillStyle = cardSubSurfaceBg;
        ctx.fillRect(gridX, ry, wkColW, rowH);
        ctx.font = `600 ${Math.max(5.2, dowFontSize * 0.84)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = theme.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          String(getIsoWeekNumber(refCell.year, refCell.month, refCell.day)),
          gridX + wkColW / 2,
          ry + rowH / 2
        );
      }

      for (let c = 0; c < 7; c++) {
        const cell = week[c];
        const cx = gridX + wkColW + c * colW;

        if (!compact || cell.inCurrentMonth) {
          hitboxes.push({
            dateIso: cell.dateIso,
            xMm: cx / pxPerMm,
            yMm: ry / pxPerMm,
            wMm: colW / pxPerMm,
            hMm: rowH / pxPerMm,
          });
        }

        // Subtle grid cell border in full-size mode
        if (!compact) {
          ctx.strokeStyle = theme.border;
          ctx.lineWidth = Math.max(0.4, 0.12 * pxPerMm);
          ctx.strokeRect(cx, ry, colW, rowH);
        }

        // Selected highlight (live preview only)
        if (options?.selectedDateIso === cell.dateIso) {
          ctx.fillStyle = 'rgba(79, 70, 229, 0.12)';
          ctx.fillRect(cx + 0.5, ry + 0.5, colW - 1, rowH - 1);
          ctx.strokeStyle = '#4F46E5';
          ctx.lineWidth = Math.max(1.2, 0.3 * pxPerMm);
          ctx.strokeRect(cx + 0.5, ry + 0.5, colW - 1, rowH - 1);
        } else if (cell.inCurrentMonth && cell.notes.length > 0 && compact) {
          ctx.fillStyle = `${cell.notes[0].color}18`;
          ctx.fillRect(cx + 0.4, ry + 0.4, colW - 0.8, rowH - 0.8);
        }

        if (!cell.inCurrentMonth && compact) {
          continue;
        }

        const isRed = cell.isHoliday || cell.isWeekend;
        ctx.globalAlpha = cell.inCurrentMonth ? 1 : 0.32;

        // Gregorian Day Number
        const daySize = compact
          ? Math.max(4.4, Math.min(rowH * 0.44, colW * 0.36))
          : Math.max(7.5, Math.min(rowH * 0.34, colW * 0.25));
        ctx.font = `700 ${daySize}px ${font}`;
        ctx.fillStyle = isRed ? theme.holidayInk : theme.ink;
        if (compact) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const yCenter =
            config.showHijri || config.showJavanese ? ry + rowH * 0.36 : ry + rowH * 0.48;
          ctx.fillText(String(cell.day), cx + colW / 2, yCenter);

          if (cell.notes.length > 0) {
            ctx.fillStyle = cell.notes[0].color;
            ctx.fillRect(
              cx + colW * 0.22,
              ry + rowH - Math.max(1.2, 0.42 * pxPerMm),
              colW * 0.56,
              Math.max(1, 0.38 * pxPerMm)
            );
          }

          if (config.showHijri || config.showJavanese) {
            const subSize = Math.max(2.8, daySize * 0.46);
            ctx.font = `500 ${subSize}px ${font}`;
            ctx.fillStyle = theme.muted;
            const parts: string[] = [];
            if (config.showHijri) parts.push(String(cell.hijri.day));
            if (config.showJavanese) parts.push(cell.javanese.pasaranShort);
            ctx.fillText(parts.join(' '), cx + colW / 2, ry + rowH * 0.72);
          }
        } else {
          const padCell = Math.max(1.3, 1.3 * pxPerMm);
          ctx.textAlign = rtl ? 'right' : 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(
            String(cell.day),
            rtl ? cx + colW - padCell : cx + padCell,
            ry + padCell
          );

          if (config.showHijri) {
            const hSize = Math.max(4.6, daySize * 0.46);
            ctx.font = `600 ${hSize}px ${font}`;
            ctx.fillStyle = theme.muted;
            ctx.textAlign = rtl ? 'left' : 'right';
            const hStr =
              cell.hijri.day === 1
                ? `${cell.hijri.day} ${config.hijriUseArabicNames ? cell.hijri.monthNameAr : cell.hijri.monthName.slice(0, 3)}`
                : String(cell.hijri.day);
            ctx.fillText(
              hStr,
              rtl ? cx + padCell : cx + colW - padCell,
              ry + padCell * 1.15
            );
          }

          if (config.showJavanese) {
            const jSize = Math.max(4.2, daySize * 0.42);
            ctx.font = `500 ${jSize}px ${font}`;
            ctx.fillStyle = theme.muted;
            ctx.textAlign = rtl ? 'right' : 'left';
            const javStr = config.showWuku
              ? `${cell.javanese.pasaran} · ${cell.javanese.wuku}`
              : cell.javanese.pasaran;
            ctx.fillText(
              fitText(ctx, javStr, colW - padCell * 2),
              rtl ? cx + colW - padCell : cx + padCell,
              ry + padCell + daySize * 1.08
            );
          }

          if (cell.notes.length > 0 && cell.inCurrentMonth) {
            const noteTopStart =
              ry + padCell + daySize * (config.showJavanese ? 1.85 : 1.2);
            const cellBottomY = ry + rowH - padCell * 0.55;
            const noteFontSize = Math.max(3.9, Math.min(daySize * 0.36, 2.35 * pxPerMm));
            const textLineH = noteFontSize * 1.2;
            const padNoteY = Math.max(0.8, noteFontSize * 0.22);
            const noteGap = Math.max(1.0, 0.45 * pxPerMm);
            const boxX = cx + padCell * 0.55;
            const boxW = colW - padCell * 1.1;
            const barW = Math.max(1.5, 0.55 * pxPerMm);
            const textX = boxX + barW + Math.max(1.5, padCell * 0.45);
            const textMaxW = Math.max(8, boxX + boxW - textX - padCell * 0.35);

            ctx.font = `600 ${noteFontSize}px ${font}`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            let cursorY = noteTopStart;
            for (const note of cell.notes) {
              const remainingH = cellBottomY - cursorY;
              const oneLineBoxH = textLineH + padNoteY * 2;
              if (remainingH < oneLineBoxH * 0.85) break;

              const maxLinesForNote =
                remainingH >= textLineH * 2 + padNoteY * 2 ? 2 : 1;
              const wrapped = wrapTextLines(ctx, note.label, textMaxW, maxLinesForNote);
              if (wrapped.length === 0) continue;

              const boxH = Math.min(
                remainingH,
                wrapped.length * textLineH + padNoteY * 2
              );
              ctx.fillStyle = `${note.color}1F`;
              drawRoundedRect(ctx, boxX, cursorY, boxW, boxH, 1.2);
              ctx.fill();
              ctx.fillStyle = note.color;
              ctx.fillRect(boxX, cursorY, barW, boxH);

              const blockStartY =
                cursorY + (boxH - wrapped.length * textLineH) / 2 + textLineH / 2;
              wrapped.forEach((line, lIdx) => {
                ctx.fillText(line, textX, blockStartY + lIdx * textLineH);
              });

              cursorY += boxH + noteGap;
            }
          }
        }

        ctx.globalAlpha = 1;
      }
    }

    // Local legend under month (detailed modes)
    if (showLocalLegend) {
      const ly = y + h - legendH;
      ctx.fillStyle = cardSubSurfaceBg;
      ctx.fillRect(x + 1, ly, w - 2, legendH - 1);
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = Math.max(0.5, 0.14 * pxPerMm);
      ctx.beginPath();
      ctx.moveTo(x, ly);
      ctx.lineTo(x + w, ly);
      ctx.stroke();

      const items = monthData.monthNotes.slice(0, 8);
      const lCols = items.length > 4 ? 2 : 1;
      const lRows = Math.ceil(items.length / lCols);
      const lPad = 2.4 * pxPerMm;
      const itemW = (w - lPad * 2) / lCols;
      const itemH = (legendH - lPad * 1.4) / Math.max(1, lRows);
      const lFont = Math.max(4.4, Math.min(itemH * 0.46, 2.3 * pxPerMm));
      const lLineH = lFont * 1.18;
      const maxLegendLines = itemH >= lFont * 2.25 ? 2 : 1;
      ctx.font = `500 ${lFont}px ${font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      items.forEach((note, idx) => {
        const col = Math.floor(idx / lRows);
        const row = idx % lRows;
        const ix = x + lPad + col * itemW;
        const rowCenterY = ly + lPad * 0.7 + row * itemH + itemH / 2;
        const txt = `${formatShortDateId(note.dateIso)}  ${note.label}${note.note ? ` — ${note.note}` : ''}`;
        const lines = wrapTextLines(ctx, txt, Math.max(12, itemW - 4.2 * pxPerMm), maxLegendLines);
        const totalTextH = lines.length * lLineH;
        const barH = Math.max(lFont * 0.75, totalTextH - lFont * 0.22);

        ctx.fillStyle = note.color;
        ctx.fillRect(ix, rowCenterY - barH / 2, Math.max(2, 1.1 * pxPerMm), barH);
        ctx.fillStyle = theme.ink;
        const startY = rowCenterY - totalTextH / 2 + lLineH / 2;
        lines.forEach((line, li) => {
          ctx.fillText(line, ix + 2.2 * pxPerMm, startY + li * lLineH);
        });
      });
    }
  };

  // Helper: Poster / Sheet Header Banner with auto-wrap & dynamic height
  interface ComputedBannerLayout {
    bannerHMm: number;
    baseBh: number;
    bPad: number;
    hasRight: boolean;
    titleFontSize: number;
    subFontSize: number;
    yearFontSize: number;
    titleLineH: number;
    subLineH: number;
    blockGap: number;
    titleLines: string[];
    subLines: string[];
    yearBadgeText: string;
  }

  const computePosterBannerLayout = (
    bwMm: number,
    baseBannerHMm: number,
    maxBannerHMm: number
  ): ComputedBannerLayout => {
    const bw = bwMm * pxPerMm;
    const baseBh = baseBannerHMm * pxPerMm;
    const bPad = 4.6 * pxPerMm;
    const { leftReservePx, rightReservePx, hasRight } = measureHeaderLogoReserves(
      media.logo,
      media.secondaryLogo,
      options?.imageCache,
      bw,
      baseBh,
      bPad
    );
    const usableW = Math.max(40, bw - bPad * 2 - leftReservePx - rightReservePx);

    const defaultTitle =
      span === 'academic'
        ? `Kalender Akademik ${config.year}/${config.year + 1}`
        : `Kalender ${config.year}`;
    const resolvedTitle = config.title.trim() || defaultTitle;
    const yearBadgeText =
      span === 'academic'
        ? `${config.year}/${String(config.year + 1).slice(-2)}`
        : String(config.year);

    const metaParts: string[] = [];
    if (config.subtitle.trim()) metaParts.push(config.subtitle.trim());
    if (config.showHijri) metaParts.push('Kalender Hijriyah');
    if (config.showJavanese) metaParts.push('Pasaran Jawa');
    if (page.totalPages > 1) {
      metaParts.push(`Hal. ${page.pageIndex + 1}/${page.totalPages}`);
    }

    const titleFontSize = Math.max(10, baseBannerHMm * 0.35 * pxPerMm);
    const subFontSize = Math.max(5.8, baseBannerHMm * 0.175 * pxPerMm);
    const yearFontSize = Math.max(12, baseBannerHMm * 0.44 * pxPerMm);

    let textMaxW: number;
    let resolvedMetaText: string;

    if (hasRight) {
      textMaxW = usableW * 0.96;
      const metaWithYear = resolvedTitle.includes(String(config.year))
        ? metaParts
        : [yearBadgeText, ...metaParts];
      resolvedMetaText = metaWithYear.join(' · ') || `${config.locale}`;
    } else {
      ctx.font = `700 ${yearFontSize}px "JetBrains Mono", monospace`;
      const yearBadgeW = ctx.measureText(yearBadgeText).width;
      textMaxW = Math.max(40, usableW - yearBadgeW - 5.2 * pxPerMm);
      resolvedMetaText = metaParts.join(' · ') || `${config.locale}`;
    }

    ctx.font = `700 ${titleFontSize}px ${font}`;
    const titleLines = wrapTextLines(ctx, resolvedTitle, textMaxW, 2);

    ctx.font = `500 ${subFontSize}px ${font}`;
    const subLines = wrapTextLines(ctx, resolvedMetaText, textMaxW, 2);

    const titleLineH = titleFontSize * 1.18;
    const subLineH = subFontSize * 1.24;
    const blockGap = subLines.length > 0 ? Math.max(2, subFontSize * 0.48) : 0;
    const accentRuleH = 1.3 * pxPerMm;
    const padY = Math.max(2.6 * pxPerMm, titleFontSize * 0.24);
    const requiredPx =
      titleLines.length * titleLineH +
      blockGap +
      subLines.length * subLineH +
      padY * 2 +
      accentRuleH;

    const bannerHMm = Math.min(
      maxBannerHMm,
      Math.max(baseBannerHMm, requiredPx / pxPerMm)
    );

    return {
      bannerHMm,
      baseBh,
      bPad,
      hasRight,
      titleFontSize,
      subFontSize,
      yearFontSize,
      titleLineH,
      subLineH,
      blockGap,
      titleLines,
      subLines,
      yearBadgeText,
    };
  };

  const drawPosterBanner = (
    bxMm: number,
    byMm: number,
    bwMm: number,
    layout: ComputedBannerLayout
  ) => {
    const bx = bxMm * pxPerMm;
    const by = byMm * pxPerMm;
    const bw = bwMm * pxPerMm;
    const bh = layout.bannerHMm * pxPerMm;
    const accentRuleH = 1.3 * pxPerMm;

    ctx.save();
    drawRoundedRect(ctx, bx, by, bw, bh, 2.2 * pxPerMm);
    ctx.fillStyle = theme.headerBg;
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(bx, by + bh - accentRuleH, bw, accentRuleH);
    ctx.restore();

    const { leftReservePx, rightReservePx, hasRight } = drawHeaderLogos(
      ctx,
      media.logo,
      media.secondaryLogo,
      options?.imageCache,
      bx,
      by,
      bw,
      bh - accentRuleH,
      layout.bPad,
      layout.baseBh
    );

    const safeLeft = bx + layout.bPad + leftReservePx;
    const safeRight = bx + bw - layout.bPad - rightReservePx;
    const usableW = Math.max(40, safeRight - safeLeft);

    const contentAreaH = bh - accentRuleH;
    const totalBlockH =
      layout.titleLines.length * layout.titleLineH +
      layout.blockGap +
      layout.subLines.length * layout.subLineH;
    const startY = Math.max(
      by + 1.4 * pxPerMm,
      by + (contentAreaH - totalBlockH) / 2
    );

    ctx.textBaseline = 'middle';

    if (hasRight) {
      const centerX = safeLeft + usableW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = theme.headerInk;
      ctx.font = `700 ${layout.titleFontSize}px ${font}`;
      layout.titleLines.forEach((line, idx) => {
        ctx.fillText(line, centerX, startY + idx * layout.titleLineH + layout.titleLineH / 2);
      });

      if (layout.subLines.length > 0) {
        const subStartY = startY + layout.titleLines.length * layout.titleLineH + layout.blockGap;
        ctx.font = `500 ${layout.subFontSize}px ${font}`;
        ctx.fillStyle = 'rgba(255,255,255,0.84)';
        layout.subLines.forEach((line, idx) => {
          ctx.fillText(line, centerX, subStartY + idx * layout.subLineH + layout.subLineH / 2);
        });
      }
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = theme.headerInk;
      ctx.font = `700 ${layout.titleFontSize}px ${font}`;
      layout.titleLines.forEach((line, idx) => {
        ctx.fillText(line, safeLeft, startY + idx * layout.titleLineH + layout.titleLineH / 2);
      });

      if (layout.subLines.length > 0) {
        const subStartY = startY + layout.titleLines.length * layout.titleLineH + layout.blockGap;
        ctx.font = `500 ${layout.subFontSize}px ${font}`;
        ctx.fillStyle = 'rgba(255,255,255,0.82)';
        layout.subLines.forEach((line, idx) => {
          ctx.fillText(line, safeLeft, subStartY + idx * layout.subLineH + layout.subLineH / 2);
        });
      }

      // Big Year display on right
      ctx.textAlign = 'right';
      ctx.fillStyle = theme.headerInk;
      ctx.font = `700 ${layout.yearFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(layout.yearBadgeText, safeRight, by + contentAreaH / 2);
    }
  };

  const hasAnyLogo = Boolean(media.logo?.srcDataUrl || media.secondaryLogo?.srcDataUrl);
  const hasBanner =
    perPage === 12 ||
    perPage === 6 ||
    ((perPage === 2 || perPage === 3 || perPage === 4) && hasAnyLogo);

  if (perPage === 1) {
    if (page.months[0]) {
      drawSingleMonth(
        page.months[0],
        calendarBox.xMm,
        calendarBox.yMm,
        calendarBox.wMm,
        calendarBox.hMm,
        false,
        true
      );
    }
  } else if (perPage === 6 || perPage === 12) {
    const innerX = calendarBox.xMm;
    const innerY = calendarBox.yMm;
    const innerW = calendarBox.wMm;
    const innerH = calendarBox.hMm;

    const baseBannerHMm = Math.max(13, Math.min(22, innerH * 0.095));
    const bannerLayout = computePosterBannerLayout(
      innerW,
      baseBannerHMm,
      Math.max(baseBannerHMm, Math.min(34, innerH * 0.18))
    );
    const bannerHMm = bannerLayout.bannerHMm;
    drawPosterBanner(innerX, innerY, innerW, bannerLayout);

    // Collect page notes for bottom legend
    const pageNotes: DateNoteRecord[] = [];
    if (config.showLegend) {
      for (const m of page.months) {
        for (const n of m.monthNotes) {
          pageNotes.push(n);
        }
      }
    }
    const legendHMm =
      config.showLegend && pageNotes.length > 0
        ? Math.min(30, Math.max(15, innerH * 0.125))
        : 0;

    const gridTopMm = innerY + bannerHMm + 3;
    const gridAvailHMm = Math.max(
      24,
      innerH - bannerHMm - 3 - (legendHMm > 0 ? legendHMm + 3 : 0)
    );
    const { cols, rows } = getGridDimensionsForCount(perPage, innerW, gridAvailHMm);
    const gapMm = 2.8;
    const cardW = (innerW - gapMm * (cols - 1)) / cols;
    const cardH = (gridAvailHMm - gapMm * (rows - 1)) / rows;

    page.months.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      drawSingleMonth(
        m,
        innerX + c * (cardW + gapMm),
        gridTopMm + r * (cardH + gapMm),
        cardW,
        cardH,
        true,
        false
      );
    });

    if (legendHMm > 0) {
      const lyMm = innerY + innerH - legendHMm;
      const lx = innerX * pxPerMm;
      const ly = lyMm * pxPerMm;
      const lw = innerW * pxPerMm;
      const lh = legendHMm * pxPerMm;

      drawRoundedRect(ctx, lx, ly, lw, lh, 1.8 * pxPerMm);
      ctx.fillStyle = cardSubSurfaceBg;
      ctx.fill();
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = Math.max(0.5, 0.16 * pxPerMm);
      ctx.stroke();

      const headerLabel =
        span === 'academic'
          ? 'Agenda Akademik & Hari Libur Penting'
          : 'Daftar Hari Libur & Catatan Penting';
      ctx.fillStyle = theme.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `700 ${Math.max(5.2, 2.3 * pxPerMm)}px ${font}`;
      ctx.fillText(headerLabel, lx + 3.2 * pxPerMm, ly + 2.0 * pxPerMm);

      const maxItems = Math.min(pageNotes.length, perPage === 12 ? 24 : 16);
      const shown = pageNotes.slice(0, maxItems);
      const lCols = innerW >= innerH ? (perPage === 12 ? 4 : 3) : perPage === 12 ? 3 : 2;
      const lRows = Math.ceil(shown.length / lCols);
      const itemW = (lw - 6.4 * pxPerMm) / lCols;
      const startY = ly + 5.8 * pxPerMm;
      const itemH = (lh - 7.0 * pxPerMm) / Math.max(1, lRows);
      const lFont = Math.max(3.6, Math.min(itemH * 0.46, 1.85 * pxPerMm));
      const lLineH = lFont * 1.16;
      const maxLegendLines = itemH >= lFont * 2.2 ? 2 : 1;
      ctx.font = `500 ${lFont}px ${font}`;
      ctx.textBaseline = 'middle';

      shown.forEach((n, idx) => {
        const c = Math.floor(idx / lRows);
        const r = idx % lRows;
        const ix = lx + 3.2 * pxPerMm + c * itemW;
        const rowCenterY = startY + r * itemH + itemH / 2;
        const lines = wrapTextLines(
          ctx,
          `${formatShortDateId(n.dateIso)} ${n.label}`,
          Math.max(12, itemW - 3.6 * pxPerMm),
          maxLegendLines
        );
        const totalTextH = lines.length * lLineH;
        const barH = Math.max(lFont * 0.72, totalTextH - lFont * 0.22);

        ctx.fillStyle = n.color;
        ctx.fillRect(ix, rowCenterY - barH / 2, Math.max(1.8, 0.9 * pxPerMm), barH);
        ctx.fillStyle = theme.ink;
        const lineStartY = rowCenterY - totalTextH / 2 + lLineH / 2;
        lines.forEach((line, li) => {
          ctx.fillText(line, ix + 1.9 * pxPerMm, lineStartY + li * lLineH);
        });
      });
    }
  } else {
    // 2, 3, or 4 months per page
    const innerX = calendarBox.xMm;
    const innerY = calendarBox.yMm;
    const innerW = calendarBox.wMm;
    const innerH = calendarBox.hMm;

    let bannerHMm = 0;
    if (hasBanner) {
      const baseBannerHMm = Math.max(12, Math.min(18, innerH * 0.1));
      const bannerLayout = computePosterBannerLayout(
        innerW,
        baseBannerHMm,
        Math.max(baseBannerHMm, Math.min(30, innerH * 0.18))
      );
      bannerHMm = bannerLayout.bannerHMm;
      drawPosterBanner(innerX, innerY, innerW, bannerLayout);
    }

    const gridTopMm = innerY + (bannerHMm > 0 ? bannerHMm + 3 : 0);
    const gridAvailHMm = Math.max(30, innerH - (bannerHMm > 0 ? bannerHMm + 3 : 0));
    const { cols, rows } = getGridDimensionsForCount(perPage, innerW, gridAvailHMm);
    const gapMm = 4.2;
    const cardW = (innerW - gapMm * (cols - 1)) / cols;
    const cardH = (gridAvailHMm - gapMm * (rows - 1)) / rows;
    // Use compact cell style automatically if a 4-month card becomes tight (e.g. with large image slot)
    const useCompact = perPage === 4 && (cardW < 85 || cardH < 75);

    page.months.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      drawSingleMonth(
        m,
        innerX + c * (cardW + gapMm),
        gridTopMm + r * (cardH + gapMm),
        cardW,
        cardH,
        useCompact,
        false
      );
    });
  }

  if (options?.drawCutGuides) {
    drawCanvasCuttingGuides(ctx, page.cutBoxes, pxPerMm, config.cuttingGuides);
  }

  return hitboxes;
}
