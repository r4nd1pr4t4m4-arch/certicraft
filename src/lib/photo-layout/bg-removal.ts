import { auth } from '@/src/firebase';
import type { BgQuotaStatus } from '@/src/lib/cloud/pricing-engine';

export interface BgColorPreset {
  id: string;
  label: string;
  hex: string | null;
}

export const PASFOTO_BG_PRESETS: BgColorPreset[] = [
  { id: 'transparent', label: 'Transparan', hex: null },
  { id: 'red', label: 'Merah', hex: '#DC2626' },
  { id: 'blue', label: 'Biru', hex: '#2563EB' },
  { id: 'white', label: 'Putih', hex: '#FFFFFF' },
  { id: 'gray', label: 'Abu', hex: '#94A3B8' },
];

export interface BgQuotaApiResponse {
  ok: boolean;
  code?: 'tier_locked' | 'quota_exhausted' | 'quota_sync_failed' | 'server_error';
  error?: string;
  source?: 'included' | 'addon' | 'admin';
  quota?: BgQuotaStatus;
}

export interface BgRemovalProgress {
  phase: 'checking' | 'loading_model' | 'segmenting' | 'recording';
  percent: number;
  label: string;
}

async function callBgQuotaApi(action: 'check' | 'consume'): Promise<BgQuotaApiResponse> {
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      code: 'tier_locked',
      error: 'Silakan masuk dengan akun Google terlebih dahulu.',
    };
  }
  const token = await user.getIdToken();
  const res = await fetch('/api/photo/bg-quota', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<BgQuotaApiResponse>;
  if (!res.ok) {
    return {
      ok: false,
      code: data.code || (res.status === 403 ? 'tier_locked' : 'server_error'),
      error: data.error || 'Gagal memverifikasi kuota Hapus Background.',
      quota: data.quota,
    };
  }
  return {
    ok: true,
    source: data.source,
    quota: data.quota,
  };
}

/**
 * Prepares a clean raster PNG/JPEG Blob capped to maxEdge px so browser ONNX inference
 * stays fast and reliable even on large phone photos or SVG sample portraits.
 */
async function prepareRasterBlobForAi(srcDataUrl: string, maxEdge = 1400): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 600;
        const natH = img.naturalHeight || img.height || 800;
        const scale = Math.min(1, maxEdge / Math.max(natW, natH));
        const w = Math.max(64, Math.round(natW * scale));
        const h = Math.max(64, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D tidak tersedia di browser ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Gagal menyiapkan data gambar untuk AI.'));
              return;
            }
            resolve(blob);
          },
          'image/png',
          0.95
        );
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Gagal memproses gambar.'));
      }
    };
    img.onerror = () => reject(new Error('Gagal membaca sumber gambar.'));
    img.src = srcDataUrl;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca hasil potongan gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal mengonversi hasil PNG transparan.'));
    reader.readAsDataURL(blob);
  });
}

export async function runBrowserPhotoBgRemoval(
  srcDataUrl: string,
  onProgress?: (p: BgRemovalProgress) => void
): Promise<
  | {
      ok: true;
      cutoutDataUrl: string;
      source: 'included' | 'addon' | 'admin';
      quota?: BgQuotaStatus;
    }
  | {
      ok: false;
      code: 'tier_locked' | 'quota_exhausted' | 'processing_error';
      error: string;
      quota?: BgQuotaStatus;
    }
> {
  // Phase 1: Verify active Pro/Instansi tier and quota on server BEFORE downloading/running AI model
  onProgress?.({
    phase: 'checking',
    percent: 5,
    label: 'Memeriksa status paket & kuota...',
  });

  const checkRes = await callBgQuotaApi('check');
  if (!checkRes.ok) {
    return {
      ok: false,
      code:
        checkRes.code === 'quota_exhausted'
          ? 'quota_exhausted'
          : checkRes.code === 'tier_locked'
          ? 'tier_locked'
          : 'processing_error',
      error: checkRes.error || 'Kuota Hapus Background tidak tersedia.',
      quota: checkRes.quota,
    };
  }

  // Phase 2: Run browser-local ONNX/WASM AI segmentation (private, zero API cost)
  try {
    onProgress?.({
      phase: 'loading_model',
      percent: 15,
      label: 'Memuat model AI di browser (tersimpan otomatis di cache)...',
    });

    const inputBlob = await prepareRasterBlobForAi(srcDataUrl, 1400);
    const { removeBackground } = await import('@imgly/background-removal');

    const resultBlob = await removeBackground(inputBlob, {
      model: 'isnet_fp16',
      output: {
        format: 'image/png',
        quality: 0.95,
      },
      progress: (key: string, current: number, total: number) => {
        const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
        if (key.includes('fetch')) {
          const pct = Math.round(15 + ratio * 55);
          onProgress?.({
            phase: 'loading_model',
            percent: pct,
            label: `Mengunduh model AI lokal (${Math.round(ratio * 100)}%)...`,
          });
        } else {
          const pct = Math.round(70 + ratio * 22);
          onProgress?.({
            phase: 'segmenting',
            percent: pct,
            label: 'Memotong background foto dengan AI lokal...',
          });
        }
      },
    });

    const cutoutDataUrl = await blobToDataUrl(resultBlob);

    // Phase 3: Consume 1 quota ONLY after cutout succeeds
    onProgress?.({
      phase: 'recording',
      percent: 95,
      label: 'Mencatat pemakaian kuota...',
    });

    const consumeRes = await callBgQuotaApi('consume');
    if (!consumeRes.ok) {
      return {
        ok: false,
        code:
          consumeRes.code === 'quota_exhausted'
            ? 'quota_exhausted'
            : consumeRes.code === 'tier_locked'
            ? 'tier_locked'
            : 'processing_error',
        error: consumeRes.error || 'Gagal mencatat pemakaian kuota.',
        quota: consumeRes.quota,
      };
    }

    return {
      ok: true,
      cutoutDataUrl,
      source: consumeRes.source || 'included',
      quota: consumeRes.quota,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : 'Gagal menghapus background di browser. Pastikan koneksi internet tersedia saat pemuatan model AI pertama kali.';
    return {
      ok: false,
      code: 'processing_error',
      error: msg,
    };
  }
}
