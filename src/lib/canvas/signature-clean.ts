/**
 * Client-side white/paper background remover for scanned signatures and stamps.
 * Uses smooth luminance + chroma feathering and trims excess transparent padding.
 */
export async function cleanSignatureBackground(
  sourceDataUrl: string,
  tolerance = 32,
  maxDimension = 900
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal membaca file gambar tanda tangan.'));
    el.src = sourceDataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Kanvas browser tidak tersedia.');

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Threshold range: higher tolerance removes slightly darker gray paper backgrounds
  const safeTol = Math.max(5, Math.min(95, tolerance));
  const hardCut = 255 - safeTol * 1.4;
  const featherRange = Math.max(18, safeTol * 0.9);
  const softStart = Math.max(0, hardCut - featherRange);

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;

    // Perceived luminance + saturation check so colored stamps (blue/red ink) stay vivid
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxCh = Math.max(r, g, b);
    const minCh = Math.min(r, g, b);
    const chroma = maxCh - minCh;

    // Near-neutral light pixels are paper background
    const effectiveLum = lum - chroma * 0.45;

    let nextAlpha = a;
    if (effectiveLum >= hardCut) {
      nextAlpha = 0;
    } else if (effectiveLum > softStart) {
      const ratio = (hardCut - effectiveLum) / Math.max(1, hardCut - softStart);
      nextAlpha = Math.round(a * ratio);
    }

    data[i + 3] = nextAlpha;
    if (nextAlpha > 12) {
      const pxIdx = i / 4;
      const x = pxIdx % w;
      const y = Math.floor(pxIdx / w);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // If image became completely empty, return original transparent canvas
  if (maxX <= minX || maxY <= minY) {
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  }

  // Trim bounding box with 8px breathing margin
  const pad = 8;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = cropW;
  out.height = cropH;
  const outCtx = out.getContext('2d');
  if (!outCtx) return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };

  outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return {
    dataUrl: out.toDataURL('image/png'),
    width: cropW,
    height: cropH,
  };
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return await res.blob();
}
