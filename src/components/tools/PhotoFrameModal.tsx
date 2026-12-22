import { useEffect, useState } from 'react';
import { Modal } from '@/src/components/ui/Modal';
import { DEFAULT_FRAME_CONFIG } from '@/src/lib/photo-layout/presets';
import type { PhotoFrameConfig, PhotoFrameMode, PhotoItem } from '@/src/lib/photo-layout/types';

interface PhotoFrameModalProps {
  item: PhotoItem | null;
  onClose: () => void;
  onApply: (itemId: string, frame: PhotoFrameConfig | undefined) => void;
}

export function PhotoFrameModal({ item, onClose, onApply }: PhotoFrameModalProps) {
  const [mode, setMode] = useState<PhotoFrameMode>('outset');
  const [sameAllSides, setSameAllSides] = useState(true);
  const [topMm, setTopMm] = useState(1);
  const [rightMm, setRightMm] = useState(1);
  const [bottomMm, setBottomMm] = useState(1);
  const [leftMm, setLeftMm] = useState(1);

  useEffect(() => {
    if (!item) return;
    const base = item.frame ?? DEFAULT_FRAME_CONFIG;
    setMode(base.mode === 'inset' ? 'inset' : 'outset');
    setSameAllSides(Boolean(base.sameAllSides));
    setTopMm(Number(base.topMm) || 0);
    setRightMm(Number(base.rightMm) || 0);
    setBottomMm(Number(base.bottomMm) || 0);
    setLeftMm(Number(base.leftMm) || 0);
  }, [item]);

  if (!item) return null;

  const t = Math.max(0, Math.min(30, Number(topMm) || 0));
  const r = sameAllSides ? t : Math.max(0, Math.min(30, Number(rightMm) || 0));
  const b = sameAllSides ? t : Math.max(0, Math.min(30, Number(bottomMm) || 0));
  const l = sameAllSides ? t : Math.max(0, Math.min(30, Number(leftMm) || 0));

  const outerW = mode === 'outset' ? item.widthMm + l + r : item.widthMm;
  const outerH = mode === 'outset' ? item.heightMm + t + b : item.heightMm;
  const previewSrc =
    item.groupMode === 'different' && item.variants?.[0]?.srcDataUrl
      ? item.variants[0].srcDataUrl
      : item.srcDataUrl;

  const scale = 96 / Math.max(10, Math.max(outerW, outerH));
  const previewBoxW = Math.round(outerW * scale);
  const previewBoxH = Math.round(outerH * scale);

  const handleApply = () => {
    if (t <= 0 && r <= 0 && b <= 0 && l <= 0) {
      onApply(item.id, undefined);
    } else {
      onApply(item.id, {
        mode,
        sameAllSides,
        topMm: t,
        rightMm: r,
        bottomMm: b,
        leftMm: l,
      });
    }
    onClose();
  };

  return (
    <Modal
      open={Boolean(item)}
      onClose={onClose}
      title="Bingkai (mm)"
      subtitle="Atur bingkai putih di luar atau di dalam ukuran foto."
      maxWidthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              onApply(item.id, undefined);
              onClose();
            }}
            className="mr-auto h-9 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Hapus Bingkai
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Terapkan
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Outset / Inset Segmented Toggle */}
        <div
          role="group"
          aria-label="Mode bingkai"
          className="grid grid-cols-2 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700"
        >
          {(
            [
              { id: 'outset', label: 'Luar (Outset)' },
              { id: 'inset', label: 'Dalam (Inset)' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`h-9 text-xs font-semibold transition-colors ${
                mode === opt.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-zinc-600 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={sameAllSides}
            onChange={(e) => {
              const checked = e.target.checked;
              setSameAllSides(checked);
              if (checked) {
                setRightMm(topMm);
                setBottomMm(topMm);
                setLeftMm(topMm);
              }
            }}
            className="h-4 w-4 rounded accent-indigo-600"
          />
          <span>Sama di semua sisi</span>
        </label>

        {sameAllSides ? (
          <div className="flex items-center gap-3">
            <label
              htmlFor="frame-size-uniform"
              className="text-xs font-medium text-zinc-600 dark:text-zinc-400"
            >
              Ukuran bingkai
            </label>
            <input
              id="frame-size-uniform"
              type="number"
              min={0}
              max={30}
              step={0.5}
              value={topMm}
              onChange={(e) => {
                const v = Number(e.target.value);
                setTopMm(v);
                setRightMm(v);
                setBottomMm(v);
                setLeftMm(v);
              }}
              className="h-9 w-24 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-sm tabular-nums text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <span className="text-xs text-zinc-500">mm</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                { label: 'Atas', val: topMm, set: setTopMm },
                { label: 'Bawah', val: bottomMm, set: setBottomMm },
                { label: 'Kiri', val: leftMm, set: setLeftMm },
                { label: 'Kanan', val: rightMm, set: setRightMm },
              ] as const
            ).map((side) => (
              <div key={side.label} className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  {side.label}
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={side.val}
                    onChange={(e) => side.set(Number(e.target.value))}
                    className="h-8 w-20 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <span className="text-[11px] text-zinc-400">mm</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Compact Live White Frame Preview */}
        <div className="flex items-center gap-4 rounded-lg border border-zinc-200 bg-zinc-100/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/70">
          <div
            className="flex shrink-0 items-center justify-center bg-white shadow-sm ring-1 ring-black/15"
            style={{
              width: previewBoxW,
              height: previewBoxH,
              paddingTop: Math.min(previewBoxH * 0.4, t * scale),
              paddingRight: Math.min(previewBoxW * 0.4, r * scale),
              paddingBottom: Math.min(previewBoxH * 0.4, b * scale),
              paddingLeft: Math.min(previewBoxW * 0.4, l * scale),
            }}
          >
            {previewSrc ? (
              <img
                src={previewSrc}
                alt="Pratinjau bingkai"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-zinc-300" />
            )}
          </div>
          <div className="min-w-0 space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              Ukuran potong akhir:{' '}
              <span className="font-mono tabular-nums">
                {outerW.toFixed(1)} × {outerH.toFixed(1)} mm
              </span>
            </p>
            <p className="leading-relaxed">
              {mode === 'outset'
                ? 'Bingkai putih ditambahkan di sekeliling luar foto sehingga area gambar tetap utuh.'
                : 'Ukuran potong tetap pas; bingkai putih mengambil tepi bagian dalam foto.'}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
