import React, { useEffect, useRef, useState } from 'react';
import { Upload, Trash2, Check } from 'lucide-react';
import type { CustomFontRecord } from '@/src/types/template';
import {
  CURATED_GOOGLE_FONTS,
  loadGoogleFontOnDemand,
  type FontCategory,
} from '@/src/lib/fonts/curated-fonts';
import {
  hydrateAllCustomFonts,
  unregisterCustomFontFace,
  uploadCustomFontFile,
} from '@/src/lib/fonts/font-registry';
import { storageRepo, formatBytes } from '@/src/lib/storage';
import { useUiStore } from '@/src/store/useThemeStore';
import { Modal } from '@/src/components/ui/Modal';

interface FontManagerModalProps {
  open: boolean;
  onClose: () => void;
  selectedFamily?: string;
  onSelectFamily?: (family: string) => void;
}

const CATEGORIES: FontCategory[] = [
  'Serif Formal',
  'Sans Modern',
  'Script / Kaligrafi',
  'Klasik',
];

export function FontManagerModal({
  open,
  onClose,
  selectedFamily,
  onSelectFamily,
}: FontManagerModalProps) {
  const { toast, bumpFontLibraryVersion } = useUiStore();
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [activeCategory, setActiveCategory] = useState<FontCategory | 'Kustom'>('Serif Formal');
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadCustom = async () => {
    const list = await hydrateAllCustomFonts();
    setCustomFonts(list);
  };

  useEffect(() => {
    if (open) {
      loadCustom();
    }
  }, [open]);

  // Preload visible category Google Fonts on demand
  useEffect(() => {
    if (!open || activeCategory === 'Kustom') return;
    const inCat = CURATED_GOOGLE_FONTS.filter((f) => f.category === activeCategory);
    inCat.forEach((f) => {
      loadGoogleFontOnDemand(f.family);
    });
  }, [open, activeCategory]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const rec = await uploadCustomFontFile(file);
      toast(`Font "${rec.familyName}" tersimpan di Pustaka Browser.`, 'success');
      await loadCustom();
      bumpFontLibraryVersion();
      setActiveCategory('Kustom');
      onSelectFamily?.(rec.familyName);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunggah font', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteCustom = async (font: CustomFontRecord) => {
    await storageRepo.deleteFont(font.id);
    unregisterCustomFontFace(font.familyName);
    toast(`Font "${font.familyName}" dihapus dari browser.`, 'info');
    await loadCustom();
    bumpFontLibraryVersion();
  };

  const handlePick = async (family: string) => {
    await loadGoogleFontOnDemand(family);
    onSelectFamily?.(family);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pustaka Font Browser"
      subtitle="18 Google Fonts terkurasi (muat sesuai kebutuhan) + unggah font kustom .ttf/.otf lintas template."
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Upload custom font bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            Font <code className="font-mono">.ttf</code> / <code className="font-mono">.otf</code>{' '}
            tersimpan permanen di browser &amp; otomatis ikut terkemas di file{' '}
            <code className="font-mono">.certpack</code>.
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Memasang...' : 'Unggah .ttf / .otf'}</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".ttf,.otf"
            onChange={handleUpload}
            className="hidden"
          />
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
          {([...CATEGORIES, 'Kustom'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeCategory === cat
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {cat === 'Kustom' ? `Font Kustom (${customFonts.length})` : cat}
            </button>
          ))}
        </div>

        {/* Font List */}
        {activeCategory === 'Kustom' ? (
          customFonts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              Belum ada font kustom terunggah. Klik &ldquo;Unggah .ttf / .otf&rdquo; di atas.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {customFonts.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => handlePick(f.familyName)}
                    className="flex-1 text-left"
                  >
                    <div
                      className="text-lg text-zinc-900 dark:text-zinc-100"
                      style={{ fontFamily: `"${f.familyName}", sans-serif` }}
                    >
                      {f.familyName} — Piagam Penghargaan
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      {f.fileName} · {formatBytes(f.sizeBytes)}
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    {selectedFamily === f.familyName && (
                      <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteCustom(f)}
                      title="Hapus font kustom"
                      className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {CURATED_GOOGLE_FONTS.filter((f) => f.category === activeCategory).map((f) => (
              <button
                key={f.family}
                type="button"
                onClick={() => handlePick(f.family)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <div>
                  <div
                    className="text-lg text-zinc-900 dark:text-zinc-100"
                    style={{ fontFamily: `"${f.family}", serif` }}
                  >
                    {f.family} — Sertifikat Kompetensi
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{f.category}</div>
                </div>
                {selectedFamily === f.family && (
                  <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
