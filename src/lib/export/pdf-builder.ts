import { PDFDocument } from 'pdf-lib';
import type { PaperConfig } from '@/src/types/template';
import { mmToPdfPoints } from '@/src/lib/canvas/coordinate-math';
import type { RenderedSheetPage } from './render-pipeline';

/**
 * Merakit dokumen PDF duplex dengan dimensi fisik persis mm via pdf-lib.
 * Urutan halaman sudah duplex: Hal 1 A → Hal 2 A → Hal 1 B → Hal 2 B.
 */
export async function buildDuplexPdfBlob(
  paper: PaperConfig,
  renderedPages: RenderedSheetPage[]
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = mmToPdfPoints(paper.widthMm);
  const pageHeightPt = mmToPdfPoints(paper.heightMm);

  for (const sheet of renderedPages) {
    const pngImage = await pdfDoc.embedPng(sheet.pngBytes);
    const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
    page.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: pageWidthPt,
      height: pageHeightPt,
    });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
