import React, { useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomBackgroundRecord } from '@/src/types/cloud';
import { isSafeCustomBackgroundDataUrl } from '@/src/lib/cloud/custom-backgrounds-service';
import { formatBytes } from '@/src/lib/storage';

interface CustomBackgroundsSectionProps {
  items: CustomBackgroundRecord[];
  applyingId: string | null;
  canMutate?: boolean;
  onApply: (item: CustomBackgroundRecord) => void;
  onRename: (id: string, nextName: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function CustomBackgroundsSection({
  items,
  applyingId,
  canMutate = true,
  onApply,
  onRename,
  onDelete,
}: CustomBackgroundsSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  // Muncul hanya jika pengguna sudah mengunggah minimal satu background.
  if (items.length === 0) return null;

  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  const anyMutationBusy = Boolean(savingId || deletingId);

  const startRename = (item: CustomBackgroundRecord) => {
    if (!canMutate || anyMutationBusy) return;
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setDraftName(item.name);
  };

  const cancelRename = () => {
    if (savingId) return;
    setEditingId(null);
    setDraftName('');
  };

  const commitRename = async (id: string) => {
    if (!canMutate || anyMutationBusy) return;
    const clean = draftName.trim();
    if (!clean) return;
    setSavingId(id);
    try {
      await onRename(id, clean);
      setEditingId(null);
      setDraftName('');
    } finally {
      setSavingId(null);
    }
  };

  const commitDelete = async (id: string) => {
    if (!canMutate || anyMutationBusy) return;
    setDeletingId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Background Kustom
        </h3>
        <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
          {items.length} item · {formatBytes(totalBytes)}
        </span>
      </div>

      <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
        {items.map((item) => {
          const isApplying = applyingId === item.id;
          const isEditing = editingId === item.id;
          const isConfirmingDelete = confirmDeleteId === item.id;
          const isBusy = savingId === item.id || deletingId === item.id || isApplying;
          const isSafeSrc = isSafeCustomBackgroundDataUrl(item.dataUrl);
          const hasBrokenImg = !isSafeSrc || Boolean(brokenIds[item.id]);

          return (
            <div
              key={item.id}
              className="group relative flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white transition-colors hover:border-indigo-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500"
            >
              {/* Thumbnail klik untuk pasang */}
              <button
                type="button"
                disabled={isBusy || Boolean(applyingId) || !isSafeSrc}
                onClick={() => onApply(item)}
                title={`Pasang "${item.name}" ke halaman aktif`}
                className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100 text-left disabled:opacity-60 dark:bg-zinc-800"
              >
                {hasBrokenImg ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-zinc-400">
                    <ImageIcon className="h-5 w-5" />
                    <span className="text-[10px]">Pratinjau tidak valid</span>
                  </div>
                ) : (
                  <img
                    src={item.dataUrl}
                    alt={item.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenIds((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }))
                    }
                    className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                  />
                )}
                {isApplying && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  </div>
                )}
              </button>

              {/* Info & aksi inline */}
              <div className="flex flex-1 flex-col gap-1.5 p-1.5">
                {isEditing ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={draftName}
                      maxLength={120}
                      autoFocus
                      disabled={savingId === item.id}
                      aria-label="Nama background kustom"
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void commitRename(item.id);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          cancelRename();
                        }
                      }}
                      className="h-7 min-w-0 flex-1 rounded border border-indigo-400 bg-white px-1.5 text-[11px] text-zinc-900 focus:outline-none dark:border-indigo-500 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={savingId === item.id || !draftName.trim()}
                      onClick={() => void commitRename(item.id)}
                      aria-label="Simpan nama"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {savingId === item.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={savingId === item.id}
                      onClick={cancelRename}
                      aria-label="Batal ganti nama"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[10px] font-medium text-red-600 dark:text-red-400">
                      Hapus?
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void commitDelete(item.id)}
                        className="rounded bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {deletingId === item.id ? '...' : 'Ya'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded border border-zinc-200 px-2 py-1 text-[10px] text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <p
                        className="truncate text-[11px] font-medium text-zinc-800 dark:text-zinc-100"
                        title={item.name}
                      >
                        {item.name}
                      </p>
                      <p className="text-[10px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {item.width}×{item.height} · {formatBytes(item.sizeBytes)}
                      </p>
                    </div>

                    {canMutate && (
                      <div className="mt-auto flex items-center justify-end gap-1 border-t border-zinc-100 pt-1 dark:border-zinc-800">
                        <button
                          type="button"
                          disabled={isBusy || anyMutationBusy}
                          onClick={() => startRename(item)}
                          aria-label={`Ganti nama ${item.name}`}
                          title="Ganti nama"
                          className="flex h-8 w-8 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-50 sm:h-7 sm:w-7 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <Pencil className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || anyMutationBusy}
                          onClick={() => {
                            setEditingId(null);
                            setConfirmDeleteId(item.id);
                          }}
                          aria-label={`Hapus ${item.name}`}
                          title="Hapus"
                          className="flex h-8 w-8 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 sm:h-7 sm:w-7 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
