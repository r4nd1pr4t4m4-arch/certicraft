import React, { useEffect, useRef, useState } from 'react';
import {
  Crown,
  Eraser,
  FlipHorizontal2,
  Grid3X3,
  Loader2,
  Lock,
  Palette,
  RotateCcw,
  RotateCw,
  Undo2,
  UserRound,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import type { UpgradeReason } from '@/src/components/cloud/QuotaUpgradeModal';
import {
  PASFOTO_BG_PRESETS,
  runBrowserPhotoBgRemoval,
  type BgRemovalProgress,
} from '@/src/lib/photo-layout/bg-removal';
import { drawCroppedPhotoOnCtx } from '@/src/lib/photo-layout/crop-renderer';
import {
  DEFAULT_CROP_STATE,
  PHOTO_SIZE_PRESETS,
  getPhotoInnerRectMm,
  getPhotoOuterBoxMm,
} from '@/src/lib/photo-layout/presets';
import type { PhotoCropState, PhotoItem } from '@/src/lib/photo-layout/types';
import type { BgQuotaStatus } from '@/src/lib/cloud/pricing-engine';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';

export interface PhotoEditApplyPayload {
  crop: PhotoCropState;
  srcDataUrl: string;
  originalSrcDataUrl?: string;
  bgRemoved: boolean;
  naturalWidth?: number;
  naturalHeight?: number;
}

interface PhotoCropModalProps {
  item: PhotoItem | null;
  variantId?: string | null;
  onClose: () => void;
  onApply: (itemId: string, payload: PhotoEditApplyPayload, variantId?: string | null) => void;
  onRequireUpgrade?: (reason: UpgradeReason) => void;
}

function drawCheckerboard(ctx: CanvasRenderingContext2D, w: number, h: number, cell = 10) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#E4E4E7';
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      if (((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 1) {
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }
}

export function PhotoCropModal({
  item,
  variantId,
  onClose,
  onApply,
  onRequireUpgrade,
}: PhotoCropModalProps) {
  const { subscription, pricing, isAdmin, getBgQuotaStatus, refreshAccount } = useAccountStore();
  const { toast } = useUiStore();

  const [crop, setCrop] = useState<PhotoCropState>(DEFAULT_CROP_STATE);
  const [workingSrc, setWorkingSrc] = useState<string>('');
  const [originalSrc, setOriginalSrc] = useState<string | undefined>(undefined);
  const [bgRemoved, setBgRemoved] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showFaceGuide, setShowFaceGuide] = useState(false);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [bgProgress, setBgProgress] = useState<BgRemovalProgress | null>(null);
  const [bgError, setBgError] = useState<string | null>(null);
  const [serverQuotaOverride, setServerQuotaOverride] = useState<BgQuotaStatus | null>(null);

  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);

  const activeVariant =
    item && item.groupMode === 'different' && item.variants?.length
      ? item.variants.find((v) => v.id === variantId) ?? item.variants[0]
      : null;

  const targetName = activeVariant?.name ?? item?.name ?? '';
  const targetSrc = activeVariant?.srcDataUrl ?? item?.srcDataUrl ?? '';
  const targetOriginalSrc = activeVariant?.originalSrcDataUrl ?? item?.originalSrcDataUrl;
  const targetBgRemoved = Boolean(activeVariant?.bgRemoved ?? item?.bgRemoved);
  const targetCrop = activeVariant?.crop ?? item?.crop ?? DEFAULT_CROP_STATE;

  // Derive live quota from account store (or immediate server response right after consumption)
  const storeQuota = getBgQuotaStatus();
  const quota: BgQuotaStatus = serverQuotaOverride ?? storeQuota;
  const isProOrInst = quota.isEligible;

  // Reset modal editing state when item/variant changes
  useEffect(() => {
    if (!item || !targetSrc) {
      setImgEl(null);
      setWorkingSrc('');
      setOriginalSrc(undefined);
      setBgRemoved(false);
      setBgError(null);
      setBgProgress(null);
      setServerQuotaOverride(null);
      return;
    }
    setCrop({ ...DEFAULT_CROP_STATE, ...targetCrop });
    setWorkingSrc(targetSrc);
    setOriginalSrc(targetOriginalSrc);
    setBgRemoved(targetBgRemoved);
    setBgError(null);
    setBgProgress(null);
    setServerQuotaOverride(null);
    const spec = PHOTO_SIZE_PRESETS.find((p) => p.id === item.presetId);
    setShowFaceGuide(Boolean(spec?.isPortraitGuide));
  }, [item?.id, variantId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear local override once Firestore subscription refreshes in store
  useEffect(() => {
    setServerQuotaOverride(null);
  }, [subscription?.updatedAt, pricing.updatedAt, isAdmin]);

  // Reload HTMLImageElement whenever workingSrc changes (original or AI PNG cutout)
  useEffect(() => {
    if (!workingSrc) {
      setImgEl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setImgEl(img);
    };
    img.src = workingSrc;
    return () => {
      cancelled = true;
    };
  }, [workingSrc]);

  // Aspect ratio matches the true canonical inner photo area (accounting for Inset frames, independent of sheet tileRotationDeg)
  const innerRect = item
    ? (() => {
        const outer = getPhotoOuterBoxMm(item, { ignoreTileRotation: true });
        return getPhotoInnerRectMm(outer.widthMm, outer.heightMm, item.frame, 0);
      })()
    : { wMm: 30, hMm: 40 };

  const aspect = Math.max(0.25, Math.min(4, innerRect.wMm / Math.max(1, innerRect.hMm)));
  const maxBox = 380;
  const canvasW = aspect >= 1 ? maxBox : Math.round(maxBox * aspect);
  const canvasH = aspect >= 1 ? Math.round(maxBox / aspect) : maxBox;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl || !item) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasW * dpr);
    canvas.height = Math.round(canvasH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (bgRemoved && !crop.bgColor) {
      drawCheckerboard(ctx, canvasW, canvasH, 10);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
    drawCroppedPhotoOnCtx(ctx, imgEl, 0, 0, canvasW, canvasH, crop, false);

    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.62)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        const gx = (canvasW * i) / 3;
        const gy = (canvasH * i) / 3;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvasH);
        ctx.moveTo(0, gy);
        ctx.lineTo(canvasW, gy);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (showFaceGuide) {
      ctx.save();
      ctx.strokeStyle = 'rgba(79,70,229,0.75)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(canvasW / 2, canvasH * 0.42, canvasW * 0.25, canvasH * 0.23, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(canvasW * 0.1, canvasH * 0.72);
      ctx.quadraticCurveTo(canvasW / 2, canvasH * 0.59, canvasW * 0.9, canvasH * 0.72);
      ctx.stroke();
      ctx.restore();
    }
  }, [imgEl, item, crop, bgRemoved, canvasW, canvasH, showGrid, showFaceGuide]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, ox: crop.offsetX, oy: crop.offsetY };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    const sensitivity = 1 / Math.max(80, Math.min(canvasW, canvasH) * 0.45);
    const nextX = Math.max(-1, Math.min(1, dragRef.current.ox + dx * sensitivity));
    const nextY = Math.max(-1, Math.min(1, dragRef.current.oy + dy * sensitivity));
    setCrop((prev) => ({ ...prev, offsetX: nextX, offsetY: nextY }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleRemoveBackground = async () => {
    if (!isProOrInst) {
      onRequireUpgrade?.('photo_bg_locked');
      return;
    }
    if (!quota.canUseNow) {
      onRequireUpgrade?.('bg_quota_exhausted');
      return;
    }
    const sourceToSegment = originalSrc || workingSrc;
    if (!sourceToSegment || isRemovingBg) return;

    setIsRemovingBg(true);
    setBgError(null);
    setBgProgress({
      phase: 'checking',
      percent: 5,
      label: 'Memeriksa status paket & kuota...',
    });

    try {
      const result = await runBrowserPhotoBgRemoval(sourceToSegment, (p) => setBgProgress(p));
      if (!result.ok) {
        if (result.quota) {
          setServerQuotaOverride(result.quota);
        }
        if (result.code === 'tier_locked') {
          onRequireUpgrade?.('photo_bg_locked');
          return;
        }
        if (result.code === 'quota_exhausted') {
          onRequireUpgrade?.('bg_quota_exhausted');
          return;
        }
        setBgError(result.error);
        toast(result.error, 'error');
        return;
      }

      if (!originalSrc) {
        setOriginalSrc(sourceToSegment);
      }
      setWorkingSrc(result.cutoutDataUrl);
      setBgRemoved(true);
      // Default to clean Red pasfoto if user had no bgColor yet? Keep transparent so user sees exact cutout immediately, or preserve their chosen bgColor.
      if (result.quota) {
        setServerQuotaOverride(result.quota);
      }
      void refreshAccount();
      toast(
        result.source === 'addon'
          ? 'Background berhasil dihapus (menggunakan 1 saldo Add-On permanen).'
          : 'Background berhasil dihapus dengan AI lokal di browser.',
        'success'
      );
    } finally {
      setIsRemovingBg(false);
      setBgProgress(null);
    }
  };

  const handleRestoreOriginal = () => {
    if (!originalSrc) return;
    setWorkingSrc(originalSrc);
    setBgRemoved(false);
    setCrop((prev) => ({ ...prev, bgColor: null }));
    setBgError(null);
    toast('Foto asli dipulihkan.', 'info');
  };

  const handleSelectBgColor = (hex: string | null) => {
    if (!isProOrInst) {
      onRequireUpgrade?.('photo_bg_locked');
      return;
    }
    setCrop((prev) => ({ ...prev, bgColor: hex }));
  };

  if (!item) return null;

  const isCustomColorActive =
    Boolean(crop.bgColor) &&
    !PASFOTO_BG_PRESETS.some((p) => p.hex && p.hex.toLowerCase() === crop.bgColor?.toLowerCase());

  return (
    <Modal
      open={Boolean(item)}
      onClose={isRemovingBg ? () => {} : onClose}
      title={`Edit Foto — ${targetName}`}
      subtitle={`Rasio terkunci ${innerRect.wMm.toFixed(1)} × ${innerRect.hMm.toFixed(1)} mm · Geser gambar untuk memosisikan wajah/objek`}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            disabled={isRemovingBg}
            onClick={() => setCrop((prev) => ({ ...DEFAULT_CROP_STATE, bgColor: prev.bgColor ?? null }))}
            className="mr-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Posisi
          </button>
          <button
            type="button"
            disabled={isRemovingBg}
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isRemovingBg}
            onClick={() => {
              onApply(
                item.id,
                {
                  crop,
                  srcDataUrl: workingSrc || targetSrc,
                  originalSrcDataUrl: originalSrc,
                  bgRemoved,
                  naturalWidth: imgEl?.naturalWidth || undefined,
                  naturalHeight: imgEl?.naturalHeight || undefined,
                },
                activeVariant?.id ?? null
              );
              onClose();
            }}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Simpan Edit
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_270px]">
        {/* Left: Interactive Canvas Preview */}
        <div className="flex flex-col items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 p-4 dark:border-zinc-800 dark:bg-zinc-950/70">
          <div className="relative">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ width: canvasW, height: canvasH }}
              className="max-w-full cursor-grab touch-none rounded border border-zinc-300 bg-white shadow-sm active:cursor-grabbing dark:border-zinc-700"
            />
            {isRemovingBg && bgProgress && (
              <div className="absolute inset-0 flex flex-col items-center justify-center rounded bg-zinc-950/70 px-5 text-center backdrop-blur-[2px]">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
                <div className="mt-2.5 text-xs font-semibold text-white">{bgProgress.label}</div>
                <div className="mt-2 h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-indigo-400 transition-all duration-200"
                    style={{ width: `${Math.max(5, Math.min(100, bgProgress.percent))}%` }}
                  />
                </div>
                <div className="mt-1 font-mono text-[10px] text-zinc-300 tabular-nums">
                  {bgProgress.percent}% · Diproses lokal di browser
                </div>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                showGrid
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                  : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              Grid 3×3
            </button>
            <button
              type="button"
              onClick={() => setShowFaceGuide((f) => !f)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                showFaceGuide
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                  : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <UserRound className="h-3.5 w-3.5" />
              Panduan Wajah
            </button>
          </div>
        </div>

        {/* Right: Background AI + Crop/Tone Controls */}
        <div className="space-y-4">
          {/* Background Foto (AI Pro / Instansi) */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/80 p-3 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Eraser className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Background Foto</span>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  isProOrInst
                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                }`}
              >
                {isProOrInst ? <Crown className="h-2.5 w-2.5" /> : <Lock className="h-2.5 w-2.5" />}
                Pro / Instansi
              </span>
            </div>

            {isProOrInst ? (
              <div className="mt-2 space-y-2">
                {/* Live Quota Readout */}
                <div className="rounded-md border border-zinc-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-950/60">
                  <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-400">
                    <span>Kuota Harian</span>
                    <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                      {quota.dailyRemaining}/{quota.dailyLimit}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-zinc-600 dark:text-zinc-400">
                    <span>Kuota Bulanan</span>
                    <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                      {quota.monthlyRemaining}/{quota.monthlyLimit}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between border-t border-zinc-100 pt-1 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                    <span>Add-On Permanen</span>
                    <span className="font-mono font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                      {quota.addonBalance}/{quota.addonMaxCap}
                    </span>
                  </div>
                </div>

                {!quota.canUseIncluded && quota.canUseAddon && (
                  <p className="text-[10px] leading-snug text-amber-700 dark:text-amber-300">
                    Kuota paket harian/bulanan habis — pemakaian berikutnya otomatis memakai saldo
                    Add-On permanen (bebas batas harian).
                  </p>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isRemovingBg}
                    onClick={handleRemoveBackground}
                    className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      quota.canUseNow
                        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                        : 'bg-amber-500 text-white hover:bg-amber-600'
                    }`}
                  >
                    {isRemovingBg ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Memproses...</span>
                      </>
                    ) : !quota.canUseNow ? (
                      <>
                        <Crown className="h-3.5 w-3.5" />
                        <span>Kuota Habis · Beli Add-On</span>
                      </>
                    ) : (
                      <>
                        <Eraser className="h-3.5 w-3.5" />
                        <span>{bgRemoved ? 'Hapus Ulang (AI)' : 'Hapus Background (AI)'}</span>
                      </>
                    )}
                  </button>
                  {bgRemoved && originalSrc && (
                    <button
                      type="button"
                      disabled={isRemovingBg}
                      onClick={handleRestoreOriginal}
                      title="Pulihkan Foto Asli"
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span>Asli</span>
                    </button>
                  )}
                </div>

                {bgError && (
                  <p className="rounded bg-red-50 px-2 py-1 text-[10px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
                    {bgError}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Hapus latar belakang foto otomatis di browser & ganti warna pasfoto (Merah, Biru,
                  Putih, Abu, Transparan, atau Kustom).
                </p>
                <button
                  type="button"
                  onClick={() => onRequireUpgrade?.('photo_bg_locked')}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Hapus Background (Pro / Instansi)</span>
                </button>
              </div>
            )}

            {/* Background Color Swatches */}
            <div className="mt-3 border-t border-zinc-200/80 pt-2.5 dark:border-zinc-800">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Warna Latar</span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {crop.bgColor ? crop.bgColor.toUpperCase() : 'Transparan'}
                </span>
              </div>
              <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                {PASFOTO_BG_PRESETS.map((preset) => {
                  const active =
                    (preset.hex === null && !crop.bgColor) ||
                    (preset.hex !== null &&
                      crop.bgColor?.toLowerCase() === preset.hex.toLowerCase());
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isRemovingBg}
                      onClick={() => handleSelectBgColor(preset.hex)}
                      title={preset.label}
                      className={`group relative flex h-7 w-full items-center justify-center rounded-md border transition-all ${
                        active
                          ? 'border-indigo-600 ring-2 ring-indigo-500/40 dark:border-indigo-400'
                          : 'border-zinc-300 hover:border-zinc-400 dark:border-zinc-700'
                      }`}
                      style={
                        preset.hex
                          ? { backgroundColor: preset.hex }
                          : {
                              backgroundImage:
                                'linear-gradient(45deg, #d4d4d8 25%, transparent 25%), linear-gradient(-45deg, #d4d4d8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d4d4d8 75%), linear-gradient(-45deg, transparent 75%, #d4d4d8 75%)',
                              backgroundSize: '8px 8px',
                              backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                              backgroundColor: '#ffffff',
                            }
                      }
                    >
                      <span className="sr-only">{preset.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={isRemovingBg}
                  onClick={() => {
                    if (!isProOrInst) {
                      onRequireUpgrade?.('photo_bg_locked');
                      return;
                    }
                    colorInputRef.current?.click();
                  }}
                  title="Pilih Warna Kustom"
                  className={`relative flex h-7 w-full items-center justify-center rounded-md border transition-all ${
                    isCustomColorActive
                      ? 'border-indigo-600 ring-2 ring-indigo-500/40 dark:border-indigo-400'
                      : 'border-zinc-300 bg-white hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900'
                  }`}
                  style={isCustomColorActive && crop.bgColor ? { backgroundColor: crop.bgColor } : undefined}
                >
                  <Palette
                    className={`h-3.5 w-3.5 ${
                      isCustomColorActive ? 'text-white drop-shadow' : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  />
                  <input
                    ref={colorInputRef}
                    type="color"
                    value={crop.bgColor || '#DC2626'}
                    onChange={(e) => handleSelectBgColor(e.target.value)}
                    className="sr-only"
                    aria-label="Pilih warna latar belakang kustom"
                  />
                </button>
              </div>
              {isProOrInst && !bgRemoved && (
                <p className="mt-1.5 text-[10px] leading-snug text-zinc-500 dark:text-zinc-400">
                  Klik <strong>Hapus Background (AI)</strong> terlebih dahulu agar penggantian warna
                  latar terlihat rapi.
                </p>
              )}
            </div>
          </div>

          {/* Crop, Rotation & Tone Controls */}
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Zoom</span>
              <span className="font-mono text-zinc-500 tabular-nums">{crop.zoom.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={1}
              max={3.5}
              step={0.02}
              value={crop.zoom}
              onChange={(e) => setCrop((p) => ({ ...p, zoom: Number(e.target.value) }))}
              className="mt-1.5 w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Putar Halus</span>
              <span className="font-mono text-zinc-500 tabular-nums">{crop.rotationDeg}°</span>
            </div>
            <input
              type="range"
              min={-45}
              max={45}
              step={1}
              value={crop.rotationDeg}
              onChange={(e) => setCrop((p) => ({ ...p, rotationDeg: Number(e.target.value) }))}
              className="mt-1.5 w-full accent-indigo-600"
            />
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCrop((p) => ({ ...p, rotationDeg: ((p.rotationDeg + 90 + 180) % 360) - 180 }))
                }
                className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-zinc-200 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                +90°
              </button>
              <button
                type="button"
                onClick={() => setCrop((p) => ({ ...p, flipX: !p.flipX }))}
                className={`inline-flex h-8 items-center justify-center gap-1 rounded-md border text-xs font-medium transition-colors ${
                  crop.flipX
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                    : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800'
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                Balik
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Kecerahan</span>
                <span className="font-mono text-zinc-500 tabular-nums">{crop.brightness}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={140}
                value={crop.brightness}
                onChange={(e) => setCrop((p) => ({ ...p, brightness: Number(e.target.value) }))}
                className="mt-1 w-full accent-indigo-600"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">Kontras</span>
                <span className="font-mono text-zinc-500 tabular-nums">{crop.contrast}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={140}
                value={crop.contrast}
                onChange={(e) => setCrop((p) => ({ ...p, contrast: Number(e.target.value) }))}
                className="mt-1 w-full accent-indigo-600"
              />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
