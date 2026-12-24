import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  Copy,
  Trash2,
  Lock,
  Unlock,
  PencilLine,
  Upload,
  Plus,
  Minus,
  Link2,
  Unlink2,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Search,
  X,
} from 'lucide-react';
import type {
  AssetRecord,
  CustomFontRecord,
  ImageElement,
  ImageFrameShape,
  QrElement,
  ShapeElement,
  TableElement,
  TextElement,
} from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { CURATED_GOOGLE_FONTS, loadGoogleFontOnDemand } from '@/src/lib/fonts/curated-fonts';
import { storageRepo } from '@/src/lib/storage';
import { optimizeUploadedImage } from '@/src/lib/canvas/image-optimizer';
import { normalizeVariableKey } from '@/src/lib/variables/parser';
import {
  ORNAMENT_CATEGORIES,
  VECTOR_ORNAMENTS,
  ornamentSvgToDataUrl,
  type OrnamentCategory,
} from '@/src/lib/frames/ornaments';
import { createId } from '@/src/lib/utils/id';

interface PropertyInspectorProps {
  onOpenFontManager: () => void;
}

const MAX_REPLACE_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB

export function PropertyInspector({ onOpenFontManager }: PropertyInspectorProps) {
  const template = useEditorStore((s) => s.template);
  const activePageIndex = useEditorStore((s) => s.activePageIndex);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const updateElement = useEditorStore((s) => s.updateElement);
  const deleteElements = useEditorStore((s) => s.deleteElements);
  const duplicateElements = useEditorStore((s) => s.duplicateElements);
  const alignSelected = useEditorStore((s) => s.alignSelected);
  const distributeSelected = useEditorStore((s) => s.distributeSelected);
  const setRichTextSheetElementId = useEditorStore((s) => s.setRichTextSheetElementId);

  const toast = useUiStore((s) => s.toast);
  const fontLibraryVersion = useUiStore((s) => s.fontLibraryVersion);

  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [photoVarDraft, setPhotoVarDraft] = useState('');
  const [replacingImg, setReplacingImg] = useState(false);
  const [ornamentCategory, setOrnamentCategory] = useState<'all' | OrnamentCategory>('all');
  const [ornamentQuery, setOrnamentQuery] = useState('');
  const replaceImgRef = useRef<HTMLInputElement>(null);

  const filteredOrnaments = useMemo(() => {
    const q = ornamentQuery.trim().toLowerCase();
    return VECTOR_ORNAMENTS.filter((orn) => {
      if (ornamentCategory !== 'all' && orn.category !== ornamentCategory) return false;
      if (!q) return true;
      return (
        orn.name.toLowerCase().includes(q) ||
        orn.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [ornamentCategory, ornamentQuery]);

  useEffect(() => {
    let active = true;
    storageRepo
      .listFonts()
      .then((list) => {
        if (active) setCustomFonts(list);
      })
      .catch(() => {
        if (active) setCustomFonts([]);
      });
    return () => {
      active = false;
    };
  }, [fontLibraryVersion]);

  const page = template?.pages[activePageIndex];
  const selectedElements = page ? page.elements.filter((e) => selectedIds.includes(e.id)) : [];
  const primarySingleEl = selectedElements.length === 1 ? selectedElements[0] : null;
  const primaryPhotoVarKey =
    primarySingleEl?.type === 'image' ? primarySingleEl.variableKey ?? '' : '';

  useEffect(() => {
    setPhotoVarDraft(primaryPhotoVarKey);
  }, [primarySingleEl?.id, primaryPhotoVarKey]);

  if (!template || !page) return null;

  if (selectedElements.length === 0) {
    return (
      <aside className="flex h-full w-full flex-col bg-white p-4 lg:w-80 lg:border-l lg:border-zinc-200 dark:bg-zinc-950 lg:dark:border-zinc-800">
        <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Inspektor Properti</h3>
        <div className="mt-8 rounded-xl border border-dashed border-zinc-200 p-5 text-center text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          Klik elemen di kanvas untuk mengatur posisi, tipografi, bingkai foto, tabel, atau QR Code.
          <div className="mt-3 text-[11px] text-zinc-400">
            Tips Desktop: Tahan <kbd className="rounded border px-1 font-mono">Shift</kbd> untuk
            multi-select &amp; perataan otomatis.
          </div>
        </div>
      </aside>
    );
  }

  // Multi-select view
  if (selectedElements.length > 1) {
    return (
      <aside className="flex h-full w-full flex-col gap-4 overflow-y-auto bg-white p-4 lg:w-80 lg:border-l lg:border-zinc-200 dark:bg-zinc-950 lg:dark:border-zinc-800">
        <div>
          <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {selectedElements.length} Elemen Terpilih
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            Gunakan alat perataan untuk menyelaraskan posisi objek terpilih.
          </p>
        </div>

        <AlignmentBar onAlign={alignSelected} />

        {selectedElements.length >= 3 && (
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Distribusi Jarak Merata
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (distributeSelected('horizontal')) {
                    toast('Elemen didistribusikan merata secara horizontal.', 'info');
                  }
                }}
                className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700 transition-colors hover:border-indigo-500 hover:bg-indigo-50/50 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-400"
              >
                <AlignHorizontalSpaceAround className="h-3.5 w-3.5" />
                <span>Horizontal</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (distributeSelected('vertical')) {
                    toast('Elemen didistribusikan merata secara vertikal.', 'info');
                  }
                }}
                className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-700 transition-colors hover:border-indigo-500 hover:bg-indigo-50/50 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-400"
              >
                <AlignVerticalSpaceAround className="h-3.5 w-3.5" />
                <span>Vertikal</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => duplicateElements(selectedIds)}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Duplikat</span>
          </button>
          <button
            type="button"
            onClick={() => deleteElements(selectedIds)}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Hapus</span>
          </button>
        </div>
      </aside>
    );
  }

  const el = selectedElements[0];

  const handleReplaceStaticImg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || el.type !== 'image' || replacingImg) return;
    if (file.size > MAX_REPLACE_IMAGE_BYTES) {
      toast('Ukuran file gambar terlalu besar (maksimal 25 MB).', 'error');
      return;
    }
    setReplacingImg(true);
    try {
      const opt = await optimizeUploadedImage(file, 2000);
      const assetId = createId();
      const asset: AssetRecord = {
        id: assetId,
        templateId: template.id,
        kind: 'image',
        mimeType: opt.mimeType,
        width: opt.width,
        height: opt.height,
        blob: opt.blob,
        sizeBytes: opt.blob.size,
        createdAt: new Date().toISOString(),
      };
      await storageRepo.saveAsset(asset);
      updateElement(el.id, { mode: 'static', assetId } as Partial<ImageElement>);
      toast('Gambar elemen berhasil diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengganti gambar', 'error');
    } finally {
      setReplacingImg(false);
    }
  };

  const handleApplyFrameShape = (shape: ImageFrameShape) => {
    if (el.type !== 'image') return;
    let nextH = el.height;
    if (shape === '3x4') nextH = Math.round((el.width * 4) / 3);
    else if (shape === 'square' || shape === 'circle') nextH = el.width;
    updateElement(el.id, { frameShape: shape, height: nextH } as Partial<ImageElement>);
  };

  const handleResizeTable = (nextRows: number, nextCols: number) => {
    if (el.type !== 'table') return;
    const rows = Math.max(1, Math.min(20, nextRows));
    const cols = Math.max(1, Math.min(10, nextCols));

    const cells: string[][] = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => el.cells[r]?.[c] ?? '')
    );
    const colWidths =
      cols === el.cols
        ? el.colWidths
        : Array.from({ length: cols }, () => Number((1 / cols).toFixed(3)));

    updateElement(el.id, { rows, cols, cells, colWidths } as Partial<TableElement>);
  };

  const existingVarKeys = Object.keys(template.variables).filter(
    (k) => template.variables[k]?.type !== 'image'
  );

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto bg-white lg:w-80 lg:border-l lg:border-zinc-200 dark:bg-zinc-950 lg:dark:border-zinc-800">
      <div className="space-y-4 p-4">
        {/* Header: Name + Quick Actions */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label="Nama elemen"
            maxLength={80}
            value={el.name}
            onChange={(e) => updateElement(el.id, { name: e.target.value })}
            className="h-8 min-w-0 flex-1 rounded-md border border-zinc-200 bg-transparent px-2 text-xs font-semibold text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:text-zinc-100"
          />
          <button
            type="button"
            aria-pressed={Boolean(el.locked)}
            aria-label={el.locked ? 'Buka Kunci Elemen' : 'Kunci Elemen'}
            onClick={() => updateElement(el.id, { locked: !el.locked })}
            title={el.locked ? 'Buka Kunci' : 'Kunci Elemen'}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
              el.locked
                ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800'
            }`}
          >
            {el.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            aria-label="Duplikat elemen"
            onClick={() => duplicateElements([el.id])}
            title="Duplikat (Ctrl+D)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Hapus elemen"
            onClick={() => deleteElements([el.id])}
            title="Hapus"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-zinc-800 dark:hover:bg-red-950/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Alignment against canvas */}
        <AlignmentBar onAlign={alignSelected} />

        {/* Geometry X / Y / W / H / Aspect Lock / Rotasi / Opasitas */}
        <div className="space-y-2 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">
          <div className="grid grid-cols-2 gap-2">
            <NumField label="X" value={el.x} onChange={(v) => updateElement(el.id, { x: v })} />
            <NumField label="Y" value={el.y} onChange={(v) => updateElement(el.id, { y: v })} />
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
            <NumField
              label="Lebar"
              value={el.width}
              min={16}
              onChange={(v) => {
                if (el.keepAspectRatio && el.width > 0 && el.height > 0) {
                  const ratio = el.height / el.width;
                  updateElement(el.id, {
                    width: v,
                    height: Math.max(4, Math.round(v * ratio)),
                  });
                } else {
                  updateElement(el.id, { width: v });
                }
              }}
            />
            <button
              type="button"
              aria-pressed={Boolean(el.keepAspectRatio)}
              onClick={() =>
                updateElement(el.id, { keepAspectRatio: !el.keepAspectRatio })
              }
              title={
                el.keepAspectRatio
                  ? 'Rasio aspek terkunci (klik untuk lepas)'
                  : 'Kunci rasio aspek saat ubah ukuran'
              }
              aria-label="Kunci rasio aspek"
              className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                el.keepAspectRatio
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                  : 'border-zinc-200 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {el.keepAspectRatio ? (
                <Link2 className="h-3.5 w-3.5" />
              ) : (
                <Unlink2 className="h-3.5 w-3.5" />
              )}
            </button>
            <NumField
              label="Tinggi"
              value={el.height}
              min={4}
              onChange={(v) => {
                if (el.keepAspectRatio && el.width > 0 && el.height > 0) {
                  const ratio = el.width / el.height;
                  updateElement(el.id, {
                    height: v,
                    width: Math.max(16, Math.round(v * ratio)),
                  });
                } else {
                  updateElement(el.id, { height: v });
                }
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <NumField
              label="Rotasi (°)"
              value={el.rotation}
              min={-360}
              max={360}
              onChange={(v) => updateElement(el.id, { rotation: v })}
            />
            <label className="flex flex-col gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Opasitas ({Math.round(el.opacity * 100)}%)</span>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={el.opacity}
                onChange={(e) => updateElement(el.id, { opacity: Number(e.target.value) })}
                className="mt-1.5 accent-indigo-600"
              />
            </label>
          </div>
        </div>

        {/* === 1. TEXT ELEMENT CONTROLS === */}
        {el.type === 'text' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setRichTextSheetElementId(el.id)}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <PencilLine className="h-4 w-4" />
              <span>Edit Teks &amp; Gaya Mixed-Style</span>
            </button>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Jenis Font
                </label>
                <button
                  type="button"
                  onClick={onOpenFontManager}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  + Font Kustom
                </button>
              </div>
              <select
                value={el.fontFamily}
                onChange={async (e) => {
                  const fam = e.target.value;
                  try {
                    await loadGoogleFontOnDemand(fam);
                  } catch {
                    // Tetap terapkan font meskipun offline / gagal mengunduh Google Font
                  }
                  updateElement(el.id, { fontFamily: fam } as Partial<TextElement>);
                }}
                className="mt-1 h-9 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {customFonts.length > 0 && (
                  <optgroup label="Font Kustom Browser">
                    {customFonts.map((f) => (
                      <option key={f.id} value={f.familyName}>
                        {f.familyName}
                      </option>
                    ))}
                  </optgroup>
                )}
                {(['Serif Formal', 'Sans Modern', 'Script / Kaligrafi', 'Klasik'] as const).map(
                  (cat) => (
                    <optgroup key={cat} label={cat}>
                      {CURATED_GOOGLE_FONTS.filter((f) => f.category === cat).map((f) => (
                        <option key={f.family} value={f.family}>
                          {f.family}
                        </option>
                      ))}
                    </optgroup>
                  )
                )}
              </select>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Perataan Paragraf
              </span>
              <div className="mt-1 grid grid-cols-4 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                {(
                  [
                    ['left', AlignLeft],
                    ['center', AlignCenter],
                    ['right', AlignRight],
                    ['justify', AlignJustify],
                  ] as const
                ).map(([align, Icon]) => (
                  <button
                    key={align}
                    type="button"
                    onClick={() => updateElement(el.id, { textAlign: align } as Partial<TextElement>)}
                    className={`flex h-7 items-center justify-center rounded-md ${
                      el.textAlign === align
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-800 dark:text-indigo-400'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Line-Height</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.8}
                  max={3}
                  value={el.lineHeight}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) {
                      updateElement(el.id, {
                        lineHeight: Math.max(0.8, Math.min(3, n)),
                      } as Partial<TextElement>);
                    }
                  }}
                  className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-xs font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Letter-Spacing</span>
                <input
                  type="number"
                  step={10}
                  min={-100}
                  max={600}
                  value={el.letterSpacing}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) {
                      updateElement(el.id, {
                        letterSpacing: Math.max(-100, Math.min(600, n)),
                      } as Partial<TextElement>);
                    }
                  }}
                  className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-xs font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Perilaku Teks Panjang (Overflow)
              </span>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateElement(el.id, { overflow: 'shrink' } as Partial<TextElement>)}
                  className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                    el.overflow === 'shrink'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  <div className="font-semibold">Auto-Shrink</div>
                  <div className="opacity-75">Mengecil proporsional (min 6pt)</div>
                </button>
                <button
                  type="button"
                  onClick={() => updateElement(el.id, { overflow: 'wrap' } as Partial<TextElement>)}
                  className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                    el.overflow === 'wrap'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  <div className="font-semibold">Auto-Wrap</div>
                  <div className="opacity-75">Turun baris otomatis</div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* === 2. IMAGE ELEMENT CONTROLS === */}
        {el.type === 'image' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <div>
              <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Mode Gambar
              </span>
              <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-xs font-medium dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => updateElement(el.id, { mode: 'static' } as Partial<ImageElement>)}
                  className={`h-7 rounded-md ${
                    el.mode === 'static'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500'
                  }`}
                >
                  Statis
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateElement(el.id, {
                      mode: 'dynamic',
                      variableKey: el.variableKey || 'foto_peserta',
                    } as Partial<ImageElement>)
                  }
                  className={`h-7 rounded-md ${
                    el.mode === 'dynamic'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500'
                  }`}
                >
                  Foto Dinamis
                </button>
              </div>
            </div>

            {el.mode === 'static' ? (
              <div>
                <button
                  type="button"
                  onClick={() => replaceImgRef.current?.click()}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Ganti File Gambar</span>
                </button>
                <input
                  ref={replaceImgRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleReplaceStaticImg}
                  className="hidden"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Nama Variabel Foto (kolom Excel)
                </label>
                <input
                  type="text"
                  value={photoVarDraft}
                  placeholder="foto_peserta"
                  onChange={(e) => setPhotoVarDraft(e.target.value)}
                  onBlur={() => {
                    const normalized = normalizeVariableKey(photoVarDraft) || 'foto_peserta';
                    setPhotoVarDraft(normalized);
                    if (normalized !== el.variableKey) {
                      updateElement(el.id, { variableKey: normalized } as Partial<ImageElement>);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="mt-1 h-8 w-full rounded-md border border-zinc-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
            )}

            <div>
              <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Bentuk Bingkai (Auto-Crop Tengah)
              </span>
              <div className="mt-1 grid grid-cols-4 gap-1">
                {(
                  [
                    ['3x4', '3×4'],
                    ['square', '1:1'],
                    ['circle', 'Bulat'],
                    ['free', 'Bebas'],
                  ] as const
                ).map(([shape, label]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => handleApplyFrameShape(shape)}
                    className={`h-8 rounded-md border text-[11px] font-medium ${
                      el.frameShape === shape
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {el.mode === 'dynamic' && (
              <div>
                <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Saat Foto Kosong / Hilang
                </span>
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, { emptyBehavior: 'outline' } as Partial<ImageElement>)
                    }
                    className={`rounded-md border px-2 py-1.5 text-[11px] font-medium ${
                      el.emptyBehavior === 'outline'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    Cetak Garis Bingkai
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, { emptyBehavior: 'hide' } as Partial<ImageElement>)
                    }
                    className={`rounded-md border px-2 py-1.5 text-[11px] font-medium ${
                      el.emptyBehavior === 'hide'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    Sembunyikan
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
                <span>Warna Bingkai</span>
                <input
                  type="color"
                  value={el.borderColor}
                  onChange={(e) =>
                    updateElement(el.id, { borderColor: e.target.value } as Partial<ImageElement>)
                  }
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                />
              </label>
              <NumField
                label="Tebal Garis"
                value={el.borderWidth}
                min={0}
                max={20}
                onChange={(v) => updateElement(el.id, { borderWidth: v } as Partial<ImageElement>)}
              />
            </div>
          </div>
        )}

        {/* === 3. QR CODE CONTROLS === */}
        {el.type === 'qr' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Isi QR Code (Mendukung {'{{variabel}}'})
              </label>
              <textarea
                rows={3}
                value={el.content}
                onChange={(e) =>
                  updateElement(el.id, { content: e.target.value } as Partial<QrElement>)
                }
                className="mt-1 w-full rounded-md border border-zinc-200 bg-white p-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
              <div className="mt-2 rounded-lg border border-indigo-200/70 bg-indigo-50/50 p-2 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                  Verifikasi QR Resmi myCertiCraft
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, {
                        content: '{{url_verifikasi}}',
                      } as Partial<QrElement>)
                    }
                    className="rounded border border-indigo-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-zinc-900 dark:text-indigo-300"
                  >
                    Pakai {'{{url_verifikasi}}'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, {
                        content: '{{kode_verifikasi}}',
                      } as Partial<QrElement>)
                    }
                    className="rounded border border-indigo-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-zinc-900 dark:text-indigo-300"
                  >
                    Pakai {'{{kode_verifikasi}}'}
                  </button>
                </div>
              </div>
              {existingVarKeys.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {existingVarKeys.slice(0, 6).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        updateElement(el.id, {
                          content: `${el.content}{{${k}}}`,
                        } as Partial<QrElement>)
                      }
                      className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      +{`{{${k}}}`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
                <span>Warna QR</span>
                <input
                  type="color"
                  value={el.fgColor}
                  onChange={(e) =>
                    updateElement(el.id, { fgColor: e.target.value } as Partial<QrElement>)
                  }
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                />
              </label>
              <div className="flex flex-col gap-1 text-[11px] text-zinc-500">
                <span>Latar QR</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, { bgColor: '#FFFFFF' } as Partial<QrElement>)
                    }
                    className={`h-8 flex-1 rounded border text-[11px] font-medium ${
                      el.bgColor !== 'transparent'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    Putih
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateElement(el.id, { bgColor: 'transparent' } as Partial<QrElement>)
                    }
                    className={`h-8 flex-1 rounded border text-[11px] font-medium ${
                      el.bgColor === 'transparent'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    Transparan
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* === 4. TABLE ELEMENT CONTROLS === */}
        {el.type === 'table' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">Baris</div>
                <div className="mt-1 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleResizeTable(el.rows - 1, el.cols)}
                    className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="font-mono text-xs font-semibold tabular-nums">{el.rows}</span>
                  <button
                    type="button"
                    onClick={() => handleResizeTable(el.rows + 1, el.cols)}
                    className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">Kolom</div>
                <div className="mt-1 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleResizeTable(el.rows, el.cols - 1)}
                    className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="font-mono text-xs font-semibold tabular-nums">{el.cols}</span>
                  <button
                    type="button"
                    onClick={() => handleResizeTable(el.rows, el.cols + 1)}
                    className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 dark:border-zinc-700"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
              <span>Baris Pertama sebagai Header</span>
              <input
                type="checkbox"
                checked={el.hasHeader}
                onChange={(e) =>
                  updateElement(el.id, { hasHeader: e.target.checked } as Partial<TableElement>)
                }
                className="accent-indigo-600"
              />
            </label>

            {/* Mode Tabel Dinamis / Transkrip JP */}
            <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                Mode Isi Tabel
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-zinc-200/70 p-0.5 text-[11px] dark:bg-zinc-900">
                {(
                  [
                    ['static', 'Statis'],
                    ['transcript', 'Transkrip / JP'],
                  ] as const
                ).map(([mode, label]) => {
                  const active = (el.dynamicMode || 'static') === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        updateElement(el.id, {
                          dynamicMode: mode,
                          dataKey: mode === 'transcript' ? el.dataKey || 'transkrip' : el.dataKey,
                          showTotalRow: mode === 'transcript' ? el.showTotalRow ?? true : el.showTotalRow,
                          totalLabel: mode === 'transcript' ? el.totalLabel || 'Total JP' : el.totalLabel,
                          totalColIndex:
                            mode === 'transcript'
                              ? el.totalColIndex ?? Math.min(1, Math.max(0, el.cols - 1))
                              : el.totalColIndex,
                        } as Partial<TableElement>)
                      }
                      className={`h-7 rounded font-semibold transition-colors ${
                        active
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {el.dynamicMode === 'transcript' && (
                <div className="space-y-2 pt-1 text-[11px]">
                  <label className="block space-y-1">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      Variabel Sumber (1 kolom Excel/Sheets)
                    </span>
                    <input
                      type="text"
                      value={el.dataKey || ''}
                      onChange={(e) =>
                        updateElement(el.id, {
                          dataKey: e.target.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase(),
                        } as Partial<TableElement>)
                      }
                      placeholder="transkrip"
                      className="h-8 w-full rounded border border-zinc-200 bg-white px-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </label>
                  <p className="text-[10px] leading-snug text-zinc-500">
                    Format: <span className="font-mono">Materi|2|A; Praktik|4|A</span> atau JSON
                    array.
                  </p>
                  <label className="flex items-center justify-between text-zinc-700 dark:text-zinc-300">
                    <span>Tampilkan Baris Total Otomatis</span>
                    <input
                      type="checkbox"
                      checked={Boolean(el.showTotalRow)}
                      onChange={(e) =>
                        updateElement(el.id, {
                          showTotalRow: e.target.checked,
                        } as Partial<TableElement>)
                      }
                      className="accent-indigo-600"
                    />
                  </label>
                  {el.showTotalRow && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-zinc-500">Label Total</span>
                        <input
                          type="text"
                          value={el.totalLabel || 'Total JP'}
                          onChange={(e) =>
                            updateElement(el.id, {
                              totalLabel: e.target.value,
                            } as Partial<TableElement>)
                          }
                          className="h-7 w-full rounded border border-zinc-200 bg-white px-2 text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-zinc-500">Kolom Dijumlah</span>
                        <select
                          value={el.totalColIndex ?? Math.min(1, Math.max(0, el.cols - 1))}
                          onChange={(e) =>
                            updateElement(el.id, {
                              totalColIndex: Number(e.target.value),
                            } as Partial<TableElement>)
                          }
                          className="h-7 w-full rounded border border-zinc-200 bg-white px-1.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                        >
                          {Array.from({ length: el.cols }, (_, idx) => (
                            <option key={idx} value={idx}>
                              Kolom {idx + 1}
                              {el.hasHeader && el.cells[0]?.[idx] ? ` (${el.cells[0][idx]})` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-500">
              <label className="flex flex-col gap-1">
                <span>Latar Header</span>
                <input
                  type="color"
                  value={el.headerBg}
                  onChange={(e) =>
                    updateElement(el.id, { headerBg: e.target.value } as Partial<TableElement>)
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Teks Header</span>
                <input
                  type="color"
                  value={el.headerTextColor}
                  onChange={(e) =>
                    updateElement(el.id, { headerTextColor: e.target.value } as Partial<TableElement>)
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Garis Tepi</span>
                <input
                  type="color"
                  value={el.borderColor}
                  onChange={(e) =>
                    updateElement(el.id, { borderColor: e.target.value } as Partial<TableElement>)
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Teks Isi</span>
                <input
                  type="color"
                  value={el.textColor}
                  onChange={(e) =>
                    updateElement(el.id, { textColor: e.target.value } as Partial<TableElement>)
                  }
                  className="h-7 w-full cursor-pointer rounded border border-zinc-200"
                />
              </label>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                Perataan Teks Sel
              </span>
              <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                {(
                  [
                    ['left', AlignLeft, 'Rata Kiri'],
                    ['center', AlignCenter, 'Rata Tengah'],
                    ['right', AlignRight, 'Rata Kanan'],
                  ] as const
                ).map(([align, Icon, label]) => (
                  <button
                    key={align}
                    type="button"
                    title={label}
                    onClick={() => updateElement(el.id, { textAlign: align } as Partial<TableElement>)}
                    className={`flex h-7 items-center justify-center rounded-md ${
                      el.textAlign === align
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-800 dark:text-indigo-400'
                        : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Ukuran Font"
                value={el.fontSize}
                min={8}
                max={40}
                onChange={(v) => updateElement(el.id, { fontSize: v } as Partial<TableElement>)}
              />
              <div>
                <span className="block text-[11px] text-zinc-500">Overflow Sel</span>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  {(['shrink', 'wrap'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        updateElement(el.id, { cellOverflow: mode } as Partial<TableElement>)
                      }
                      className={`h-8 rounded border text-[11px] font-medium ${
                        el.cellOverflow === mode
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40'
                          : 'border-zinc-200 text-zinc-600 dark:border-zinc-700'
                      }`}
                    >
                      {mode === 'shrink' ? 'Shrink' : 'Wrap'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Lebar Kolom Proporsional */}
            <div>
              <span className="block text-[11px] font-medium text-zinc-500">
                Proporsi Lebar Kolom (%)
              </span>
              <div className="mt-1 grid grid-cols-4 gap-1">
                {el.colWidths.map((w, idx) => (
                  <input
                    key={idx}
                    type="number"
                    min={5}
                    max={90}
                    value={Math.round(w * 100)}
                    onChange={(e) => {
                      const next = [...el.colWidths];
                      next[idx] = Math.max(0.05, Number(e.target.value) / 100);
                      updateElement(el.id, { colWidths: next } as Partial<TableElement>);
                    }}
                    title={`Lebar Kolom ${idx + 1}`}
                    className="h-7 rounded border border-zinc-200 bg-white px-1.5 text-center font-mono text-[11px] tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                ))}
              </div>
            </div>

            {/* Editor Isi Sel Tabel */}
            <div>
              <span className="block text-[11px] font-medium text-zinc-500">
                Isi Sel Tabel (Mendukung {'{{variabel}}'})
              </span>
              <div className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                {el.cells.map((row, rIdx) => (
                  <div key={rIdx} className="space-y-1">
                    <div className="text-[10px] font-semibold text-zinc-400">
                      {el.hasHeader && rIdx === 0 ? 'Header' : `Baris ${rIdx + 1}`}
                    </div>
                    <div
                      className="grid gap-1"
                      style={{ gridTemplateColumns: `repeat(${el.cols}, minmax(0, 1fr))` }}
                    >
                      {row.map((cell, cIdx) => (
                        <input
                          key={cIdx}
                          type="text"
                          value={cell}
                          onChange={(e) => {
                            const nextCells = el.cells.map((r, ri) =>
                              ri === rIdx
                                ? r.map((c, ci) => (ci === cIdx ? e.target.value : c))
                                : r
                            );
                            updateElement(el.id, { cells: nextCells } as Partial<TableElement>);
                          }}
                          className="h-7 w-full rounded border border-zinc-200 bg-white px-1.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* === 5. SHAPE CONTROLS === */}
        {el.type === 'shape' && el.shapeType === 'ornament' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
              <span>Warna Ornamen Vektor</span>
              <input
                type="color"
                value={el.fill === 'transparent' ? '#B48A3E' : el.fill}
                onChange={(e) =>
                  updateElement(el.id, {
                    fill: e.target.value,
                    stroke: e.target.value,
                  } as Partial<ShapeElement>)
                }
                className="h-9 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
              />
            </label>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Ganti Motif Ornamen
                </span>
                <span className="text-[10px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {filteredOrnaments.length} / {VECTOR_ORNAMENTS.length}
                </span>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={ornamentQuery}
                  onChange={(e) => setOrnamentQuery(e.target.value)}
                  placeholder="Cari motif..."
                  aria-label="Cari motif ornamen"
                  className="h-8 w-full rounded-lg border border-zinc-200 bg-white pr-7 pl-7 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                />
                {ornamentQuery && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian motif"
                    onClick={() => setOrnamentQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                {ORNAMENT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setOrnamentCategory(cat.id)}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                      ornamentCategory === cat.id
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {filteredOrnaments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 px-3 py-5 text-center text-[11px] text-zinc-500 dark:border-zinc-800">
                  <p>Tidak ada motif cocok.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setOrnamentCategory('all');
                      setOrnamentQuery('');
                    }}
                    className="mt-1.5 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Reset Pencarian
                  </button>
                </div>
              ) : (
                <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1">
                  {filteredOrnaments.map((orn) => (
                    <button
                      key={orn.id}
                      type="button"
                      title={orn.name}
                      onClick={() =>
                        updateElement(el.id, {
                          ornamentId: orn.id,
                          name: orn.name,
                        } as Partial<ShapeElement>)
                      }
                      className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition-colors ${
                        el.ornamentId === orn.id
                          ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                          : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex h-7 w-full items-center justify-center rounded bg-zinc-50/80 p-0.5 dark:bg-zinc-100/95">
                        <img
                          src={ornamentSvgToDataUrl(orn.id, el.fill || orn.defaultColor)}
                          alt={orn.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <span className="line-clamp-1 text-[10px]">{orn.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {el.type === 'shape' && el.shapeType !== 'ornament' && (
          <div className="space-y-3 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            <div className="grid grid-cols-2 gap-2">
              {el.shapeType !== 'line' && (
                <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
                  <span>Warna Isi</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="color"
                      value={el.fill === 'transparent' ? '#FFFFFF' : el.fill}
                      onChange={(e) =>
                        updateElement(el.id, { fill: e.target.value } as Partial<ShapeElement>)
                      }
                      className="h-8 flex-1 cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateElement(el.id, {
                          fill: el.fill === 'transparent' ? '#EEF2FF' : 'transparent',
                        } as Partial<ShapeElement>)
                      }
                      className="h-8 rounded border border-zinc-200 px-1.5 text-[10px] dark:border-zinc-700"
                    >
                      {el.fill === 'transparent' ? 'Isi' : 'Kosong'}
                    </button>
                  </div>
                </label>
              )}

              <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
                <span>Warna Garis</span>
                <input
                  type="color"
                  value={el.stroke}
                  onChange={(e) =>
                    updateElement(el.id, { stroke: e.target.value } as Partial<ShapeElement>)
                  }
                  className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                />
              </label>

              <NumField
                label="Ketebalan Garis"
                value={el.strokeWidth}
                min={0}
                max={30}
                onChange={(v) => updateElement(el.id, { strokeWidth: v } as Partial<ShapeElement>)}
              />

              {el.shapeType === 'rect' && (
                <NumField
                  label="Sudut Melengkung"
                  value={el.borderRadius}
                  min={0}
                  max={200}
                  onChange={(v) =>
                    updateElement(el.id, { borderRadius: v } as Partial<ShapeElement>)
                  }
                />
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function AlignmentBar({
  onAlign,
}: {
  onAlign: (a: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom') => void;
}) {
  const buttons = [
    { id: 'left' as const, icon: AlignStartVertical, label: 'Rata Kiri' },
    { id: 'center-h' as const, icon: AlignCenterVertical, label: 'Tengah Horizontal' },
    { id: 'right' as const, icon: AlignEndVertical, label: 'Rata Kanan' },
    { id: 'top' as const, icon: AlignStartHorizontal, label: 'Rata Atas' },
    { id: 'center-v' as const, icon: AlignCenterHorizontal, label: 'Tengah Vertikal' },
    { id: 'bottom' as const, icon: AlignEndHorizontal, label: 'Rata Bawah' },
  ];

  return (
    <div className="grid grid-cols-6 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
      {buttons.map((b) => {
        const Icon = b.icon;
        return (
          <button
            key={b.id}
            type="button"
            title={b.label}
            aria-label={b.label}
            onClick={() => onAlign(b.id)}
            className="flex h-7 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}

function NumField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={Math.round(value)}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (!Number.isFinite(n)) return;
          let clamped = n;
          if (min !== undefined) clamped = Math.max(min, clamped);
          if (max !== undefined) clamped = Math.min(max, clamped);
          onChange(clamped);
        }}
        className="h-8 rounded-md border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
      />
    </label>
  );
}
