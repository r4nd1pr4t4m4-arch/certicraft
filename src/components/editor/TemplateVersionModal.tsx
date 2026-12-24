import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  History,
  RotateCcw,
  Trash2,
  Save,
  Cloud,
  HardDrive,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import type { LocalTemplateVersionRecord, TemplateRecord } from '@/src/types/template';
import type { TemplateVersionRecord } from '@/src/types/cloud';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { storageRepo } from '@/src/lib/storage';
import {
  listCloudTemplateVersions,
  saveCloudTemplateVersion,
  deleteCloudTemplateVersion,
} from '@/src/lib/cloud/v3-service';
import { createId } from '@/src/lib/utils/id';
import { Modal } from '@/src/components/ui/Modal';

interface TemplateVersionModalProps {
  open: boolean;
  onClose: () => void;
}

function isValidTemplateSnapshot(data: unknown): data is TemplateRecord {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<TemplateRecord>;
  return Boolean(
    candidate.paper &&
      typeof candidate.paper.logicalWidth === 'number' &&
      typeof candidate.paper.logicalHeight === 'number' &&
      Array.isArray(candidate.pages) &&
      candidate.pages.length > 0 &&
      candidate.pages.every((p) => Boolean(p && Array.isArray(p.elements) && p.background))
  );
}

export function TemplateVersionModal({ open, onClose }: TemplateVersionModalProps) {
  const template = useEditorStore((s) => s.template);
  const persistNow = useEditorStore((s) => s.persistNow);
  const restoreTemplateSnapshot = useEditorStore((s) => s.restoreTemplateSnapshot);

  const user = useAccountStore((s) => s.user);
  const authReady = useAccountStore((s) => s.authReady);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const toast = useUiStore((s) => s.toast);

  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [syncCloud, setSyncCloud] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [localVersions, setLocalVersions] = useState<LocalTemplateVersionRecord[]>([]);
  const [cloudVersions, setCloudVersions] = useState<TemplateVersionRecord[]>([]);

  const loadSeqRef = useRef(0);

  const tier = getEffectiveTier();
  const isPaidTier = tier === 'pro' || tier === 'institution';
  const canReadCloudVersions = Boolean(authReady && user && isPaidTier);
  const canWriteCloudVersions = Boolean(authReady && user && user.emailVerified && isPaidTier);
  const isBusy = saving || Boolean(deletingKey);

  const refreshVersions = useCallback(async () => {
    if (!template) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLocalError(null);
    setCloudError(null);

    const [localRes, cloudRes] = await Promise.allSettled([
      storageRepo.listTemplateVersions(template.id),
      canReadCloudVersions && user
        ? listCloudTemplateVersions(user.uid, template.id)
        : Promise.resolve([] as TemplateVersionRecord[]),
    ]);

    if (seq !== loadSeqRef.current) return;

    if (localRes.status === 'fulfilled') {
      setLocalVersions(localRes.value);
    } else {
      setLocalVersions([]);
      setLocalError(
        localRes.reason instanceof Error
          ? localRes.reason.message
          : 'Gagal membaca snapshot lokal browser.'
      );
    }

    if (cloudRes.status === 'fulfilled') {
      setCloudVersions(cloudRes.value);
    } else {
      setCloudVersions([]);
      setCloudError(
        cloudRes.reason instanceof Error
          ? cloudRes.reason.message
          : 'Gagal memuat cadangan versi dari Cloud.'
      );
    }

    setLoading(false);
  }, [canReadCloudVersions, template, user]);

  useEffect(() => {
    if (open && template) {
      setLabel('');
      setNote('');
      setConfirmDeleteKey(null);
      setLocalError(null);
      setCloudError(null);
      void refreshVersions();
    } else if (!open) {
      loadSeqRef.current += 1;
      setLabel('');
      setNote('');
      setConfirmDeleteKey(null);
      setLocalError(null);
      setCloudError(null);
      setSyncCloud(true);
    }
  }, [open, template?.id, refreshVersions]);

  if (!template) return null;

  const handleSaveSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setSaving(true);
    setConfirmDeleteKey(null);
    try {
      await persistNow();
      const now = new Date().toISOString();
      const totalElements = template.pages.reduce((acc, p) => acc + p.elements.length, 0);
      const snapshotLabel =
        label.trim().slice(0, 100) ||
        `Versi ${new Date().toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
        })} ${new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        })}`;
      const cleanNote = note.trim().slice(0, 200) || undefined;

      const localRec: LocalTemplateVersionRecord = {
        id: createId(),
        templateId: template.id,
        label: snapshotLabel,
        note: cleanNote,
        pageCount: template.pages.length,
        elementCount: totalElements,
        snapshot: structuredClone(template),
        createdAt: now,
      };
      await storageRepo.saveTemplateVersion(localRec);

      let cloudSynced = false;
      if (canWriteCloudVersions && syncCloud && user) {
        try {
          await saveCloudTemplateVersion({
            uid: user.uid,
            template,
            label: snapshotLabel,
            note: cleanNote,
          });
          cloudSynced = true;
        } catch (cloudErr) {
          toast(
            cloudErr instanceof Error
              ? `Tersimpan lokal, namun sinkron Cloud gagal: ${cloudErr.message}`
              : 'Tersimpan lokal, sinkron Cloud dilewati.',
            'info'
          );
        }
      }

      setLabel('');
      setNote('');
      await refreshVersions();
      toast(
        cloudSynced
          ? `Snapshot "${snapshotLabel}" berhasil disimpan ke lokal & Cloud.`
          : `Snapshot "${snapshotLabel}" berhasil disimpan di perangkat lokal.`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan versi template.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = (snapshot: unknown, versionLabel: string) => {
    if (isBusy) return;
    if (!isValidTemplateSnapshot(snapshot)) {
      toast('Data snapshot rusak atau tidak lengkap sehingga tidak dapat dipulihkan.', 'error');
      return;
    }
    restoreTemplateSnapshot(snapshot);
    toast(
      `Desain dipulihkan ke "${versionLabel}". Anda masih dapat menekan Ctrl+Z jika ingin membatalkan.`,
      'success'
    );
    onClose();
  };

  const handleDeleteLocal = async (id: string) => {
    const key = `local:${id}`;
    if (deletingKey) return;
    setDeletingKey(key);
    try {
      await storageRepo.deleteTemplateVersion(id);
      setLocalVersions((prev) => prev.filter((v) => v.id !== id));
      setConfirmDeleteKey(null);
      toast('Snapshot lokal dihapus.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus snapshot lokal.', 'error');
    } finally {
      setDeletingKey(null);
    }
  };

  const handleDeleteCloud = async (id: string) => {
    if (!user || !user.emailVerified) {
      toast('Verifikasi email akun Anda terlebih dahulu untuk menghapus versi Cloud.', 'info');
      return;
    }
    const key = `cloud:${id}`;
    if (deletingKey) return;
    setDeletingKey(key);
    try {
      await deleteCloudTemplateVersion(user.uid, id);
      setCloudVersions((prev) => prev.filter((v) => v.id !== id));
      setConfirmDeleteKey(null);
      toast('Snapshot Cloud dihapus.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus versi Cloud.', 'error');
    } finally {
      setDeletingKey(null);
    }
  };

  const formatDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={isBusy}
      title="Riwayat Versi Template"
      subtitle="Simpan titik balik desain sebelum revisi besar dan pulihkan kapan saja (tetap terhubung dengan Undo/Redo)."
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
      <div className="space-y-5">
        {/* Form Simpan Snapshot Baru */}
        <form
          onSubmit={handleSaveSnapshot}
          className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Label Versi (Opsional)
              </span>
              <input
                type="text"
                maxLength={100}
                disabled={saving}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: Final sebelum revisi logo"
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Catatan Perubahan (Opsional)
              </span>
              <input
                type="text"
                maxLength={200}
                disabled={saving}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Contoh: Layout tanda tangan 2 kolom"
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {canWriteCloudVersions ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={syncCloud}
                  onChange={(e) => setSyncCloud(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <span>Simpan juga salinan cadangan ke Cloud (Pro / Instansi)</span>
              </label>
            ) : canReadCloudVersions && user && !user.emailVerified ? (
              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                Verifikasi email akun Anda untuk mengaktifkan simpan cadangan versi Cloud.
              </span>
            ) : (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Tersimpan otomatis di perangkat ini. Upgrade Pro/Instansi untuk sinkronisasi versi Cloud.
              </span>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Snapshot Sekarang'}</span>
            </button>
          </div>
        </form>

        {/* Daftar Snapshot Tersimpan */}
        {loading ? (
          <div className="py-8 text-center text-xs text-zinc-500">Memuat riwayat versi...</div>
        ) : (
          <div className="space-y-4">
            {/* Local Snapshots */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                  <span>Riwayat Perangkat Lokal ({localVersions.length})</span>
                </div>
                {(localError || cloudError) && (
                  <button
                    type="button"
                    onClick={() => void refreshVersions()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Muat Ulang</span>
                  </button>
                )}
              </div>

              {localError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{localError}</span>
                </div>
              )}

              {localVersions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 px-4 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <History className="mx-auto mb-1.5 h-5 w-5 text-zinc-400" />
                  Belum ada snapshot versi untuk template ini.
                </div>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {localVersions.map((v) => {
                    const rowKey = `local:${v.id}`;
                    const isConfirming = confirmDeleteKey === rowKey;
                    const isDeleting = deletingKey === rowKey;
                    return (
                      <div
                        key={v.id}
                        className="flex flex-col gap-2.5 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {v.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            {formatDateTime(v.createdAt)} · {v.pageCount} hal · {v.elementCount} elemen
                          </div>
                          {v.note && (
                            <div className="mt-0.5 truncate text-[11px] text-zinc-600 dark:text-zinc-400">
                              {v.note}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center justify-end gap-1.5">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleDeleteLocal(v.id)}
                                className="inline-flex h-8 items-center rounded-md bg-red-600 px-2.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteKey(null)}
                                className="inline-flex h-8 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRestore(v.snapshot, v.label)}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Pulihkan</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteKey(rowKey)}
                                title="Hapus snapshot"
                                aria-label={`Hapus snapshot ${v.label}`}
                                className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cloud Snapshots (Pro / Instansi) */}
            {canReadCloudVersions && (cloudError || cloudVersions.length > 0) && (
              <div className="space-y-2 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  <Cloud className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Cadangan Versi Cloud ({cloudVersions.length})</span>
                </div>

                {cloudError ? (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{cloudError}</span>
                  </div>
                ) : (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                    {cloudVersions.map((v) => {
                      const rowKey = `cloud:${v.id}`;
                      const isConfirming = confirmDeleteKey === rowKey;
                      const isDeleting = deletingKey === rowKey;
                      return (
                        <div
                          key={v.id}
                          className="flex flex-col gap-2.5 rounded-lg border border-indigo-200/70 bg-indigo-50/30 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-indigo-900/50 dark:bg-indigo-950/20"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {v.label}
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                              {formatDateTime(v.createdAt)} · {v.pageCount} hal · {v.elementCount} elemen
                            </div>
                            {v.note && (
                              <div className="mt-0.5 truncate text-[11px] text-zinc-600 dark:text-zinc-400">
                                {v.note}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center justify-end gap-1.5">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleDeleteCloud(v.id)}
                                  className="inline-flex h-8 items-center rounded-md bg-red-600 px-2.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="inline-flex h-8 items-center rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                                >
                                  Batal
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleRestore(v.templateData, `${v.label} (Cloud)`)
                                  }
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-zinc-900 dark:text-indigo-300"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Pulihkan</span>
                                </button>
                                {canWriteCloudVersions && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteKey(rowKey)}
                                    title="Hapus snapshot Cloud"
                                    aria-label={`Hapus snapshot Cloud ${v.label}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-red-950/30"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
