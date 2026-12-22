import { PDFDocument, rgb } from 'pdf-lib';
import { getCalendarPaperDimensionsMm } from './presets';
import {
  computeCalendarPages,
  preloadCalendarMediaImages,
  renderCalendarPageToCanvas,
  type CalendarPageCutBox,
} from './sheet-renderer';
import type { CalendarConfig, CuttingGuideStyle, DateNoteRecord } from './types';

const MM_TO_PT = 72 / 25.4;

function drawPdfVectorCuttingGuides(
  page: ReturnType<PDFDocument['addPage']>,
  pageHeightMm: number,
  cutBoxes: CalendarPageCutBox[],
  style: CuttingGuideStyle
) {
  if (style === 'none') return;
  const markLenPt = 4.2 * MM_TO_PT;
  const markOffsetPt = 1.2 * MM_TO_PT;

  for (const box of cutBoxes) {
    const x = box.xMm * MM_TO_PT;
    const w = box.wMm * MM_TO_PT;
    const h = box.hMm * MM_TO_PT;
    // PDF origin is bottom-left
    const yBottom = (pageHeightMm - box.yMm - box.hMm) * MM_TO_PT;
    const yTop = (pageHeightMm - box.yMm) * MM_TO_PT;

    if (style === 'dashed' || style === 'both') {
      page.drawRectangle({
        x,
        y: yBottom,
        width: w,
        height: h,
        borderColor: rgb(0.39, 0.45, 0.55),
        borderWidth: 0.45,
        borderDashArray: [4, 3],
      });
    }

    if (style === 'crop_marks' || style === 'both') {
      const color = rgb(0.15, 0.2, 0.28);
      const thick = 0.55;
      const line = (x1: number, y1: number, x2: number, y2: number) =>
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color, thickness: thick });

      // Top-left
      line(x - markOffsetPt - markLenPt, yTop, x - markOffsetPt, yTop);
      line(x, yTop + markOffsetPt, x, yTop + markOffsetPt + markLenPt);
      // Top-right
      line(x + w + markOffsetPt, yTop, x + w + markOffsetPt + markLenPt, yTop);
      line(x + w, yTop + markOffsetPt, x + w, yTop + markOffsetPt + markLenPt);
      // Bottom-left
      line(x - markOffsetPt - markLenPt, yBottom, x - markOffsetPt, yBottom);
      line(x, yBottom - markOffsetPt, x, yBottom - markOffsetPt - markLenPt);
      // Bottom-right
      line(x + w + markOffsetPt, yBottom, x + w + markOffsetPt + markLenPt, yBottom);
      line(x + w, yBottom - markOffsetPt, x + w, yBottom - markOffsetPt - markLenPt);
    }
  }
}

export async function exportCalendarToPdf300Dpi(
  config: CalendarConfig,
  allNotesMap: Record<string, DateNoteRecord[]>,
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  const { widthMm, heightMm } = getCalendarPaperDimensionsMm(config);
  const pages = computeCalendarPages(config, allNotesMap);
  const imageCache = await preloadCalendarMediaImages(config);

  // 300 DPI = 11.811 px/mm (capped cleanly for huge A3 posters to avoid browser canvas OOM)
  const rawPxPerMm = 300 / 25.4;
  const maxDimPx = 4200;
  const maxMm = Math.max(widthMm, heightMm);
  const pxPerMm = Math.min(rawPxPerMm, maxDimPx / maxMm);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(config.title.trim() || `Kalender ${config.year}`);
  pdfDoc.setCreator('myCertiCraft Studio');

  const canvas = document.createElement('canvas');

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    // Yield briefly so progress UI paints smoothly
    await new Promise((r) => setTimeout(r, 0));

    // Render without raster cut guides — we add razor-sharp vector guides directly in pdf-lib!
    renderCalendarPageToCanvas(canvas, config, pages[i], pxPerMm, {
      drawCutGuides: false,
      selectedDateIso: null,
      imageCache,
      showEmptyImagePlaceholder: false,
    });

    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const base64 = dataUrl.split(',')[1];
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const embedded = await pdfDoc.embedJpg(bytes);

    const pdfPage = pdfDoc.addPage([widthMm * MM_TO_PT, heightMm * MM_TO_PT]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: widthMm * MM_TO_PT,
      height: heightMm * MM_TO_PT,
    });

    // Razor-sharp vector cutting guides (no watermark!)
    drawPdfVectorCuttingGuides(pdfPage, heightMm, pages[i].cutBoxes, config.cuttingGuides);
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
}
