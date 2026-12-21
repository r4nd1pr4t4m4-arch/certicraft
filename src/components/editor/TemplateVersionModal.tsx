import React, { useCallback, useEffect, useState } from 'react';
import { History, RotateCcw, Trash2, Save, Cloud, HardDrive } from 'lucide-react';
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

export function TemplateVersionModal({ open, onClose }: TemplateVersionModalProps) {
  const { template, persistNow, restoreTemplateSnapshot } = useEditorStore();
  const { user, getEffectiveTier } = useAccountStore();
  const { toast } = useUiStore();

  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [syncCloud, setSyncCloud] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localVersions, setLocalVersions] = useState<LocalTemplateVersionRecord[]>([]);
  const [cloudVersions, setCloudVersions] = useState<TemplateVersionRecord[]>([]);

  const tier = getEffectiveTier();
  const canUseCloudVersions = Boolean(user && (tier === 'pro' || tier === 'institution'));

  const refreshVersions = useCallback(async () => {
    if (!template) return;
    setLoading(true);
    try {
      const [local, cloud] = await Promise.all([
        storageRepo.listTemplateVersions(template.id),
        canUseCloudVersions && user
          ? listCloudTemplateVersions(user.uid, template.id)
          : Promise.resolve([]),
      ]);
      setLocalVersions(local);
      setCloudVersions(cloud);
    } finally {
      setLoading(false);
    }
  }, [canUseCloudVersions, template, user]);

  useEffect(() => {
    if (open && template) {
      setLabel('');
      setNote('');
      refreshVersions();
    }
  }, [open, template, refreshVersions]);

  if (!template) return null;

  const handleSaveSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await persistNow();
      const now = new Date().toISOString();
      const totalElements = template.pages.reduce((acc, p) => acc + p.elements.length, 0);
      const snapshotLabel =
        label.trim() ||
        `Versi ${new Date().toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
        })} ${new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        })}`;

      const localRec: LocalTemplateVersionRecord = {
        id: createId(),
        templateId: template.id,
        label: snapshotLabel,
        note: note.trim() || undefined,
        pageCount: template.pages.length,
        elementCount: totalElements,
        snapshot: structuredClone(template),
        createdAt: now,
      };
      await storageRepo.saveTemplateVersion(localRec);

      if (canUseCloudVersions && syncCloud && user) {
        try {
          await saveCloudTemplateVersion({
            uid: user.uid,
            template,
            label: snapshotLabel,
            note: note.trim() || undefined,
          });
        } catch (cloudErr) {
          toast(
            cloudErr instanceof Error
              ? `Tersimpan lokal, namun sinkron cloud gagal: ${cloudErr.message}`
              : 'Tersimpan lokal, sinkron cloud dilewati.',
            'info'
          );
        }
      }

      setLabel('');
      setNote('');
      await refreshVersions();
      toast(`Snapshot "${snapshotLabel}" berhasil disimpan.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan versi template.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = (snapshot: TemplateRecord, versionLabel: string) => {
    restoreTemplateSnapshot(snapshot);
    toast(
      `Desain dipulihkan ke "${versionLabel}". Anda masih dapat menekan Ctrl+Z jika ingin membatalkan.`,
      'success'
    );
    onClose();
  };

  const handleDeleteLocal = async (id: string) => {
    await storageRepo.deleteTemplateVersion(id);
    setLocalVersions((prev) => prev.filter((v) => v.id !== id));
    toast('Snapshot lokal dihapus.', 'info');
  };

  const handleDeleteCloud = async (id: string) => {
    if (!user) return;
    try {
      await deleteCloudTemplateVersion(user.uid, id);
      setCloudVersions((prev) => prev.filter((v) => v.id !== id));
      toast('Snapshot cloud dihapus.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus versi cloud.', 'error');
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
      title="Riwayat Versi Template"
      subtitle="Simpan titik balik desain sebelum revisi besar dan pulihkan kapan saja (tetap terhubung dengan Undo/Redo)."
      maxWidthClass="max-w-2xl"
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
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: Final sebelum revisi logo"
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Catatan Perubahan (Opsional)
              </span>
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Contoh: Layout tanda tangan 2 kolom"
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {canUseCloudVersions ? (
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <input
                  type="checkbox"
                  checked={syncCloud}
                  onChange={(e) => setSyncCloud(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-600"
                />
                <span>Simpan juga salinan cadangan ke Cloud (Pro / Instansi)</span>
              </label>
            ) : (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Tersimpan otomatis di perangkat ini. Upgrade Pro/Instansi untuk sinkronisasi versi Cloud.
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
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
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                <span>Riwayat Perangkat Lokal ({localVersions.length})</span>
              </div>

              {localVersions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 px-4 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <History className="mx-auto mb-1.5 h-5 w-5 text-zinc-400" />
                  Belum ada snapshot versi untuk template ini.
                </div>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {localVersions.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900"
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
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRestore(v.snapshot, v.label)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Pulihkan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocal(v.id)}
                          title="Hapus snapshot"
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Cloud Snapshots (Pro / Instansi) */}
            {canUseCloudVersions && cloudVersions.length > 0 && (
              <div className="space-y-2 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  <Cloud className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Cadangan Versi Cloud ({cloudVersions.length})</span>
                </div>

                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                  {cloudVersions.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-indigo-200/70 bg-indigo-50/30 px-3 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-950/20"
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
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleRestore(
                              v.templateData as unknown as TemplateRecord,
                              `${v.label} (Cloud)`
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-zinc-900 dark:text-indigo-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Pulihkan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCloud(v.id)}
                          title="Hapus snapshot cloud"
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
