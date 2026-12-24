import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/firebase';
import type {
  CustomBackgroundMimeType,
  CustomBackgroundRecord,
  PricingConfig,
  SubscriptionRecord,
} from '@/src/types/cloud';
import { getEffectiveCloudQuotaMb, isPaidSubscriptionActive } from './pricing-engine';
import { recalculateCloudUsage } from './cloud-service';
import { createId } from '@/src/lib/utils/id';

// Batas aman di bawah limit 1 MiB per dokumen Firestore (menyisakan ruang untuk metadata field).
const MAX_DATA_URL_LENGTH = 860_000;
const MAX_DOC_BYTES = 940_000;
const MAX_CUSTOM_BG_QUERY_LIMIT = 200;

export interface CompressedBackgroundPayload {
  dataUrl: string;
  mimeType: CustomBackgroundMimeType;
  width: number;
  height: number;
  sizeBytes: number;
}

function estimateUtf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal mengonversi gambar ke format data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca data gambar.'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar untuk kompresi Cloud.'));
    img.src = src;
  });
}

/**
 * Mengompresi salinan PNG/JPG secara adaptif agar aman di bawah batas dokumen Firestore (~860 KB data URL).
 * Mempertahankan PNG asli jika ukurannya sudah muat (termasuk transparansi alpha).
 */
export async function compressBackgroundForFirestore(
  blob: Blob,
  origWidth: number,
  origHeight: number,
  preferredMime: string
): Promise<CompressedBackgroundPayload> {
  const normalizedMime: CustomBackgroundMimeType =
    preferredMime === 'image/png'
      ? 'image/png'
      : preferredMime === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';

  // Fast path: jika file asli sudah cukup kecil untuk Firestore, simpan tanpa degradasi kualitas.
  if (blob.size <= 600_000) {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH && dataUrl.startsWith(`data:${normalizedMime};base64,`)) {
      return {
        dataUrl,
        mimeType: normalizedMime,
        width: Math.max(1, Math.round(origWidth)),
        height: Math.max(1, Math.round(origHeight)),
        sizeBytes: estimateUtf8Bytes(dataUrl) + 256,
      };
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(objectUrl);
    const natW = Math.max(1, img.naturalWidth || origWidth);
    const natH = Math.max(1, img.naturalHeight || origHeight);
    const longEdge = Math.max(natW, natH);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D tidak tersedia untuk mengompresi gambar.');

    const edgeSteps = [2200, 1800, 1500, 1280, 1024, 800];
    const qualitySteps = [0.86, 0.78, 0.7, 0.62, 0.52];
    const preserveAlpha = normalizedMime === 'image/png' || normalizedMime === 'image/webp';

    // Prioritaskan WebP jika sumber memiliki transparansi agar ukuran jauh lebih kecil dari PNG.
    const candidateMimes: CustomBackgroundMimeType[] = preserveAlpha
      ? ['image/webp', 'image/jpeg']
      : ['image/jpeg', 'image/webp'];

    for (const targetMime of candidateMimes) {
      for (const maxEdge of edgeSteps) {
        const scale = Math.min(1, maxEdge / longEdge);
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.clearRect(0, 0, w, h);
        if (targetMime === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);

        for (const q of qualitySteps) {
          const dataUrl = canvas.toDataURL(targetMime, q);
          if (
            dataUrl.startsWith(`data:${targetMime};base64,`) &&
            dataUrl.length <= MAX_DATA_URL_LENGTH
          ) {
            return {
              dataUrl,
              mimeType: targetMime,
              width: w,
              height: h,
              sizeBytes: estimateUtf8Bytes(dataUrl) + 256,
            };
          }
        }
      }
    }

    throw new Error(
      'Ukuran gambar terlalu besar bahkan setelah dikompresi (batas maks ~850 KB per background Cloud).'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function sanitizeBackgroundName(rawName: string): string {
  const withoutExt = rawName.replace(/\.[^.]+$/, '').trim();
  const collapsed = withoutExt.replace(/\s+/g, ' ');
  return (collapsed || 'Background Kustom').slice(0, 120);
}

const SAFE_BG_DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeCustomBackgroundDataUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return SAFE_BG_DATA_URL_RE.test(url.trim());
}

function assertSignedInOwner(uid: string): void {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) {
    throw new Error('Sesi login tidak valid atau telah berakhir. Silakan masuk kembali.');
  }
}

function assertVerifiedOwner(uid: string): void {
  assertSignedInOwner(uid);
  if (!auth.currentUser?.emailVerified) {
    throw new Error(
      'Verifikasi email akun Anda terlebih dahulu sebelum menyimpan atau mengubah background di Cloud.'
    );
  }
}

export async function listCustomBackgrounds(uid: string): Promise<CustomBackgroundRecord[]> {
  assertSignedInOwner(uid);
  const path = `users/${uid}/customBackgrounds`;
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(MAX_CUSTOM_BG_QUERY_LIMIT)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CustomBackgroundRecord)
      .filter((item) => Boolean(item?.id) && isSafeCustomBackgroundDataUrl(item?.dataUrl));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCustomBackgroundToCloud(params: {
  uid: string;
  fileName: string;
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  subscription: SubscriptionRecord | null;
  pricing: PricingConfig;
  currentUsageBytes: number;
}): Promise<{ record: CustomBackgroundRecord; totalUsageBytes: number }> {
  const {
    uid,
    fileName,
    blob,
    width,
    height,
    mimeType,
    subscription,
    pricing,
    currentUsageBytes,
  } = params;

  assertVerifiedOwner(uid);

  const isExpiredPaid = Boolean(
    subscription && subscription.tier !== 'free' && !isPaidSubscriptionActive(subscription)
  );
  if (isExpiredPaid) {
    throw new Error(
      'Langganan berbayar Anda telah kedaluwarsa. Background tetap dipasang lokal, namun belum dapat disimpan ke Cloud.'
    );
  }

  const compressed = await compressBackgroundForFirestore(blob, width, height, mimeType);
  if (compressed.sizeBytes > MAX_DOC_BYTES || compressed.dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('Ukuran gambar melebihi batas maksimum dokumen Cloud Firestore.');
  }

  const quotaMb = getEffectiveCloudQuotaMb(subscription, pricing);
  const quotaBytes = quotaMb * 1024 * 1024;
  const projected = currentUsageBytes + compressed.sizeBytes;
  if (projected > quotaBytes) {
    const needMb = (projected / (1024 * 1024)).toFixed(2);
    const capMb = (quotaBytes / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Kuota Penyimpanan Cloud penuh (${needMb} MB melebihi batas ${capMb} MB). Hapus background/template Cloud lama atau tingkatkan paket.`
    );
  }

  const cleanId = `bg_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 64);
  const now = new Date().toISOString();
  const record: CustomBackgroundRecord = {
    id: cleanId,
    ownerId: uid,
    name: sanitizeBackgroundName(fileName),
    mimeType: compressed.mimeType,
    width: compressed.width,
    height: compressed.height,
    sizeBytes: compressed.sizeBytes,
    dataUrl: compressed.dataUrl,
    createdAt: now,
    updatedAt: now,
  };

  const docPath = `users/${uid}/customBackgrounds/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'customBackgrounds', cleanId), record);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }

  const usage = await recalculateCloudUsage(uid);
  return { record, totalUsageBytes: usage.totalBytes };
}

export async function renameCustomBackground(
  uid: string,
  bgId: string,
  rawName: string
): Promise<string> {
  assertVerifiedOwner(uid);
  const nextName = rawName.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!nextName) {
    throw new Error('Nama background tidak boleh kosong.');
  }
  const cleanId = bgId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('ID background tidak valid.');
  }
  const now = new Date().toISOString();
  const docPath = `users/${uid}/customBackgrounds/${cleanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'customBackgrounds', cleanId), {
      name: nextName,
      updatedAt: now,
    });
    return nextName;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteCustomBackground(
  uid: string,
  bgId: string
): Promise<{ totalUsageBytes: number }> {
  assertVerifiedOwner(uid);
  const cleanId = bgId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('ID background tidak valid.');
  }
  const docPath = `users/${uid}/customBackgrounds/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customBackgrounds', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
  const usage = await recalculateCloudUsage(uid);
  return { totalUsageBytes: usage.totalBytes };
}
