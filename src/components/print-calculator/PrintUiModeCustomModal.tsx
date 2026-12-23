import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  KeyRound,
  Loader2,
  Lock,
  Save,
  Search,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import {
  ALL_PRINT_UI_CONTROL_KEYS,
  FULL_UI_VISIBILITY,
  PRINT_UI_CONTROL_CATEGORIES,
  PRINT_UI_CONTROL_DEFINITIONS,
  SIMPLE_UI_VISIBILITY,
  type PrintUiControlCategoryId,
} from '@/src/lib/print-calculator/ui-mode';
import type {
  PrintUiControlKey,
  PrintUiModeConfig,
  PrintUiVisibilityMap,
} from '@/src/lib/print-calculator/types';

interface PrintUiModeCustomModalProps {
  open: boolean;
  onClose: () => void;
  initialVisibility?: Partial<PrintUiVisibilityMap>;
  initialLockWithPin: boolean;
  hasPinConfigured: boolean;
  saving: boolean;
  onSaveCustomConfig: (nextConfig: PrintUiModeConfig) => Promise<void>;
  onRequestSetupPin: () => void;
}

function normalizeVisibilityMap(
  partial?: Partial<PrintUiVisibilityMap>
): PrintUiVisibilityMap {
  const next: PrintUiVisibilityMap = { ...FULL_UI_VISIBILITY };
  if (partial) {
    for (const key of ALL_PRINT_UI_CONTROL_KEYS) {
      const value = partial[key];
      if (typeof value === 'boolean') {
        next[key] = value;
      }
    }
  }
  return next;
}

export function PrintUiModeCustomModal({
  open,
  onClose,
  initialVisibility,
  initialLockWithPin,
  hasPinConfigured,
  saving,
  onSaveCustomConfig,
  onRequestSetupPin,
}: PrintUiModeCustomModalProps) {
  const [draftVisibility, setDraftVisibility] = useState<PrintUiVisibilityMap>(() =>
    normalizeVisibilityMap(initialVisibility)
  );
  const [draftLockWithPin, setDraftLockWithPin] = useState(initialLockWithPin);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (open) {
      setDraftVisibility(normalizeVisibilityMap(initialVisibility));
      setDraftLockWithPin(initialLockWithPin);
      setSearchQuery('');
    }
  }, [open, initialVisibility, initialLockWithPin]);

  const enabledCount = useMemo(
    () => ALL_PRINT_UI_CONTROL_KEYS.filter((k) => draftVisibility[k]).length,
    [draftVisibility]
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PRINT_UI_CONTROL_CATEGORIES.map((cat) => {
      const items = PRINT_UI_CONTROL_DEFINITIONS.filter((item) => {
        if (item.category !== cat.id) return false;
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          cat.title.toLowerCase().includes(q)
        );
      });
      return { ...cat, items };
    }).filter((cat) => cat.items.length > 0);
  }, [searchQuery]);

  const toggleControl = (key: PrintUiControlKey) => {
    setDraftVisibility((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const setCategoryAll = (catId: PrintUiControlCategoryId, value: boolean) => {
    setDraftVisibility((prev) => {
      const next = { ...prev };
      for (const item of PRINT_UI_CONTROL_DEFINITIONS) {
        if (item.category === catId) {
          next[item.key] = value;
        }
      }
      return next;
    });
  };

  const handleToggleLockWithPin = () => {
    if (!draftLockWithPin && !hasPinConfigured) {
      onRequestSetupPin();
      return;
    }
    setDraftLockWithPin((prev) => !prev);
  };

  const handleSave = async () => {
    await onSaveCustomConfig({
      mode: 'custom',
      lockUiModeWithPin: hasPinConfigured ? draftLockWithPin : false,
      customVisibility: { ...draftVisibility },
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mode Kustom — Pilih Tombol & Fitur yang Ditampilkan"
      subtitle="Centang fitur yang ingin ditampilkan di seluruh halaman Kalkulator Cetak. Zona unggah, pemilihan kertas/rangkap, dan total harga selalu aktif."
      maxWidthClass="max-w-3xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
              {enabledCount} / {ALL_PRINT_UI_CONTROL_KEYS.length}
            </span>{' '}
            tombol &amp; fitur ditampilkan · Sinkron ke Cloud Firestore
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>Simpan Tampilan ke Cloud</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Top Toolbar: Search + Quick Base Presets */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari tombol atau fitur (mis. Thermal, PPN, Split PDF, Laporan)..."
              className="h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-3 pl-8.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDraftVisibility({ ...SIMPLE_UI_VISIBILITY })}
              className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-[11px] font-medium whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Mulai dari Sederhana
            </button>
            <button
              type="button"
              onClick={() => setDraftVisibility({ ...FULL_UI_VISIBILITY })}
              className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-[11px] font-medium whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Tampilkan Semua
            </button>
          </div>
        </div>

        {/* Categorized Checklist */}
        <div className="max-h-[48vh] space-y-4 overflow-y-auto pr-1">
          {filteredCategories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Tidak ada tombol atau fitur yang cocok dengan &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            filteredCategories.map((cat) => {
              const allChecked = cat.items.every((i) => draftVisibility[i.key]);
              const catEnabled = cat.items.filter((i) => draftVisibility[i.key]).length;
              return (
                <section
                  key={cat.id}
                  className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {cat.title}{' '}
                        <span className="font-mono text-[11px] font-normal text-zinc-400 tabular-nums">
                          · {catEnabled}/{cat.items.length}
                        </span>
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {cat.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCategoryAll(cat.id, !allChecked)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-[11px] font-medium whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      {allChecked ? (
                        <>
                          <Square className="h-3 w-3" />
                          <span>Sembunyikan Semua</span>
                        </>
                      ) : (
                        <>
                          <CheckSquare className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                          <span>Pilih Semua</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {cat.items.map((item) => {
                      const checked = Boolean(draftVisibility[item.key]);
                      return (
                        <label
                          key={item.key}
                          className="flex min-h-[44px] cursor-pointer items-start gap-3 px-4 py-2.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleControl(item.key)}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 dark:border-zinc-600 dark:bg-zinc-900"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                              {item.label}
                            </div>
                            <div className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                              {item.description}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>

        {/* Optional Owner PIN Lock for UI Mode Changes */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
              {draftLockWithPin ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <SlidersHorizontal className="h-3.5 w-3.5" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Kunci Perubahan Mode Tampilan dengan PIN Pemilik (Opsional)
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                {hasPinConfigured
                  ? 'Jika aktif, mengganti Mode Sederhana/Lengkap/Kustom atau membuka dialog ini akan meminta PIN Pemilik terlebih dahulu.'
                  : 'Anda belum membuat PIN Pemilik. Klik tombol di samping untuk membuat PIN sebelum mengaktifkan kunci tampilan.'}
              </p>
            </div>
          </div>

          {hasPinConfigured ? (
            <button
              type="button"
              role="switch"
              aria-checked={draftLockWithPin}
              onClick={handleToggleLockWithPin}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                draftLockWithPin
                  ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{draftLockWithPin ? 'Terkunci PIN' : 'Bebas Diubah'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestSetupPin}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Buat PIN Pemilik</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
