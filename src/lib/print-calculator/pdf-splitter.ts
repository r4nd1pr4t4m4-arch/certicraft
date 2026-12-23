import { PDFDocument } from 'pdf-lib';

/**
 * Mengubah array nomor halaman 1-indexed menjadi format ringkas siap copy-paste ke dialog Print
 * Contoh: [1, 2, 3, 5, 8, 9, 10] -> "1-3, 5, 8-10"
 */
export function formatCompactPageRanges(pageNumbers: number[]): string {
  if (!pageNumbers || pageNumbers.length === 0) return '';
  const sorted = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1))
  ).sort((a, b) => a - b);
  if (sorted.length === 0) return '';

  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
    } else {
      parts.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = curr;
      prev = curr;
    }
  }
  parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return parts.join(', ');
}

/**
 * Memecah PDF di sisi browser dengan mempertahankan teks/vektor asli menggunakan pdf-lib.
 * pageNumbers menggunakan penomoran 1-indexed (halaman pertama = 1).
 */
export async function splitPdfByPages(
  sourcePdfBytes: Uint8Array,
  pageNumbers: number[]
): Promise<Blob> {
  if (!sourcePdfBytes || sourcePdfBytes.byteLength === 0) {
    throw new Error('Data PDF sumber tidak tersedia untuk dipisahkan.');
  }
  const uniqueSorted = Array.from(
    new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1))
  ).sort((a, b) => a - b);

  if (uniqueSorted.length === 0) {
    throw new Error('Tidak ada halaman yang dipilih untuk diekspor.');
  }

  const sourceDoc = await PDFDocument.load(sourcePdfBytes, { ignoreEncryption: true });
  const totalPages = sourceDoc.getPageCount();
  const zeroBasedIndices = uniqueSorted
    .map((p) => p - 1)
    .filter((idx) => idx >= 0 && idx < totalPages);

  if (zeroBasedIndices.length === 0) {
    throw new Error('Nomor halaman yang dipilih berada di luar jumlah halaman PDF.');
  }

  const outDoc = await PDFDocument.create();
  const copiedPages = await outDoc.copyPages(sourceDoc, zeroBasedIndices);
  for (const page of copiedPages) {
    outDoc.addPage(page);
  }

  const outBytes = await outDoc.save();
  return new Blob([outBytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

export function buildSplitPdfFilename(originalFileName: string, suffix: 'BW' | 'Warna'): string {
  const base = originalFileName
    .replace(/\.(pdf|docx|pptx|jpe?g|png|webp)$/i, '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_');
  return `${base || 'Dokumen'}_${suffix}.pdf`;
}
