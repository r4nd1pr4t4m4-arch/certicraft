export interface CompressedPaymentImage {
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format gambar tidak valid atau rusak.'));
    img.src = src;
  });
}

/**
 * Mengompresi gambar bukti transfer atau QRIS di sisi klien agar aman dan ringan
 * disimpan di Firestore (jauh di bawah batas dokumen 1 MB).
 */
export async function compressPaymentImageFile(
  file: File,
  options: {
    maxDimension: number;
    maxDataUrlChars: number;
    whiteBackground?: boolean;
  }
): Promise<CompressedPaymentImage> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    throw new Error('Format gambar harus JPG, PNG, atau WebP.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran file gambar terlalu besar (maksimal 15 MB sebelum kompresi).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) {
    throw new Error('Dimensi gambar tidak terbaca.');
  }

  const scale = Math.min(1, options.maxDimension / Math.max(origW, origH));
  let targetW = Math.max(1, Math.round(origW * scale));
  let targetH = Math.max(1, Math.round(origH * scale));

  const renderCanvas = (w: number, h: number): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar kanvas.');
    }
    if (options.whiteBackground) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  };

  // Untuk QRIS, coba PNG lebih dulu agar tetap tajam jika ukurannya muat
  if (options.whiteBackground && mime === 'image/png') {
    const pngCanvas = renderCanvas(targetW, targetH);
    const pngUrl = pngCanvas.toDataURL('image/png');
    if (pngUrl.length <= options.maxDataUrlChars) {
      return {
        dataUrl: pngUrl,
        fileName: file.name,
        sizeBytes: Math.round((pngUrl.length * 3) / 4),
        width: targetW,
        height: targetH,
      };
    }
  }

  // Iterasi kualitas WebP -> JPEG, lalu turunkan dimensi bila perlu
  const qualities = [0.86, 0.78, 0.68, 0.58, 0.48];
  for (let dimAttempt = 0; dimAttempt < 3; dimAttempt++) {
    const canvas = renderCanvas(targetW, targetH);
    for (const q of qualities) {
      const webpUrl = canvas.toDataURL('image/webp', q);
      if (webpUrl.startsWith('data:image/webp') && webpUrl.length <= options.maxDataUrlChars) {
        return {
          dataUrl: webpUrl,
          fileName: file.name,
          sizeBytes: Math.round((webpUrl.length * 3) / 4),
          width: targetW,
          height: targetH,
        };
      }
      const jpegUrl = canvas.toDataURL('image/jpeg', q);
      if (jpegUrl.length <= options.maxDataUrlChars) {
        return {
          dataUrl: jpegUrl,
          fileName: file.name,
          sizeBytes: Math.round((jpegUrl.length * 3) / 4),
          width: targetW,
          height: targetH,
        };
      }
    }
    targetW = Math.max(320, Math.round(targetW * 0.78));
    targetH = Math.max(320, Math.round(targetH * 0.78));
  }

  throw new Error(
    'Gambar terlalu besar setelah kompresi. Silakan gunakan gambar dengan resolusi lebih kecil.'
  );
}

export function triggerDataUrlDownload(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
