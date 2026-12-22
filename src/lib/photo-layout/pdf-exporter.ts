import { PDFDocument, rgb } from 'pdf-lib';
import { renderCroppedPhotoBlob } from './crop-renderer';
import { getTotalPlacementRotationDeg, resolveItemVariant } from './presets';
import type {
  CutGuideSegment,
  PhotoItem,
  PhotoLayoutConfig,
  PhotoLayoutResult,
} from './types';

const MM_TO_PT = 72 / 25.4;

function hexToPdfRgb(hex: string) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return rgb(1, 1, 1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 1,
    Number.isFinite(g) ? g : 1,
    Number.isFinite(b) ? b : 1
  );
}

function drawSharedCropMarksPdf(
  page: ReturnType<PDFDocument['addPage']>,
  pageHeightMm: number,
  segments: CutGuideSegment[]
) {
  const color = rgb(0.18, 0.22, 0.29);
  for (const s of segments) {
    page.drawLine({
      start: { x: s.x1Mm * MM_TO_PT, y: (pageHeightMm - s.y1Mm) * MM_TO_PT },
      end: { x: s.x2Mm * MM_TO_PT, y: (pageHeightMm - s.y2Mm) * MM_TO_PT },
      color,
      thickness: 0.45,
    });
  }
}

export async function exportPhotoLayoutToPdf300Dpi(
  items: PhotoItem[],
  config: PhotoLayoutConfig,
  layout: PhotoLayoutResult,
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Tata Letak Foto Siap Cetak');
  pdfDoc.setCreator('myCertiCraft Studio');

  // Cache rendered/embedded JPEGs keyed by `${itemId}|${variantId}|${rotated}` so copies share the exact embedded image
  const embedCache = new Map<string, Awaited<ReturnType<PDFDocument['embedJpg']>>>();

  const totalSheets = layout.sheets.length;
  for (let si = 0; si < totalSheets; si++) {
    onProgress?.(si + 1, totalSheets);
    await new Promise((r) => setTimeout(r, 0));

    const sheet = layout.sheets[si];
    const pdfPage = pdfDoc.addPage([
      layout.paperWidthMm * MM_TO_PT,
      layout.paperHeightMm * MM_TO_PT,
    ]);

    // Optional sheet background color
    if (config.sheetBgColor && config.sheetBgColor.toLowerCase() !== '#ffffff') {
      pdfPage.drawRectangle({
        x: 0,
        y: 0,
        width: layout.paperWidthMm * MM_TO_PT,
        height: layout.paperHeightMm * MM_TO_PT,
        color: hexToPdfRgb(config.sheetBgColor),
      });
    }

    for (const p of sheet.placements) {
      const item = itemById.get(p.itemId);
      if (!item) continue;
      const variant = resolveItemVariant(item, p.variantId);
      if (!variant.srcDataUrl) continue;

      const totalRotationDeg = getTotalPlacementRotationDeg(item, p.rotated);
      const cacheKey = `${p.itemId}|${variant.id}|${totalRotationDeg}`;
      let embedded = embedCache.get(cacheKey);
      if (!embedded) {
        const rendered = await renderCroppedPhotoBlob(
          {
            srcDataUrl: variant.srcDataUrl,
            crop: variant.crop,
            frame: item.frame,
          },
          p.wMm,
          p.hMm,
          300,
          totalRotationDeg
        );
        const base64 = rendered.dataUrl.split(',')[1];
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        embedded = await pdfDoc.embedJpg(bytes);
        embedCache.set(cacheKey, embedded);
      }

      const xPt = p.xMm * MM_TO_PT;
      const wPt = p.wMm * MM_TO_PT;
      const hPt = p.hMm * MM_TO_PT;
      const yPt = (layout.paperHeightMm - p.yMm - p.hMm) * MM_TO_PT;

      pdfPage.drawImage(embedded, {
        x: xPt,
        y: yPt,
        width: wPt,
        height: hPt,
      });

      if (config.drawPhotoBorder) {
        pdfPage.drawRectangle({
          x: xPt,
          y: yPt,
          width: wPt,
          height: hPt,
          borderColor: hexToPdfRgb(config.borderColor || '#CBD5E1'),
          borderWidth: 0.45,
        });
      }

      if (config.cuttingGuides === 'dashed' || config.cuttingGuides === 'both') {
        pdfPage.drawRectangle({
          x: xPt,
          y: yPt,
          width: wPt,
          height: hPt,
          borderColor: rgb(0.45, 0.5, 0.58),
          borderWidth: 0.4,
          borderDashArray: [3, 2.5],
        });
      }
    }

    // Draw clean outer shared-channel crop marks once per sheet
    if (config.cuttingGuides === 'crop_marks' || config.cuttingGuides === 'both') {
      drawSharedCropMarksPdf(pdfPage, layout.paperHeightMm, sheet.cutGuides);
    }
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
}
