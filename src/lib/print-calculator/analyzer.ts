import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import { classifyColorCoverage } from './pricing-engine';
import { identifyPaperName } from './docx-ooxml';
import { formatCompactPageRanges } from './pdf-splitter';
import { convertOfficeFileToPdfViaGoogleDrive } from '@/src/lib/workspace/workspace-api';
import { WorkspaceAuthError } from '@/src/lib/workspace/google-workspace-auth';
import type {
  AnalyzedPage,
  ColorDetectionSettings,
  MixedPaperPreflight,
  MixedPaperVariant,
  PrintFileType,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export interface AnalysisProgress {
  currentPage: number;
  totalPages: number;
  stage: string;
}

export interface DocumentAnalysisResult {
  fileName: string;
  fileType: PrintFileType;
  fileSizeBytes: number;
  isEstimatedLayout: boolean;
  analysisNote?: string;
  conversionSource: 'direct_pdf' | 'google_drive_pdf' | 'image_pdf';
  convertedPdfBlob?: Blob;
  convertedPdfName?: string;
  sourcePdfBytes?: Uint8Array;
  driveTempFileId?: string;
  driveTempFileName?: string;
  detectedPaperName?: string;
  detectedPaperSizeMm?: string;
  preflight?: MixedPaperPreflight;
  pages: AnalyzedPage[];
}

const MAX_ANALYSIS_WIDTH = 720;
const PREVIEW_MAX_WIDTH = 760;
const THUMBNAIL_MAX_WIDTH = 220;

export function analyzeCanvasColorCoverage(
  canvas: HTMLCanvasElement,
  rgbTolerance: number
): { colorPct: number; inkDensityPct: number } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) {
    return { colorPct: 0, inkDensityPct: 0 };
  }

  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const totalPixels = width * height;
  if (totalPixels === 0) return { colorPct: 0, inkDensityPct: 0 };

  let chromaticPixels = 0;
  let nonWhitePixels = 0;
  const tol = Math.max(4, Math.min(80, rgbTolerance));

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 20) continue;

    // Composite over white paper background
    const alpha = a / 255;
    const r = Math.round(data[i] * alpha + 255 * (1 - alpha));
    const g = Math.round(data[i + 1] * alpha + 255 * (1 - alpha));
    const b = Math.round(data[i + 2] * alpha + 255 * (1 - alpha));

    // Skip near-white paper pixels
    if (r >= 244 && g >= 244 && b >= 244) continue;
    nonWhitePixels += 1;

    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const spread = maxC - minC;

    // Chromatic check: channel spread exceeds tolerance AND avoids faint anti-aliased gray tint
    if (spread > tol) {
      const saturation = maxC > 0 ? spread / maxC : 0;
      if (saturation >= 0.08 || spread >= tol + 12) {
        chromaticPixels += 1;
      }
    }
  }

  const colorPct = Math.round((chromaticPixels / totalPixels) * 10000) / 100;
  const inkDensityPct = Math.round((nonWhitePixels / totalPixels) * 10000) / 100;
  return { colorPct, inkDensityPct };
}

/**
 * Generates an on-demand Color Highlight Overlay image for the Zoom Inspector
 * so the cashier & customer can visually inspect every chromatic pixel detected.
 */
export async function generateColorHighlightOverlay(
  previewDataUrl: string,
  rgbTolerance: number
): Promise<string> {
  if (!previewDataUrl) return '';
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal memuat gambar pratinjau.'));
    el.src = previewDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return previewDataUrl;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = imgData;
  const tol = Math.max(4, Math.min(80, rgbTolerance));

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (r >= 244 && g >= 244 && b >= 244) {
      data[i] = 248;
      data[i + 1] = 248;
      data[i + 2] = 250;
      continue;
    }

    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const spread = maxC - minC;
    const saturation = maxC > 0 ? spread / maxC : 0;

    if (spread > tol && (saturation >= 0.08 || spread >= tol + 12)) {
      data[i] = Math.min(255, Math.round(r * 0.35 + 236 * 0.65));
      data[i + 1] = Math.round(g * 0.25 + 42 * 0.75);
      data[i + 2] = Math.min(255, Math.round(b * 0.35 + 122 * 0.65));
    } else {
      const gray = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
      const softened = Math.min(242, Math.round(gray * 0.45 + 245 * 0.55));
      data[i] = softened;
      data[i + 1] = softened;
      data[i + 2] = softened;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const out = canvas.toDataURL('image/jpeg', 0.85);
  canvas.width = 0;
  canvas.height = 0;
  return out;
}

/**
 * Mengompresi gambar Logo Toko atau QRIS agar tajam saat dicetak pada Nota/Struk
 * namun tetap ringan (<= 115 KB) di Cloud Firestore.
 */
export async function compressBrandingImageToDataUrl(
  file: File,
  maxWidth = 380,
  preferPng = false
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth || img.width));
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas browser tidak tersedia.');

    if (!preferPng) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);

    let dataUrl = preferPng
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.88);

    // If PNG exceeds 140KB (e.g. photo/complex QRIS), fall back to high-quality JPEG
    if (dataUrl.length > 145_000) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    if (dataUrl.length > 145_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }

    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function createScaledJpeg(
  sourceCanvas: HTMLCanvasElement,
  maxWidth: number,
  quality: number
): string {
  const scale = Math.min(1, maxWidth / Math.max(1, sourceCanvas.width));
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const dataUrl = out.toDataURL('image/jpeg', quality);
  out.width = 0;
  out.height = 0;
  return dataUrl;
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function buildMixedPaperPreflight(pages: AnalyzedPage[]): MixedPaperPreflight | undefined {
  if (pages.length === 0) return undefined;

  const variantMap = new Map<string, MixedPaperVariant>();
  const sizeBucketSet = new Set<string>();
  const orientSet = new Set<'Portrait' | 'Landscape'>();

  for (const pg of pages) {
    const paperLabel = pg.paperName || 'A4';
    const orient: 'Portrait' | 'Landscape' = pg.orientation || 'Portrait';
    const wMm = pg.widthMm ?? 210;
    const hMm = pg.heightMm ?? 297;
    // Group minor 2mm tolerance under same size bucket
    const normShort = Math.round(Math.min(wMm, hMm) / 3) * 3;
    const normLong = Math.round(Math.max(wMm, hMm) / 3) * 3;
    const sizeKey = `${paperLabel}_${normShort}x${normLong}`;
    sizeBucketSet.add(sizeKey);
    orientSet.add(orient);

    const variantKey = `${sizeKey}_${orient}`;
    const existing = variantMap.get(variantKey);
    if (existing) {
      existing.pageNumbers.push(pg.pageNumber);
    } else {
      variantMap.set(variantKey, {
        paperLabel,
        sizeMmLabel: `${wMm}×${hMm} mm`,
        orientation: orient,
        pageNumbers: [pg.pageNumber],
      });
    }
  }

  const variants = Array.from(variantMap.values()).sort(
    (a, b) => b.pageNumbers.length - a.pageNumbers.length
  );
  const dominant = variants[0];
  const hasMixedSizes = sizeBucketSet.size > 1;
  const hasMixedOrientation = orientSet.size > 1;

  let warningMessage = '';
  if (hasMixedSizes || hasMixedOrientation) {
    const others = variants
      .slice(1)
      .map(
        (v) =>
          `${v.paperLabel} ${v.orientation} (${v.sizeMmLabel}) di hal. ${formatCompactPageRanges(
            v.pageNumbers
          )}`
      )
      .join('; ');
    warningMessage = hasMixedSizes
      ? `Terdeteksi ukuran kertas campuran! Dominan ${dominant.paperLabel} ${dominant.orientation}, namun ditemukan: ${others}.`
      : `Terdeteksi orientasi campuran! Dominan ${dominant.paperLabel} ${dominant.orientation}, namun ditemukan: ${others}.`;
  }

  return {
    hasMixedSizes,
    hasMixedOrientation,
    dominantPaperName: dominant.paperLabel,
    dominantSizeMm: `${dominant.orientation} ${dominant.sizeMmLabel}`,
    variants,
    warningMessage,
  };
}

export async function analyzePdfFile(
  file: File,
  settings: ColorDetectionSettings,
  onProgress?: (p: AnalysisProgress) => void,
  signal?: AbortSignal
): Promise<DocumentAnalysisResult> {
  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  // Keep an independent copy for Smart Split PDF because pdf.js transfers/detaches its input buffer
  const sourcePdfBytes = rawBytes.slice();

  const loadingTask = pdfjsLib.getDocument({ data: rawBytes });
  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    void loadingTask.destroy();
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('password')) {
      throw new Error(
        `File "${file.name}" dilindungi sandi (password). Mohon buka proteksi PDF terlebih dahulu.`
      );
    }
    throw new Error(
      `File PDF "${file.name}" tidak dapat dibaca atau rusak. Pastikan file PDF valid.`
    );
  }

  const totalPages = pdfDoc.numPages;
  const pages: AnalyzedPage[] = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      if (signal?.aborted) {
        throw new Error('Analisis dibatalkan.');
      }

      onProgress?.({
        currentPage: pageNum,
        totalPages,
        stage: `Memindai warna & ukuran halaman PDF ${pageNum} dari ${totalPages}...`,
      });

      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });

      const widthMm =
        baseViewport.width > 0
          ? Math.round(((baseViewport.width / 72) * 25.4) * 10) / 10
          : 210;
      const heightMm =
        baseViewport.height > 0
          ? Math.round(((baseViewport.height / 72) * 25.4) * 10) / 10
          : 297;
      const paperName = identifyPaperName(widthMm, heightMm);
      const orientation: 'Portrait' | 'Landscape' =
        widthMm > heightMm ? 'Landscape' : 'Portrait';

      const scale = Math.min(
        1.6,
        Math.max(0.6, MAX_ANALYSIS_WIDTH / Math.max(1, baseViewport.width))
      );
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Kanvas browser tidak tersedia untuk memindai halaman.');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      const { colorPct, inkDensityPct } = analyzeCanvasColorCoverage(
        canvas,
        settings.rgbTolerance
      );
      const thumbnailDataUrl = createScaledJpeg(canvas, THUMBNAIL_MAX_WIDTH, 0.72);
      const previewDataUrl = createScaledJpeg(canvas, PREVIEW_MAX_WIDTH, 0.82);

      pages.push({
        pageNumber: pageNum,
        detectedColorPct: colorPct,
        inkDensityPct,
        detectedTier: classifyColorCoverage(colorPct, settings),
        manualTierOverride: null,
        included: true,
        thumbnailDataUrl,
        previewDataUrl,
        widthPx: Math.round(baseViewport.width),
        heightPx: Math.round(baseViewport.height),
        paperName,
        widthMm,
        heightMm,
        orientation,
      });

      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;

      if (pageNum % 2 === 0) {
        await yieldToMainThread();
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  const preflight = buildMixedPaperPreflight(pages);

  return {
    fileName: file.name,
    fileType: 'pdf',
    fileSizeBytes: file.size,
    isEstimatedLayout: false,
    conversionSource: 'direct_pdf',
    sourcePdfBytes,
    detectedPaperName: preflight?.dominantPaperName ?? pages[0]?.paperName,
    detectedPaperSizeMm: preflight?.dominantSizeMm,
    preflight,
    pages,
  };
}

/**
 * Mengonversi file DOCX atau PPTX ke PDF via Google Drive API terlebih dahulu,
 * lalu memindai PDF hasil konversi menggunakan mesin PDF presisi aplikasi.
 * Tidak menggunakan fallback estimasi browser agar akurasi halaman tetap tinggi.
 */
export async function analyzeOfficeViaGoogleDrivePdf(
  file: File,
  kind: 'docx' | 'pptx',
  settings: ColorDetectionSettings,
  googleDriveAccessToken: string | null | undefined,
  onProgress?: (p: AnalysisProgress) => void,
  signal?: AbortSignal
): Promise<DocumentAnalysisResult> {
  const labelUpper = kind.toUpperCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      `Perangkat sedang offline sehingga "${file.name}" (${labelUpper}) tidak dapat dikonversi melalui Google Drive. Silakan unggah file dalam format .PDF.`
    );
  }

  if (!googleDriveAccessToken) {
    throw new WorkspaceAuthError(
      `Hubungkan akun Google Drive terlebih dahulu untuk mengonversi "${file.name}" (${labelUpper}) ke PDF secara otomatis, atau unggah file dalam format .PDF.`,
      401
    );
  }

  const converted = await convertOfficeFileToPdfViaGoogleDrive({
    accessToken: googleDriveAccessToken,
    file,
    kind,
    signal,
    onStage: (stage) => {
      onProgress?.({ currentPage: 0, totalPages: 1, stage });
    },
  });

  if (signal?.aborted) {
    throw new Error('Analisis dibatalkan.');
  }

  const pdfFile = new File([converted.pdfBlob], converted.pdfFileName, {
    type: 'application/pdf',
  });

  const pdfResult = await analyzePdfFile(pdfFile, settings, onProgress, signal);

  return {
    ...pdfResult,
    fileName: file.name,
    fileType: kind,
    fileSizeBytes: file.size,
    isEstimatedLayout: false,
    conversionSource: 'google_drive_pdf',
    convertedPdfBlob: converted.pdfBlob,
    convertedPdfName: converted.pdfFileName,
    driveTempFileId: converted.driveTempFileId,
    driveTempFileName: converted.driveTempFileName,
    analysisNote: `Dikonversi otomatis (${labelUpper} → PDF) via Google Drive (${pdfResult.pages.length} halaman).`,
  };
}

/**
 * Menganalisis file gambar (JPG, PNG, WebP) langsung di browser:
 * menghitung persentase warna piksel, membuat pratinjau, dan mengemas ke PDF siap cetak (A4 sesuai orientasi).
 */
export async function analyzeImageFile(
  file: File,
  settings: ColorDetectionSettings,
  onProgress?: (p: AnalysisProgress) => void,
  signal?: AbortSignal
): Promise<DocumentAnalysisResult> {
  if (signal?.aborted) throw new Error('Analisis dibatalkan.');

  onProgress?.({
    currentPage: 1,
    totalPages: 1,
    stage: `Memindai warna & menyiapkan cetak gambar "${file.name}"...`,
  });

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error(`File gambar "${file.name}" rusak atau format tidak terbaca.`));
      el.src = objectUrl;
    });

    const natW = Math.max(1, img.naturalWidth || img.width);
    const natH = Math.max(1, img.naturalHeight || img.height);
    const orientation: 'Portrait' | 'Landscape' = natW > natH ? 'Landscape' : 'Portrait';

    // Render onto white A4-proportioned analysis canvas so color percentage reflects paper coverage
    const canvas = document.createElement('canvas');
    const targetW = Math.min(MAX_ANALYSIS_WIDTH, natW);
    const targetH = Math.max(1, Math.round((natH / natW) * targetW));
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Kanvas browser tidak tersedia.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const { colorPct, inkDensityPct } = analyzeCanvasColorCoverage(
      canvas,
      settings.rgbTolerance
    );
    const thumbnailDataUrl = createScaledJpeg(canvas, THUMBNAIL_MAX_WIDTH, 0.78);
    const previewDataUrl = createScaledJpeg(canvas, PREVIEW_MAX_WIDTH, 0.88);

    // Build printable A4 PDF wrapper via pdf-lib
    const pdfDoc = await PDFDocument.create();
    const pageW = orientation === 'Landscape' ? 841.89 : 595.28;
    const pageH = orientation === 'Landscape' ? 595.28 : 841.89;
    const pdfPage = pdfDoc.addPage([pageW, pageH]);

    const rawBytes = new Uint8Array(await file.arrayBuffer());
    let embeddedImage;
    if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
      embeddedImage = await pdfDoc.embedPng(rawBytes);
    } else if (
      file.type === 'image/jpeg' ||
      file.name.toLowerCase().endsWith('.jpg') ||
      file.name.toLowerCase().endsWith('.jpeg')
    ) {
      embeddedImage = await pdfDoc.embedJpg(rawBytes);
    } else {
      // Convert WebP or other browser-supported image via canvas JPEG for pdf-lib
      const hiCanvas = document.createElement('canvas');
      const hiScale = Math.min(1, 2000 / Math.max(natW, natH));
      hiCanvas.width = Math.max(1, Math.round(natW * hiScale));
      hiCanvas.height = Math.max(1, Math.round(natH * hiScale));
      const hiCtx = hiCanvas.getContext('2d');
      if (hiCtx) {
        hiCtx.fillStyle = '#FFFFFF';
        hiCtx.fillRect(0, 0, hiCanvas.width, hiCanvas.height);
        hiCtx.drawImage(img, 0, 0, hiCanvas.width, hiCanvas.height);
      }
      const jpegDataUrl = hiCanvas.toDataURL('image/jpeg', 0.92);
      hiCanvas.width = 0;
      hiCanvas.height = 0;
      const jpegBytes = Uint8Array.from(atob(jpegDataUrl.split(',')[1]), (c) =>
        c.charCodeAt(0)
      );
      embeddedImage = await pdfDoc.embedJpg(jpegBytes);
    }

    const margin = 18;
    const maxDrawW = pageW - margin * 2;
    const maxDrawH = pageH - margin * 2;
    const fitScale = Math.min(maxDrawW / embeddedImage.width, maxDrawH / embeddedImage.height);
    const drawW = embeddedImage.width * fitScale;
    const drawH = embeddedImage.height * fitScale;
    pdfPage.drawImage(embeddedImage, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });

    const pdfBytes = await pdfDoc.save();
    const pdfBlob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
      type: 'application/pdf',
    });
    const baseName = file.name.replace(/\.(jpe?g|png|webp)$/i, '').trim() || 'Gambar';
    const widthMm = orientation === 'Landscape' ? 297 : 210;
    const heightMm = orientation === 'Landscape' ? 210 : 297;

    canvas.width = 0;
    canvas.height = 0;

    const pageItem: AnalyzedPage = {
      pageNumber: 1,
      detectedColorPct: colorPct,
      inkDensityPct,
      detectedTier: classifyColorCoverage(colorPct, settings),
      manualTierOverride: null,
      included: true,
      thumbnailDataUrl,
      previewDataUrl,
      widthPx: natW,
      heightPx: natH,
      paperName: 'A4',
      widthMm,
      heightMm,
      orientation,
    };

    const preflight = buildMixedPaperPreflight([pageItem]);

    return {
      fileName: file.name,
      fileType: 'image',
      fileSizeBytes: file.size,
      isEstimatedLayout: false,
      conversionSource: 'image_pdf',
      convertedPdfBlob: pdfBlob,
      convertedPdfName: `${baseName}.pdf`,
      sourcePdfBytes: pdfBytes,
      detectedPaperName: 'A4',
      detectedPaperSizeMm: `${orientation} ${widthMm}×${heightMm} mm (${natW}×${natH} px)`,
      preflight,
      analysisNote: `Gambar ${natW}×${natH} px dikemas ke PDF A4 ${orientation} siap cetak.`,
      pages: [pageItem],
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function isOfficeDriveFile(file: File): 'docx' | 'pptx' | null {
  const lower = file.name.toLowerCase();
  if (
    lower.endsWith('.docx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    lower.endsWith('.pptx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx';
  }
  return null;
}

export async function analyzeDocumentFile(
  file: File,
  settings: ColorDetectionSettings,
  onProgress?: (p: AnalysisProgress) => void,
  signal?: AbortSignal,
  googleDriveAccessToken?: string | null
): Promise<DocumentAnalysisResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return analyzePdfFile(file, settings, onProgress, signal);
  }

  const officeKind = isOfficeDriveFile(file);
  if (officeKind) {
    return analyzeOfficeViaGoogleDrivePdf(
      file,
      officeKind,
      settings,
      googleDriveAccessToken,
      onProgress,
      signal
    );
  }

  if (
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp') ||
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp'
  ) {
    return analyzeImageFile(file, settings, onProgress, signal);
  }

  throw new Error(
    `Format file "${file.name}" tidak didukung. Unggah file .PDF, .DOCX, .PPTX, atau gambar (.JPG/.PNG/.WebP).`
  );
}
