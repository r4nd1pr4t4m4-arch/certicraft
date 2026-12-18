import * as pdfjsLib from 'pdfjs-dist';
import { pdfPointsToMm } from './coordinate-math';

// Gunakan worker lokal yang disalin ke /public/pdf.worker.min.mjs
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export const MAX_IMAGE_LONG_EDGE = 3508; // ~A4 @ 300 DPI

export interface OptimizedImageResult {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
}

/**
 * Optimasi otomatis gambar unggahan (maks. sisi terpanjang ~3508 px) agar ringan di IndexedDB & HP.
 */
export async function optimizeUploadedImage(
  file: Blob,
  maxLongEdge = MAX_IMAGE_LONG_EDGE
): Promise<OptimizedImageResult> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar'));
      el.src = url;
    });

    const origW = img.naturalWidth;
    const origH = img.naturalHeight;
    const longEdge = Math.max(origW, origH);

    if (longEdge <= maxLongEdge && file.size < 4 * 1024 * 1024) {
      return {
        blob: file,
        width: origW,
        height: origH,
        mimeType: file.type || 'image/png',
      };
    }

    const scale = Math.min(1, maxLongEdge / longEdge);
    const targetW = Math.round(origW * scale);
    const targetH = Math.round(origH * scale);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D tidak tersedia');
    const preserveAlpha = file.type === 'image/png' || file.type === 'image/webp';
    if (!preserveAlpha) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const mimeType = preserveAlpha ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal mengompres gambar'))),
        mimeType,
        preserveAlpha ? undefined : 0.92
      );
    });

    return { blob, width: targetW, height: targetH, mimeType };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface PdfInspectionResult {
  numPages: number;
  pages: Array<{
    pageNumber: number;
    widthMm: number;
    heightMm: number;
    previewDataUrl: string;
  }>;
  rawData: Uint8Array;
}

/**
 * Memeriksa PDF yang diunggah: mendeteksi jumlah halaman (termasuk auto-detect 2 halaman),
 * dimensi fisik mm asli, serta pratinjau cepat tiap halaman.
 */
export async function inspectUploadedPdf(file: File): Promise<PdfInspectionResult> {
  const buffer = await file.arrayBuffer();
  const rawData = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({ data: rawData.slice() });

  try {
    const pdf = await loadingTask.promise;
    const pageCount = Math.min(pdf.numPages, 12);
    const pages: PdfInspectionResult['pages'] = [];

    for (let i = 1; i <= pageCount; i++) {
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const widthMm = Number(pdfPointsToMm(vp1.width).toFixed(1));
      const heightMm = Number(pdfPointsToMm(vp1.height).toFixed(1));

      const previewScale = Math.min(1, 360 / Math.max(vp1.width, vp1.height));
      const previewVp = page.getViewport({ scale: previewScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(previewVp.width);
      canvas.height = Math.round(previewVp.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: previewVp, canvas }).promise;
      }

      pages.push({
        pageNumber: i,
        widthMm,
        heightMm,
        previewDataUrl: canvas.toDataURL('image/jpeg', 0.8),
      });
    }

    return { numPages: pdf.numPages, pages, rawData };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Merasterisasi 1 halaman PDF pada resolusi tinggi (~300 DPI / maks 3508 px) menjadi PNG Blob.
 */
export async function rasterizePdfPage(
  rawData: Uint8Array,
  pageNumber: number,
  maxLongEdge = MAX_IMAGE_LONG_EDGE
): Promise<OptimizedImageResult & { widthMm: number; heightMm: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: rawData.slice() });
  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(pageNumber);
    const vp1 = page.getViewport({ scale: 1 });

    const widthMm = Number(pdfPointsToMm(vp1.width).toFixed(1));
    const heightMm = Number(pdfPointsToMm(vp1.height).toFixed(1));

    // Target ~300 DPI (300 / 72 = 4.1667), capped at maxLongEdge
    const desiredScale = Math.min(300 / 72, maxLongEdge / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale: desiredScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D tidak tersedia');

    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal rasterisasi halaman PDF'))),
        'image/png'
      );
    });

    return {
      blob,
      width: canvas.width,
      height: canvas.height,
      mimeType: 'image/png',
      widthMm,
      heightMm,
    };
  } finally {
    await loadingTask.destroy();
  }
}
