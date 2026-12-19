import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase';
import { FREE_DAILY_DOWNLOAD_LIMIT } from './pricing-engine';

const GUEST_QUOTA_LS_KEY = 'mycerticraft_daily_dl_v2';

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface StoredLocalQuota {
  dateKey: string;
  count: number;
}

export function getLocalGuestDownloadCount(dateKey = getTodayDateKey()): number {
  try {
    const raw = localStorage.getItem(GUEST_QUOTA_LS_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<StoredLocalQuota>;
    if (parsed.dateKey !== dateKey) return 0;
    const count = Number(parsed.count);
    return Number.isFinite(count) ? Math.max(0, Math.min(FREE_DAILY_DOWNLOAD_LIMIT, Math.floor(count))) : 0;
  } catch {
    return 0;
  }
}

export function setLocalGuestDownloadCount(count: number, dateKey = getTodayDateKey()): number {
  const clamped = Math.max(0, Math.min(FREE_DAILY_DOWNLOAD_LIMIT, Math.floor(count)));
  try {
    localStorage.setItem(GUEST_QUOTA_LS_KEY, JSON.stringify({ dateKey, count: clamped }));
  } catch {
    // Ignore storage restriction
  }
  return clamped;
}

/**
 * Sinkronisasi & gabung kuota harian Tamu <-> Akun Login tanpa reset:
 * - Jika tamu sudah mengunduh 1x atau 2x hari ini lalu login, angka tersebut langsung terbawa ke Firestore.
 * - Jika akun sudah mengunduh 2x lalu logout, localStorage juga disinkronkan ke 2x agar tidak bisa bypass dengan logout.
 */
export async function syncAndMergeDailyQuota(uid: string): Promise<number> {
  const dateKey = getTodayDateKey();
  const localCount = getLocalGuestDownloadCount(dateKey);
  const quotaId = `${uid}_${dateKey}`;
  const path = `dailyQuotas/${quotaId}`;

  try {
    const ref = doc(db, 'dailyQuotas', quotaId);
    const snap = await getDoc(ref);
    const cloudCount = snap.exists() ? Number(snap.data().count ?? 0) : 0;
    const mergedCount = Math.min(FREE_DAILY_DOWNLOAD_LIMIT, Math.max(cloudCount, localCount));

    if (mergedCount > cloudCount || (!snap.exists() && mergedCount > 0)) {
      await setDoc(
        ref,
        {
          uid,
          dateKey,
          count: mergedCount,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    setLocalGuestDownloadCount(mergedCount, dateKey);
    return mergedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordFreeSingleDownload(uid: string | null): Promise<number> {
  const dateKey = getTodayDateKey();
  const prevLocal = getLocalGuestDownloadCount(dateKey);
  const nextLocal = setLocalGuestDownloadCount(prevLocal + 1, dateKey);

  if (!uid) {
    return nextLocal;
  }

  const quotaId = `${uid}_${dateKey}`;
  const path = `dailyQuotas/${quotaId}`;
  try {
    const ref = doc(db, 'dailyQuotas', quotaId);
    const snap = await getDoc(ref);
    const cloudCount = snap.exists() ? Number(snap.data().count ?? 0) : 0;
    const nextCount = Math.min(FREE_DAILY_DOWNLOAD_LIMIT, Math.max(cloudCount + 1, nextLocal));

    await setDoc(
      ref,
      {
        uid,
        dateKey,
        count: nextCount,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    setLocalGuestDownloadCount(nextCount, dateKey);
    return nextCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
