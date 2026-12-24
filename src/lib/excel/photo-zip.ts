import JSZip from 'jszip';

const SUPPORTED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const MAX_PHOTO_DIMENSION = 1200;
const SKIP_OPTIMIZE_MAX_BYTES = 350 * 1024; // 350 KB
const MAX_ZIP_IMAGE_ENTRIES = 2000;
const MAX_ZIP_ARCHIVE_BYTES = 150 * 1024 * 1024; // 150 MB per arsip ZIP
const MAX_SINGLE_PHOTO_BYTES = 25 * 1024 * 1024; // 25 MB per foto

export interface ExtractedPhotoEntry {
  filename: string; // display filename (possibly renamed if subfolder duplicate)
  normalizedKey: string; // lowercase key
  blob: Blob;
  originalZipPath: string;
}

export interface ZipDuplicateWarning {
  originalPath: string;
  renamedAs: string;
  conflictWith: string;
}

export interface ZipPhotoExtractionResult {
  entries: ExtractedPhotoEntry[];
  duplicates: ZipDuplicateWarning[];
  skippedUnsupported: string[];
  heicCount: number;
  corruptFiles: string[];
}

export interface PhotoSuggestion {
  normalizedKey: string;
  displayName: string;
  score: number;
  reason: string;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return '';
  return name.slice(idx + 1).toLowerCase();
}

function getBasename(path: string): string {
  const cleaned = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = cleaned.split('/');
  return parts[parts.length - 1] ?? cleaned;
}

function getParentFolderName(path: string): string {
  const cleaned = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = cleaned.split('/');
  if (parts.length < 2) return '';
  return parts[parts.length - 2] ?? '';
}

function sanitizePrefix(folder: string): string {
  return folder
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

function isOsJunkPath(zipPath: string): boolean {
  const normalized = zipPath.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true;
  }
  const base = getBasename(normalized);
  if (!base || base.startsWith('.')) return true;
  const lower = base.toLowerCase();
  if (lower === 'thumbs.db' || lower === 'desktop.ini') return true;
  return false;
}

function mimeFromExtension(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function loadImageElementFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak valid atau rusak'));
    };
    img.src = url;
  });
}

/**
 * Mengoptimasi foto peserta ke maks. 1200 px pada sisi terpanjang:
 * - Jika sudah <= 1200 px dan <= 350 KB, langsung simpan utuh tanpa re-kompresi.
 * - Format .jpg/.jpeg dikompresi JPEG (kualitas 0.88).
 * - Format .png/.webp mempertahankan transparansi (PNG).
 */
export async function optimizeParticipantPhotoBlob(
  rawBlob: Blob,
  filename: string
): Promise<Blob> {
  if (rawBlob.size === 0 || rawBlob.size > MAX_SINGLE_PHOTO_BYTES) {
    throw new Error('Ukuran file foto melebihi batas aman 25 MB atau berkas kosong.');
  }
  const ext = getFileExtension(filename);
  const typedBlob =
    rawBlob.type && rawBlob.type.startsWith('image/')
      ? rawBlob
      : new Blob([rawBlob], { type: mimeFromExtension(ext) });

  const img = await loadImageElementFromBlob(typedBlob);
  const { naturalWidth: w, naturalHeight: h } = img;
  if (!w || !h) {
    throw new Error('Dimensi gambar kosong');
  }

  const longest = Math.max(w, h);
  if (longest <= MAX_PHOTO_DIMENSION && typedBlob.size <= SKIP_OPTIMIZE_MAX_BYTES) {
    return typedBlob;
  }

  const scale = longest > MAX_PHOTO_DIMENSION ? MAX_PHOTO_DIMENSION / longest : 1;
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return typedBlob;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const preserveAlpha = ext === 'png' || ext === 'webp';
  if (!preserveAlpha) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outputMime = preserveAlpha ? 'image/png' : 'image/jpeg';
  const quality = preserveAlpha ? undefined : 0.88;

  const optimized = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), outputMime, quality)
  );

  if (!optimized) return typedBlob;
  // Jika hasil re-encode PNG justru lebih besar dan dimensi tidak mengecil, pakai blob asli
  if (scale === 1 && optimized.size >= typedBlob.size) {
    return typedBlob;
  }
  return optimized;
}

/**
 * Mengekstrak seluruh foto dari arsip .zip di sisi browser dengan progress callback,
 * pembersihan file sampah OS, perlindungan duplikat antar sub-folder, dan optimasi 1200 px.
 */
export async function extractPhotosFromZip(
  zipFile: File,
  onProgress?: (processed: number, total: number, currentName: string) => void
): Promise<ZipPhotoExtractionResult> {
  if (zipFile.size > MAX_ZIP_ARCHIVE_BYTES) {
    throw new Error('Ukuran arsip ZIP melebihi batas aman 150 MB. Pecah foto menjadi beberapa arsip lebih kecil.');
  }
  const zip = await JSZip.loadAsync(zipFile);

  const imageZipEntries: Array<{ path: string; obj: JSZip.JSZipObject }> = [];
  const skippedUnsupported: string[] = [];
  let heicCount = 0;

  zip.forEach((relativePath, zipEntry) => {
    if (zipEntry.dir) return;
    if (isOsJunkPath(relativePath)) return;

    const base = getBasename(relativePath);
    const ext = getFileExtension(base);

    if (SUPPORTED_IMAGE_EXTS.has(ext)) {
      imageZipEntries.push({ path: relativePath, obj: zipEntry });
    } else {
      skippedUnsupported.push(base);
      if (ext === 'heic' || ext === 'heif') {
        heicCount += 1;
      }
    }
  });

  if (imageZipEntries.length > MAX_ZIP_IMAGE_ENTRIES) {
    throw new Error(
      `Arsip ZIP berisi terlalu banyak foto (${imageZipEntries.length}). Maksimal ${MAX_ZIP_IMAGE_ENTRIES} foto per unggahan.`
    );
  }

  const entries: ExtractedPhotoEntry[] = [];
  const duplicates: ZipDuplicateWarning[] = [];
  const corruptFiles: string[] = [];
  const usedLowerToPath = new Map<string, string>();

  const total = imageZipEntries.length;

  for (let i = 0; i < total; i++) {
    const { path, obj } = imageZipEntries[i];
    const base = getBasename(path).trim();
    onProgress?.(i + 1, total, base);

    try {
      const rawArrayBuffer = await obj.async('arraybuffer');
      if (rawArrayBuffer.byteLength === 0 || rawArrayBuffer.byteLength > MAX_SINGLE_PHOTO_BYTES) {
        corruptFiles.push(base);
        continue;
      }

      const ext = getFileExtension(base);
      const rawBlob = new Blob([rawArrayBuffer], { type: mimeFromExtension(ext) });
      const optimizedBlob = await optimizeParticipantPhotoBlob(rawBlob, base);

      let finalDisplayName = base;
      let lowerKey = finalDisplayName.toLowerCase();

      if (usedLowerToPath.has(lowerKey)) {
        const conflictWith = usedLowerToPath.get(lowerKey)!;
        const folderPrefix = sanitizePrefix(getParentFolderName(path)) || 'duplikat';
        let candidate = `${folderPrefix}__${base}`;
        let counter = 2;
        while (usedLowerToPath.has(candidate.toLowerCase())) {
          const dotIdx = base.lastIndexOf('.');
          const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
          const suffix = dotIdx > 0 ? base.slice(dotIdx) : '';
          candidate = `${folderPrefix}__${stem}_(${counter})${suffix}`;
          counter += 1;
        }
        finalDisplayName = candidate;
        lowerKey = candidate.toLowerCase();
        duplicates.push({
          originalPath: path,
          renamedAs: finalDisplayName,
          conflictWith,
        });
      }

      usedLowerToPath.set(lowerKey, path);
      entries.push({
        filename: finalDisplayName,
        normalizedKey: lowerKey,
        blob: optimizedBlob,
        originalZipPath: path,
      });
    } catch {
      corruptFiles.push(base);
    }
  }

  return {
    entries,
    duplicates,
    skippedUnsupported,
    heicCount,
    corruptFiles,
  };
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

function compactAlnum(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/**
 * Menghasilkan daftar saran foto terbaik dari galeri untuk peserta yang belum cocok.
 */
export function suggestPhotosForSlot(
  expectedFilename: string,
  recipientLabel: string,
  candidateKeys: string[],
  displayNames: Record<string, string>
): PhotoSuggestion[] {
  const trimmedExpected = expectedFilename.trim();
  const expectedLower = trimmedExpected.toLowerCase();
  const expectedBaseLower = getBasename(trimmedExpected).toLowerCase();
  const expectedStemCompact = compactAlnum(stripExt(expectedBaseLower));
  const expectedHasPath = trimmedExpected.includes('/') || trimmedExpected.includes('\\');
  const labelCompact = compactAlnum(recipientLabel);

  const scored: PhotoSuggestion[] = [];

  for (const key of candidateKeys) {
    const displayName = displayNames[key] || key;
    const keyStem = stripExt(key);
    const keyStemCompact = compactAlnum(keyStem);

    let score = 0;
    let reason = '';

    // 1. Sama persis setelah buang path folder di Excel (mis. "foto/budi.jpg" -> "budi.jpg")
    if (expectedHasPath && expectedBaseLower === key) {
      score = 100;
      reason = 'Nama file sama (mengandung path folder)';
    }
    // 2. Nama dasar sama persis, hanya ekstensi kosong atau berbeda (.jpg vs .png / lupa ekstensi)
    else if (expectedBaseLower && stripExt(expectedBaseLower) === keyStem) {
      score = 95;
      reason = expectedLower.includes('.')
        ? 'Nama sama, hanya beda ekstensi'
        : 'Nama sama, ekstensi belum ditulis';
    }
    // 3. Sama persis setelah abaikan spasi, garis bawah, tanda hubung
    else if (expectedStemCompact.length >= 2 && expectedStemCompact === keyStemCompact) {
      score = 88;
      reason = 'Hanya beda spasi atau tanda hubung';
    }
    // 4. Nama file foto di ZIP punya prefix subfolder duplikat (mis. kelasB__budi.jpg)
    else if (expectedBaseLower && key.endsWith(`__${expectedBaseLower}`)) {
      score = 92;
      reason = 'File duplikat dari sub-folder ZIP';
    }
    // 5. Nama file cocok atau mengandung nama peserta
    else if (
      labelCompact.length >= 3 &&
      keyStemCompact.length >= 3 &&
      (keyStemCompact === labelCompact ||
        keyStemCompact.includes(labelCompact) ||
        labelCompact.includes(keyStemCompact))
    ) {
      score = 80;
      reason = 'Cocok dengan nama peserta';
    }
    // 6. Typo ringan pada nama acuan (Levenshtein)
    else if (expectedStemCompact.length >= 3 && keyStemCompact.length >= 3) {
      const dist = levenshtein(expectedStemCompact, keyStemCompact);
      const maxLen = Math.max(expectedStemCompact.length, keyStemCompact.length);
      if (dist <= 2 || dist / maxLen <= 0.28) {
        score = Math.round(74 - dist * 5);
        reason = 'Mirip nama file acuan (kemungkinan typo)';
      }
    }
    // 7. Typo ringan terhadap nama peserta
    if (score === 0 && labelCompact.length >= 4 && keyStemCompact.length >= 4) {
      const dist = levenshtein(labelCompact, keyStemCompact);
      const maxLen = Math.max(labelCompact.length, keyStemCompact.length);
      if (dist <= 2 || dist / maxLen <= 0.25) {
        score = Math.round(68 - dist * 5);
        reason = 'Mirip dengan nama peserta';
      }
    }

    if (score >= 55) {
      scored.push({
        normalizedKey: key,
        displayName,
        score,
        reason,
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}
