import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PenTool, Stamp, Eraser, Upload, Check, BookmarkPlus, AlertTriangle } from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { fetchMyBrandKit, saveBrandKit } from '@/src/lib/cloud/v3-service';

interface SignatureStampModalProps {
  open: boolean;
  onClose: () => void;
  onInsertPng: (blob: Blob, width: number, height: number, label: string) => Promise<void> | void;
  onSavedToBrandKit?: () => void;
}

const INK_COLORS = [
  { hex: '#0F172A', label: 'Hitam Tinta' },
  { hex: '#1E3A8A', label: 'Biru Bolpoin' },
  { hex: '#000000', label: 'Hitam Pekat' },
];

const MAX_SIGNATURE_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

export function SignatureStampModal({
  open,
  onClose,
  onInsertPng,
  onSavedToBrandKit,
}: SignatureStampModalProps) {
  const user = useAccountStore((s) => s.user);
  const authReady = useAccountStore((s) => s.authReady);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<'draw' | 'upload'>('draw');

  // Tab 1: Draw Signature (Quadratic Bezier midpoint smoothing)
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const lastMidRef = useRef<{ x: number; y: number } | null>(null);
  const [inkColor, setInkColor] = useState('#0F172A');
  const [strokeWidth, setStrokeWidth] = useState(3.2);
  const [hasStroke, setHasStroke] = useState(false);

  // Tab 2: Upload + White Background Remover
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const sourceImageRef = useRef<HTMLImageElement | null>(null);
  const uploadRafRef = useRef<number | null>(null);
  const [uploadedName, setUploadedName] = useState('');
  const [threshold, setThreshold] = useState(215);
  const [softEdges, setSoftEdges] = useState(true);
  const [hasUploadedImg, setHasUploadedImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingBrandKit, setSavingBrandKit] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const tier = getEffectiveTier();
  const canSaveBrandKit = Boolean(
    authReady && user && user.emailVerified && (tier === 'pro' || tier === 'institution')
  );
  const isBusy = saving || savingBrandKit;

  // Full state reset on open and close
  useEffect(() => {
    if (uploadRafRef.current !== null) {
      cancelAnimationFrame(uploadRafRef.current);
      uploadRafRef.current = null;
    }
    drawingRef.current = false;
    lastPtRef.current = null;
    lastMidRef.current = null;
    setErrorMsg(null);
    setSaving(false);
    setSavingBrandKit(false);

    if (!open) {
      setTab('draw');
      setHasStroke(false);
      sourceImageRef.current = null;
      setHasUploadedImg(false);
      setUploadedName('');
      setThreshold(215);
      setSoftEdges(true);
      return;
    }

    const c = drawCanvasRef.current;
    if (c) {
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    }
    setHasStroke(false);
  }, [open]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isBusy) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;
    lastMidRef.current = pt;
    const ctx = drawCanvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, strokeWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      setHasStroke(true);
      setErrorMsg(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current || !lastMidRef.current) return;
    const ctx = drawCanvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    const mid = {
      x: (lastPtRef.current.x + pt.x) / 2,
      y: (lastPtRef.current.y + pt.y) / 2,
    };
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
    ctx.quadraticCurveTo(lastPtRef.current.x, lastPtRef.current.y, mid.x, mid.y);
    ctx.stroke();
    lastPtRef.current = pt;
    lastMidRef.current = mid;
    setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
    lastMidRef.current = null;
  };

  const clearDrawCanvas = () => {
    const c = drawCanvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasStroke(false);
    setErrorMsg(null);
  };

  // Render processed white-background-removed preview whenever threshold/image changes
  const renderProcessedUpload = useCallback(() => {
    const img = sourceImageRef.current;
    const canvas = previewCanvasRef.current;
    if (!img || !canvas) return;

    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const featherBand = softEdges ? 34 : 0;
    const lowCut = Math.max(0, threshold - featherBand);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a === 0) continue;

      // Hitung luminans + saturasi rendah (kertas putih/abu terang)
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;

      // Jangan hapus stempel berwarna terang (chroma tinggi) terlalu agresif
      const effectiveLum = lum - chroma * 0.35;

      if (effectiveLum >= threshold) {
        data[i + 3] = 0;
      } else if (featherBand > 0 && effectiveLum > lowCut) {
        const ratio = (threshold - effectiveLum) / featherBand;
        data[i + 3] = Math.round(a * Math.max(0, Math.min(1, ratio)));
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }, [softEdges, threshold]);

  useEffect(() => {
    if (tab === 'upload' && hasUploadedImg) {
      renderProcessedUpload();
    }
  }, [renderProcessedUpload, hasUploadedImg, tab]);

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isBusy) return;
    if (file.size > MAX_SIGNATURE_UPLOAD_BYTES) {
      const msg = 'Ukuran foto terlalu besar (maksimal 20 MB).';
      setErrorMsg(msg);
      toast(msg, 'error');
      return;
    }
    setErrorMsg(null);
    setUploadedName(file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Stempel / TTD');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      sourceImageRef.current = img;
      setHasUploadedImg(true);
      URL.revokeObjectURL(url);
      if (uploadRafRef.current !== null) cancelAnimationFrame(uploadRafRef.current);
      uploadRafRef.current = requestAnimationFrame(() => {
        uploadRafRef.current = null;
        renderProcessedUpload();
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      const msg = 'Gagal membaca file gambar. Pastikan format file PNG, JPG, atau WebP valid.';
      setErrorMsg(msg);
      toast(msg, 'error');
    };
    img.src = url;
  };

  /**
   * Memotong area transparan berlebih agar bounding box TTD/Stempel rapat dan mudah diatur di kanvas.
   */
  const trimTransparentCanvas = (source: HTMLCanvasElement): HTMLCanvasElement => {
    const ctx = source.getContext('2d', { willReadFrequently: true });
    if (!ctx) return source;
    const { width, height } = source;
    const pixels = ctx.getImageData(0, 0, width, height).data;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let found = false;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = pixels[(y * width + x) * 4 + 3];
        if (alpha > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          found = true;
        }
      }
    }

    if (!found) return source;
    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    const out = document.createElement('canvas');
    out.width = Math.max(1, sw);
    out.height = Math.max(1, sh);
    out.getContext('2d')?.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    return out;
  };

  const handleConfirm = async () => {
    if (isBusy) return;
    const rawCanvas = tab === 'draw' ? drawCanvasRef.current : previewCanvasRef.current;
    if (!rawCanvas) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const trimmed = trimTransparentCanvas(rawCanvas);
      const blob = await new Promise<Blob>((resolve, reject) => {
        trimmed.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Gagal menghasilkan PNG transparan.'))),
          'image/png'
        );
      });
      await onInsertPng(
        blob,
        trimmed.width,
        trimmed.height,
        tab === 'draw' ? 'Tanda Tangan Digital' : uploadedName || 'Stempel Transparan'
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memasang tanda tangan/stempel.';
      setErrorMsg(msg);
      toast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveToBrandKit = async () => {
    if (!user || !canSaveBrandKit || isBusy) return;
    const rawCanvas = tab === 'draw' ? drawCanvasRef.current : previewCanvasRef.current;
    if (!rawCanvas) return;
    setSavingBrandKit(true);
    setErrorMsg(null);
    try {
      const trimmed = trimTransparentCanvas(rawCanvas);
      // Scale down safely for Firestore Brand Kit asset (max 480px)
      const maxDim = 480;
      const ratio = Math.min(1, maxDim / Math.max(1, trimmed.width, trimmed.height));
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(trimmed.width * ratio));
      out.height = Math.max(1, Math.round(trimmed.height * ratio));
      out.getContext('2d')?.drawImage(trimmed, 0, 0, out.width, out.height);
      const dataUrl = out.toDataURL('image/png');

      const existing = await fetchMyBrandKit(user.uid);
      const now = new Date().toISOString();
      const label =
        tab === 'draw' ? 'Tanda Tangan Digital' : uploadedName || 'Stempel Transparan';
      const newAsset = {
        id: `ast_${Date.now().toString(36)}`,
        kind: (tab === 'draw' ? 'signature' : 'stamp') as 'signature' | 'stamp',
        label,
        dataUrl,
        createdAt: now,
      };
      await saveBrandKit({
        id: `kit_${user.uid}`,
        ownerUid: user.uid,
        orgName: existing?.orgName || user.displayName || 'Instansi Saya',
        primaryColor: existing?.primaryColor || '#4F46E5',
        secondaryColor: existing?.secondaryColor || '#0F172A',
        accentColor: existing?.accentColor || '#B48A3E',
        headingFont: existing?.headingFont || 'Playfair Display',
        bodyFont: existing?.bodyFont || 'Plus Jakarta Sans',
        assets: [newAsset, ...(existing?.assets || [])].slice(0, 20),
        updatedAt: now,
      });
      toast(`"${label}" berhasil disimpan ke Brand Kit Anda.`, 'success');
      onSavedToBrandKit?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan aset ke Brand Kit.';
      setErrorMsg(msg);
      toast(msg, 'error');
    } finally {
      setSavingBrandKit(false);
    }
  };

  const canConfirm = tab === 'draw' ? hasStroke : hasUploadedImg;

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={isBusy}
      title="Tanda Tangan Digital & Stempel Transparan"
      subtitle="Gambar tanda tangan langsung atau unggah foto tanda tangan/stempel untuk menghapus latar kertas putih secara otomatis."
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
          >
            Batal
          </button>
          {canSaveBrandKit && (
            <button
              type="button"
              disabled={!canConfirm || isBusy}
              onClick={handleSaveToBrandKit}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{savingBrandKit ? 'Menyimpan...' : 'Simpan ke Brand Kit'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!canConfirm || isBusy}
            onClick={handleConfirm}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Pasang ke Kanvas'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Sub-tab */}
        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-800">
          <button
            type="button"
            aria-pressed={tab === 'draw'}
            disabled={isBusy}
            onClick={() => {
              setTab('draw');
              setErrorMsg(null);
            }}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md transition-colors ${
              tab === 'draw'
                ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-900 dark:text-indigo-300'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            <span>Gambar Tanda Tangan</span>
          </button>
          <button
            type="button"
            aria-pressed={tab === 'upload'}
            disabled={isBusy}
            onClick={() => {
              setTab('upload');
              setErrorMsg(null);
            }}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md transition-colors ${
              tab === 'upload'
                ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-900 dark:text-indigo-300'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <Stamp className="h-3.5 w-3.5" />
            <span>Unggah &amp; Hapus Latar Putih</span>
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {tab === 'draw' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-zinc-500">Tinta:</span>
                {INK_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={inkColor === c.hex}
                    onClick={() => setInkColor(c.hex)}
                    title={c.label}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      inkColor === c.hex
                        ? 'scale-110 border-indigo-600'
                        : 'border-zinc-300 dark:border-zinc-600'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-zinc-500">Tebal:</span>
                <input
                  type="range"
                  aria-label="Ketebalan goresan tinta"
                  min={1.5}
                  max={7}
                  step={0.5}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-20 accent-indigo-600"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={clearDrawCanvas}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  <Eraser className="h-3 w-3" />
                  <span>Bersihkan</span>
                </button>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-zinc-300 bg-white dark:border-zinc-700">
              <canvas
                ref={drawCanvasRef}
                width={640}
                height={260}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="h-52 w-full cursor-crosshair touch-none"
              />
              {!hasStroke && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-zinc-400">
                  Goreskan tanda tangan Anda di area ini (mendukung mouse, stylus, &amp; layar sentuh)
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 font-semibold text-zinc-700 hover:border-indigo-500 hover:text-indigo-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Upload className="h-4 w-4" />
              <span>
                {hasUploadedImg
                  ? 'Ganti Foto Tanda Tangan / Stempel'
                  : 'Unggah Foto Tanda Tangan atau Stempel (JPG/PNG, maks 20 MB)'}
              </span>
            </button>

            {hasUploadedImg && (
              <>
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Sensitivitas Hapus Latar Putih
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      {threshold}
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Sensitivitas hapus latar putih"
                    min={130}
                    max={250}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                  <label className="flex cursor-pointer items-center justify-between pt-1">
                    <span className="text-[11px] text-zinc-500">
                      Haluskan tepi tinta (Anti-Aliasing)
                    </span>
                    <input
                      type="checkbox"
                      checked={softEdges}
                      onChange={(e) => setSoftEdges(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                  </label>
                </div>

                {/* Checkered transparency preview */}
                <div
                  className="flex min-h-44 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 p-3 dark:border-zinc-700"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #e4e4e7 25%, transparent 25%), linear-gradient(-45deg, #e4e4e7 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e4e4e7 75%), linear-gradient(-45deg, transparent 75%, #e4e4e7 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                    backgroundColor: '#ffffff',
                  }}
                >
                  <canvas
                    ref={previewCanvasRef}
                    className="max-h-48 max-w-full object-contain"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
