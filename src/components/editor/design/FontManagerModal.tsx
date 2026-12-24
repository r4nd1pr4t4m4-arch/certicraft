import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Trash2, Check, AlertTriangle, RefreshCw } from 'lucide-react';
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

const MAX_FONT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

export function FontManagerModal({
  open,
  onClose,
  selectedFamily,
  onSelectFamily,
}: FontManagerModalProps) {
  const toast = useUiStore((s) => s.toast);
  const bumpFontLibraryVersion = useUiStore((s) => s.bumpFontLibraryVersion);

  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [activeCategory, setActiveCategory] = useState<FontCategory | 'Kustom'>('Serif Formal');
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  const isBusy = uploading || Boolean(deletingId);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCustom = useCallback(async () => {
    setLoadError(null);
    try {
      const list = await hydrateAllCustomFonts();
      if (!mountedRef.current) return;
      setCustomFonts(list);
    } catch (err) {
      if (!mountedRef.current) return;
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat daftar font kustom dari browser.'
      );
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConfirmDeleteId(null);
      void loadCustom();
    } else {
      setConfirmDeleteId(null);
      setLoadError(null);
    }
  }, [open, loadCustom]);

  // Preload visible category Google Fonts on demand (safe when offline)
  useEffect(() => {
    if (!open || activeCategory === 'Kustom') return;
    const inCat = CURATED_GOOGLE_FONTS.filter((f) => f.category === activeCategory);
    inCat.forEach((f) => {
      void loadGoogleFontOnDemand(f.family).catch(() => {});
    });
  }, [open, activeCategory]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isBusy) return;
    if (file.size > MAX_FONT_FILE_BYTES) {
      toast('Ukuran file font terlalu besar (maksimal 15 MB).', 'error');
      return;
    }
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
    if (isBusy) return;
    setDeletingId(font.id);
    try {
      await storageRepo.deleteFont(font.id);
      unregisterCustomFontFace(font.familyName);
      setConfirmDeleteId(null);
      toast(`Font "${font.familyName}" dihapus dari browser.`, 'info');
      await loadCustom();
      bumpFontLibraryVersion();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus font kustom.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handlePick = async (family: string) => {
    if (isBusy) return;
    try {
      await loadGoogleFontOnDemand(family);
    } catch {
      // Tetap terapkan font meskipun offline / gagal mengunduh Google Font
    }
    onSelectFamily?.(family);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={isBusy}
      title="Pustaka Font Browser"
      subtitle="18 Google Fonts terkurasi (muat sesuai kebutuhan) + unggah font kustom .ttf/.otf lintas template."
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex items-center justify-end">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Tutup
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Upload custom font bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            Font <code className="font-mono">.ttf</code> / <code className="font-mono">.otf</code>{' '}
            tersimpan permanen di browser (maks 15 MB) &amp; otomatis ikut terkemas di file{' '}
            <code className="font-mono">.certpack</code>.
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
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
              aria-pressed={activeCategory === cat}
              onClick={() => setActiveCategory(cat)}
              className={`h-8 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ${
                activeCategory === cat
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {cat === 'Kustom' ? `Font Kustom (${customFonts.length})` : cat}
            </button>
          ))}
        </div>

        {loadError && activeCategory === 'Kustom' && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {loadError}
            </span>
            <button
              type="button"
              onClick={() => void loadCustom()}
              className="inline-flex shrink-0 items-center gap-1 font-semibold underline"
            >
              <RefreshCw className="h-3 w-3" />
              Coba Lagi
            </button>
          </div>
        )}

        {/* Font List */}
        {activeCategory === 'Kustom' ? (
          customFonts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-300 py-10 text-center text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              Belum ada font kustom terunggah. Klik &ldquo;Unggah .ttf / .otf&rdquo; di atas.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {customFonts.map((f) => {
                const isConfirming = confirmDeleteId === f.id;
                const isDeleting = deletingId === f.id;
                return (
                  <div
                    key={f.id}
                    className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handlePick(f.familyName)}
                      className="min-w-0 flex-1 text-left disabled:opacity-50"
                    >
                      <div
                        className="truncate text-lg text-zinc-900 dark:text-zinc-100"
                        style={{ fontFamily: `"${f.familyName}", sans-serif` }}
                      >
                        {f.familyName} — Piagam Penghargaan
                      </div>
                      <div className="truncate text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {f.fileName} · {formatBytes(f.sizeBytes)}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center justify-end gap-1.5">
                      {selectedFamily === f.familyName && !isConfirming && (
                        <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      )}
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteCustom(f)}
                            className="inline-flex h-8 items-center rounded-md bg-red-600 px-2.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Menghapus...' : 'Hapus'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(f.id)}
                          title="Hapus font kustom"
                          aria-label={`Hapus font ${f.familyName}`}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {CURATED_GOOGLE_FONTS.filter((f) => f.category === activeCategory).map((f) => (
              <button
                key={f.family}
                type="button"
                disabled={isBusy}
                onClick={() => handlePick(f.family)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:hover:bg-zinc-800/60"
              >
                <div className="min-w-0">
                  <div
                    className="truncate text-lg text-zinc-900 dark:text-zinc-100"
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
