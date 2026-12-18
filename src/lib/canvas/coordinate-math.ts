import type { PaperConfig, PaperOrientation, PaperPreset, CanvasElement } from '@/src/types/template';

export const LOGICAL_LONG_EDGE = 1200;

export const PAPER_PRESETS: Record<
  Exclude<PaperPreset, 'custom'>,
  { label: string; shortMm: number; longMm: number }
> = {
  a4: { label: 'A4 (210 × 297 mm)', shortMm: 210, longMm: 297 },
  f4: { label: 'F4 / Folio (215 × 330 mm)', shortMm: 215, longMm: 330 },
};

export function computeLogicalDimensions(widthMm: number, heightMm: number): {
  logicalWidth: number;
  logicalHeight: number;
} {
  const safeW = Math.max(20, widthMm);
  const safeH = Math.max(20, heightMm);
  if (safeW >= safeH) {
    return {
      logicalWidth: LOGICAL_LONG_EDGE,
      logicalHeight: Math.round((safeH / safeW) * LOGICAL_LONG_EDGE),
    };
  }
  return {
    logicalWidth: Math.round((safeW / safeH) * LOGICAL_LONG_EDGE),
    logicalHeight: LOGICAL_LONG_EDGE,
  };
}

export function createPaperConfig(
  preset: PaperPreset,
  orientation: PaperOrientation,
  customWidthMm?: number,
  customHeightMm?: number
): PaperConfig {
  let widthMm: number;
  let heightMm: number;

  if (preset === 'custom') {
    widthMm = Math.max(20, customWidthMm ?? 297);
    heightMm = Math.max(20, customHeightMm ?? 210);
  } else {
    const def = PAPER_PRESETS[preset];
    widthMm = orientation === 'landscape' ? def.longMm : def.shortMm;
    heightMm = orientation === 'landscape' ? def.shortMm : def.longMm;
  }

  const { logicalWidth, logicalHeight } = computeLogicalDimensions(widthMm, heightMm);
  return {
    preset,
    orientation: widthMm >= heightMm ? 'landscape' : 'portrait',
    widthMm: Number(widthMm.toFixed(1)),
    heightMm: Number(heightMm.toFixed(1)),
    logicalWidth,
    logicalHeight,
  };
}

/**
 * Menghitung multiplier offscreen Fabric.js untuk presisi cetak 150 DPI / 300 DPI.
 * multiplier = ((widthMm / 25.4) * targetDPI) / logicalWidth
 */
export function computeExportMultiplier(paper: PaperConfig, targetDpi: 150 | 300): number {
  const targetPxWidth = (paper.widthMm / 25.4) * targetDpi;
  return targetPxWidth / paper.logicalWidth;
}

/**
 * Konversi milimeter ke PDF points (1 inch = 72 pt = 25.4 mm).
 */
export function mmToPdfPoints(mm: number): number {
  return (mm * 72) / 25.4;
}

/**
 * Konversi PDF points ke milimeter.
 */
export function pdfPointsToMm(pt: number): number {
  return (pt * 25.4) / 72;
}

/**
 * Konversi point (pt) ke logical px pada kanvas saat ini (untuk batas bawah Auto-Shrink 6 pt).
 */
export function ptToLogicalPx(pt: number, paper: PaperConfig): number {
  const mm = (pt * 25.4) / 72;
  return (mm / paper.widthMm) * paper.logicalWidth;
}

/**
 * Skalakan seluruh elemen secara proporsional ketika ukuran kanvas/background berubah.
 */
export function rescaleElementsProportionally(
  elements: CanvasElement[],
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number
): CanvasElement[] {
  if (oldWidth <= 0 || oldHeight <= 0 || (oldWidth === newWidth && oldHeight === newHeight)) {
    return elements;
  }
  const scaleX = newWidth / oldWidth;
  const scaleY = newHeight / oldHeight;
  const uniformScale = Math.min(scaleX, scaleY);

  return elements.map((el) => {
    const nextBase = {
      ...el,
      x: Math.round(el.x * scaleX),
      y: Math.round(el.y * scaleY),
      width: Math.max(20, Math.round(el.width * scaleX)),
      height: Math.max(12, Math.round(el.height * scaleY)),
    };

    if (nextBase.type === 'text') {
      return {
        ...nextBase,
        runs: nextBase.runs.map((r) => ({
          ...r,
          fontSize: r.fontSize ? Math.max(8, Math.round(r.fontSize * uniformScale)) : undefined,
        })),
      };
    }

    if (nextBase.type === 'table') {
      return {
        ...nextBase,
        fontSize: Math.max(8, Math.round(nextBase.fontSize * uniformScale)),
      };
    }

    return nextBase;
  });
}
