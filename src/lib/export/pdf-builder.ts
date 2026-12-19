import { PDFDocument, rgb } from 'pdf-lib';
import type { PaperConfig, PrintProductionOptions } from '@/src/types/template';
import { mmToPdfPoints } from '@/src/lib/canvas/coordinate-math';
import type { RenderedSheetPage } from './render-pipeline';

const DEFAULT_PRINT_OPTS: PrintProductionOptions = {
  bleedMm: 0,
  cropMarks: false,
  nUp: 1,
};

function drawCornerCropMarks(
  page: ReturnType<PDFDocument['addPage']>,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number,
  offsetPt: number,
  markLenPt: number
) {
  const color = rgb(0.12, 0.14, 0.18);
  const thickness = 0.4;

  const corners = [
    // Bottom-left
    { x: trimX, y: trimY, dx: -1, dy: -1 },
    // Bottom-right
    { x: trimX + trimW, y: trimY, dx: 1, dy: -1 },
    // Top-left
    { x: trimX, y: trimY + trimH, dx: -1, dy: 1 },
    // Top-right
    { x: trimX + trimW, y: trimY + trimH, dx: 1, dy: 1 },
  ];

  for (const c of corners) {
    // Horizontal tick
    page.drawLine({
      start: { x: c.x + c.dx * offsetPt, y: c.y },
      end: { x: c.x + c.dx * (offsetPt + markLenPt), y: c.y },
      thickness,
      color,
    });
    // Vertical tick
    page.drawLine({
      start: { x: c.x, y: c.y + c.dy * offsetPt },
      end: { x: c.x, y: c.y + c.dy * (offsetPt + markLenPt) },
      thickness,
      color,
    });
  }
}

/**
 * Merakit dokumen PDF dengan dimensi fisik persis mm via pdf-lib.
 * Mendukung Alat Percetakan Instansi: Bleed 3 mm, Crop Marks (tanda potong),
 * dan N-up Imposition (1-up, 2-up, 4-up) untuk efisiensi potong kertas di percetakan.
 */
export async function buildDuplexPdfBlob(
  paper: PaperConfig,
  renderedPages: RenderedSheetPage[],
  printOptions?: PrintProductionOptions
): Promise<Blob> {
  const opts = { ...DEFAULT_PRINT_OPTS, ...(printOptions ?? {}) };
  const pdfDoc = await PDFDocument.create();

  const trimW = mmToPdfPoints(paper.widthMm);
  const trimH = mmToPdfPoints(paper.heightMm);
  const bleedPt = mmToPdfPoints(opts.bleedMm);
  const slugPt = opts.cropMarks ? mmToPdfPoints(8) : 0;
  const markOffsetPt = mmToPdfPoints(opts.bleedMm > 0 ? opts.bleedMm + 1.5 : 2);
  const markLenPt = mmToPdfPoints(5);

  // Mode standar 1-up
  if (opts.nUp === 1) {
    const mediaW = trimW + bleedPt * 2 + slugPt * 2;
    const mediaH = trimH + bleedPt * 2 + slugPt * 2;
    const imgX = slugPt;
    const imgY = slugPt;
    const imgW = trimW + bleedPt * 2;
    const imgH = trimH + bleedPt * 2;
    const trimX = slugPt + bleedPt;
    const trimY = slugPt + bleedPt;

    for (const sheet of renderedPages) {
      const pngImage = await pdfDoc.embedPng(sheet.pngBytes);
      const page = pdfDoc.addPage([mediaW, mediaH]);
      page.drawImage(pngImage, {
        x: imgX,
        y: imgY,
        width: imgW,
        height: imgH,
      });

      if (opts.cropMarks) {
        drawCornerCropMarks(page, trimX, trimY, trimW, trimH, markOffsetPt, markLenPt);
      }
    }

    const pdfBytes = await pdfDoc.save();
    return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  }

  // Mode N-up Imposition (2-up atau 4-up untuk percetakan)
  const isLandscape = trimW >= trimH;
  const cols = opts.nUp === 4 ? 2 : isLandscape ? 1 : 2;
  const rows = opts.nUp === 4 ? 2 : isLandscape ? 2 : 1;
  const perSheet = cols * rows;
  const gutterPt = mmToPdfPoints(opts.cropMarks ? 6 : opts.bleedMm > 0 ? opts.bleedMm * 2 : 2);

  const cellW = trimW + bleedPt * 2;
  const cellH = trimH + bleedPt * 2;
  const sheetW = slugPt * 2 + cols * cellW + (cols - 1) * gutterPt;
  const sheetH = slugPt * 2 + rows * cellH + (rows - 1) * gutterPt;

  for (let i = 0; i < renderedPages.length; i += perSheet) {
    const chunk = renderedPages.slice(i, i + perSheet);
    const page = pdfDoc.addPage([sheetW, sheetH]);

    for (let slot = 0; slot < chunk.length; slot++) {
      const pngImage = await pdfDoc.embedPng(chunk[slot].pngBytes);
      const col = slot % cols;
      const rowFromTop = Math.floor(slot / cols);
      const rowFromBottom = rows - 1 - rowFromTop;

      const x = slugPt + col * (cellW + gutterPt);
      const y = slugPt + rowFromBottom * (cellH + gutterPt);

      page.drawImage(pngImage, {
        x,
        y,
        width: cellW,
        height: cellH,
      });

      if (opts.cropMarks) {
        drawCornerCropMarks(
          page,
          x + bleedPt,
          y + bleedPt,
          trimW,
          trimH,
          Math.min(markOffsetPt, mmToPdfPoints(2.2)),
          mmToPdfPoints(3.5)
        );
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
