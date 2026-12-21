import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  History,
  Copy,
  ExternalLink,
  Pencil,
  Ban,
  RotateCcw,
  Trash2,
  FileDown,
  Search,
  Loader2,
  LogIn,
  MessageSquare,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { WhatsappDeliveryModal } from '@/src/components/issuance/WhatsappDeliveryModal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type {
  DeliveryStatus,
  IssuanceBatchRecord,
  IssuedCertificateRecord,
  PublicPortalRecord,
} from '@/src/types/cloud';
import {
  deleteIssuanceBatch,
  fetchPublicPortal,
  listBatchCertificates,
  listUserBatches,
  toggleRevokeCertificate,
  updateIssuedCertificate,
} from '@/src/lib/cloud/cloud-service';
import { buildClaimUrl, buildVerifyUrl } from '@/src/lib/cloud/crypto-hash';
import { downloadPublishedCertificatePdf } from '@/src/lib/cloud/portal-pdf';
import { isCertificateExpired } from '@/src/lib/cloud/v3-service';
import { formatBytes } from '@/src/lib/storage';

interface IssuanceHistoryPageProps {
  onNavigate: (path: string) => void;
}

const DELIVERY_LABELS: Record<DeliveryStatus, { label: string; className: string }> = {
  unsent: { label: 'Belum Dikirim', className: 'text-zinc-500 dark:text-zinc-400' },
  sent: { label: 'Terkirim', className: 'text-indigo-600 dark:text-indigo-400' },
  opened: { label: 'Dibuka', className: 'text-amber-600 dark:text-amber-400' },
  downloaded: { label: 'Diunduh', className: 'text-emerald-600 dark:text-emerald-400' },
};

export function IssuanceHistoryPage({ onNavigate }: IssuanceHistoryPageProps) {
  const { user, signInWithGoogle, refreshAccount } = useAccountStore();
  const { toast } = useUiStore();

  const [loading, setLoading] = useState(false);
  const [batches, setBatches] = useState<IssuanceBatchRecord[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<IssuanceBatchRecord | null>(null);
  const [selectedPortal, setSelectedPortal] = useState<PublicPortalRecord | null>(null);
  const [certs, setCerts] = useState<IssuedCertificateRecord[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(false);
  const [certQuery, setCertQuery] = useState('');

  // Edit modal
  const [editTarget, setEditTarget] = useState<IssuedCertificateRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editSerial, setEditSerial] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Revoke reason modal
  const [revokeTarget, setRevokeTarget] = useState<IssuedCertificateRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  // WhatsApp delivery modal
  const [waModalOpen, setWaModalOpen] = useState(false);

  const [busyCode, setBusyCode] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const list = await listUserBatches(user.uid);
      setBatches(list);
      if (list.length > 0 && !selectedBatch) {
        setSelectedBatch(list[0]);
      } else if (selectedBatch) {
        const refreshed = list.find((b) => b.id === selectedBatch.id) ?? list[0] ?? null;
        setSelectedBatch(refreshed);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat riwayat terbit.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, selectedBatch, toast]);

  useEffect(() => {
    void loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  useEffect(() => {
    if (!user || !selectedBatch) {
      setCerts([]);
      setSelectedPortal(null);
      return;
    }
    let active = true;
    setLoadingCerts(true);
    Promise.all([
      listBatchCertificates(user.uid, selectedBatch.id),
      fetchPublicPortal(selectedBatch.portalSlug),
    ])
      .then(([certList, portalDoc]) => {
        if (!active) return;
        setCerts(certList);
        setSelectedPortal(portalDoc);
      })
      .finally(() => {
        if (active) setLoadingCerts(false);
      });
    return () => {
      active = false;
    };
  }, [user, selectedBatch]);

  const batchMetrics = useMemo(() => {
    const delivered = certs.filter(
      (c) => c.deliveryStatus && c.deliveryStatus !== 'unsent'
    ).length;
    const totalScans = certs.reduce((sum, c) => sum + (c.scanCount ?? 0), 0);
    const totalDownloads = certs.reduce((sum, c) => sum + (c.downloadCount ?? 0), 0);
    const expiredCount = certs.filter(
      (c) => c.status === 'active' && isCertificateExpired(c.validUntil)
    ).length;
    return { delivered, totalScans, totalDownloads, expiredCount };
  }, [certs]);

  const handleSaveEdit = async () => {
    if (!editTarget || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await updateIssuedCertificate({
        cert: editTarget,
        newRecipientName: editName,
        newSerialNumber: editSerial,
      });
      setCerts((prev) => prev.map((c) => (c.code === updated.code ? updated : c)));
      setEditTarget(null);
      toast('Data sertifikat & indeks pencarian portal diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan koreksi.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const executeToggleRevoke = async (cert: IssuedCertificateRecord, reason?: string) => {
    if (!selectedBatch) return;
    setBusyCode(cert.code);
    try {
      const updated = await toggleRevokeCertificate({
        cert,
        batch: selectedBatch,
        revoke: cert.status === 'active',
        reason,
      });
      setCerts((prev) => prev.map((c) => (c.code === updated.code ? updated : c)));
      setRevokeTarget(null);
      setRevokeReason('');
      await loadBatches();
      toast(
        updated.status === 'revoked'
          ? `Sertifikat ${updated.code} telah dicabut.`
          : `Sertifikat ${updated.code} dipulihkan ke status Aktif.`,
        'info'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah status sertifikat.', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleReprintPdf = async (cert: IssuedCertificateRecord) => {
    if (!selectedPortal) {
      toast('Snapshot desain tidak tersedia untuk batch ini.', 'error');
      return;
    }
    setBusyCode(cert.code);
    try {
      await downloadPublishedCertificatePdf(cert, selectedPortal);
      toast(`PDF 300 DPI untuk ${cert.recipientName} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mencetak ulang PDF.', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleDeleteBatch = async (batch: IssuanceBatchRecord) => {
    if (!user) return;
    setBusyCode(batch.id);
    try {
      await deleteIssuanceBatch(user.uid, batch);
      setSelectedBatch(null);
      await Promise.all([loadBatches(), refreshAccount()]);
      toast(`Batch "${batch.eventTitle}" dihapus & kuota Cloud dibebaskan.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus batch.', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const filteredCerts = certs.filter((c) => {
    const q = certQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.recipientName.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      (c.serialNumber || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader currentPath="/riwayat" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Riwayat Terbit, Distribusi WhatsApp &amp; Portal Klaim
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
            Pantau status pengiriman, scan QR, unduhan peserta, kirim massal via WhatsApp, koreksi
            data, atau cabut sertifikat secara real-time.
          </p>
        </div>

        {!user ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <History className="h-9 w-9 text-indigo-600" />
            <h2 className="mt-3 text-base font-semibold">Masuk untuk Melihat Riwayat Terbit</h2>
            <p className="mt-1 max-w-md text-xs text-zinc-500">
              Batch sertifikat QR dan Portal Peserta yang Anda terbitkan akan tersimpan aman di akun
              Anda.
            </p>
            <button
              type="button"
              onClick={() => {
                void signInWithGoogle().catch((err) => {
                  toast(
                    err instanceof Error ? err.message : 'Gagal masuk dengan Google.',
                    'error'
                  );
                });
              }}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk dengan Google</span>
            </button>
          </div>
        ) : loading ? (
          <div className="mt-8 flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          </div>
        ) : batches.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <History className="mx-auto h-9 w-9 text-zinc-400" />
            <h2 className="mt-3 text-base font-semibold">Belum Ada Batch Sertifikat Diterbitkan</h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500">
              Buka template di Editor → Tab 3 (Ekspor) → klik{' '}
              <strong>Terbitkan ke Cloud &amp; Aktifkan Verifikasi QR</strong> untuk membuat kode QR
              dan Portal Klaim Mandiri.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-5 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Buka Studio Template
            </button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Batch List Sidebar */}
            <aside className="space-y-2.5 lg:col-span-4">
              {batches.map((b) => {
                const active = selectedBatch?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBatch(b)}
                    className={`w-full rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-indigo-600 bg-white shadow-xs dark:border-indigo-400 dark:bg-zinc-900'
                        : 'border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/70'
                    }`}
                  >
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {b.eventTitle}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500">{b.issuerName}</div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-zinc-500 tabular-nums">
                      <span>{b.totalIssued} terbit</span>
                      {b.requireAccessCode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-indigo-600 dark:text-indigo-400">Kode Akses</span>
                        </>
                      )}
                      {b.revokedCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-600">{b.revokedCount} dicabut</span>
                        </>
                      )}
                      {b.sizeBytes ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(b.sizeBytes)}</span>
                        </>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </aside>

            {/* Selected Batch Detail */}
            <section className="min-w-0 lg:col-span-8">
              {selectedBatch && (
                <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-zinc-800">
                    <div className="min-w-0">
                      <h2 className="break-words text-base font-bold">{selectedBatch.eventTitle}</h2>
                      <p className="mt-0.5 break-words text-xs text-zinc-500">
                        Penerbit: {selectedBatch.issuerName} · Portal Klaim:{' '}
                        <span className="break-all font-mono text-indigo-600 dark:text-indigo-400">
                          /klaim/{selectedBatch.portalSlug}
                        </span>
                        {selectedBatch.defaultValidUntil && (
                          <span> · Berlaku s/d {selectedBatch.defaultValidUntil}</span>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setWaModalOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Kirim WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(
                            buildClaimUrl(selectedBatch.portalSlug, selectedBatch.customDomain)
                          );
                          toast('Tautan Portal Klaim Mandiri disalin.', 'success');
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-semibold hover:bg-zinc-50 dark:border-zinc-700"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Salin Portal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/klaim/${encodeURIComponent(selectedBatch.portalSlug)}`)
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Buka</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyCode === selectedBatch.id}
                        onClick={() => void handleDeleteBatch(selectedBatch)}
                        title="Hapus Batch & Bebaskan Kuota Cloud"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Batch Telemetry Summary Strip */}
                  <div className="mt-4 grid grid-cols-2 gap-3 border-b border-zinc-200 pb-4 sm:grid-cols-4 dark:border-zinc-800">
                    <div>
                      <div className="text-[11px] text-zinc-500">Terkirim / Dibuka</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                        {batchMetrics.delivered} / {certs.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Total Scan QR</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                        {batchMetrics.totalScans}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Total Unduhan PDF</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                        {batchMetrics.totalDownloads}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">Dicabut / Kedaluwarsa</div>
                      <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                        {selectedBatch.revokedCount} / {batchMetrics.expiredCount}
                      </div>
                    </div>
                  </div>

                  {/* Cert Search */}
                  <div className="mt-4 flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="search"
                        value={certQuery}
                        onChange={(e) => setCertQuery(e.target.value)}
                        placeholder="Cari nama peserta, nomor, atau kode MCC-..."
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-8 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </div>
                  </div>

                  {loadingCerts ? (
                    <div className="flex justify-center py-10">
                      <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    </div>
                  ) : (
                    <div className="mt-3 divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
                      {filteredCerts.map((cert) => {
                        const expired = isCertificateExpired(cert.validUntil);
                        const deliveryMeta = DELIVERY_LABELS[cert.deliveryStatus || 'unsent'];
                        return (
                          <div
                            key={cert.code}
                            className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="truncate font-semibold">{cert.recipientName}</span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    cert.status === 'revoked'
                                      ? 'text-red-600 dark:text-red-400'
                                      : expired
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {cert.status === 'revoked'
                                    ? 'Dicabut'
                                    : expired
                                    ? 'Kedaluwarsa'
                                    : 'Aktif'}
                                </span>
                                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                                  ·
                                </span>
                                <span className={`text-[11px] font-medium ${deliveryMeta.className}`}>
                                  {deliveryMeta.label}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-zinc-500 tabular-nums">
                                <span>{cert.code}</span>
                                {cert.serialNumber && <span>· {cert.serialNumber}</span>}
                                <span>· {cert.scanCount ?? 0} scan</span>
                                <span>· {cert.downloadCount ?? 0} unduh</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(
                                    buildVerifyUrl(cert.code, selectedBatch.customDomain)
                                  );
                                  toast('Tautan verifikasi disalin.', 'success');
                                }}
                                title="Salin Link Verifikasi"
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium hover:bg-zinc-50 dark:border-zinc-700"
                              >
                                <Copy className="h-3 w-3" />
                                <span>Link</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditTarget(cert);
                                  setEditName(cert.recipientName);
                                  setEditSerial(cert.serialNumber || '');
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium hover:bg-zinc-50 dark:border-zinc-700"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Koreksi</span>
                              </button>
                              {selectedPortal?.templateSnapshot && (
                                <button
                                  type="button"
                                  disabled={busyCode === cert.code}
                                  onClick={() => void handleReprintPdf(cert)}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300"
                                >
                                  <FileDown className="h-3 w-3" />
                                  <span>PDF</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyCode === cert.code}
                                onClick={() => {
                                  if (cert.status === 'active') {
                                    setRevokeTarget(cert);
                                    setRevokeReason('');
                                  } else {
                                    void executeToggleRevoke(cert);
                                  }
                                }}
                                className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold ${
                                  cert.status === 'active'
                                    ? 'border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/50'
                                }`}
                              >
                                {cert.status === 'active' ? (
                                  <>
                                    <Ban className="h-3 w-3" />
                                    <span>Cabut</span>
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Pulihkan</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Edit / Koreksi Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Koreksi Data Sertifikat"
        subtitle={`Kode: ${editTarget?.code} — Perbaikan otomatis memperbarui halaman verifikasi dan pencarian Portal Peserta.`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium dark:border-zinc-700"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingEdit || !editName.trim()}
              onClick={() => void handleSaveEdit()}
              className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingEdit ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">Nama Penerima</span>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              Nomor Sertifikat (Opsional)
            </span>
            <input
              type="text"
              value={editSerial}
              onChange={(e) => setEditSerial(e.target.value)}
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
        </div>
      </Modal>

      {/* Revoke Certificate Reason Modal */}
      <Modal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Cabut Sertifikat (Revoke)"
        subtitle={`Sertifikat ${revokeTarget?.code} atas nama ${revokeTarget?.recipientName} akan ditandai tidak berlaku pada halaman verifikasi QR.`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium dark:border-zinc-700"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busyCode === revokeTarget?.code}
              onClick={() => revokeTarget && void executeToggleRevoke(revokeTarget, revokeReason)}
              className="h-9 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Konfirmasi Cabut
            </button>
          </>
        }
      >
        <label className="block space-y-1.5 text-xs">
          <span className="font-medium text-zinc-700 dark:text-zinc-300">
            Alasan Pencabutan (ditampilkan di halaman verifikasi)
          </span>
          <input
            type="text"
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            placeholder="Contoh: Kesalahan penerbitan data / digantikan sertifikat baru"
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
          />
        </label>
      </Modal>

      {/* WhatsApp Mass Delivery Modal */}
      {selectedBatch && (
        <WhatsappDeliveryModal
          open={waModalOpen}
          onClose={() => setWaModalOpen(false)}
          batch={selectedBatch}
          certificates={certs}
          onCertificateUpdated={(certCode) => {
            setCerts((prev) =>
              prev.map((c) =>
                c.code === certCode
                  ? { ...c, deliveryStatus: 'sent', deliveryChannel: 'whatsapp' }
                  : c
              )
            );
          }}
        />
      )}
    </div>
  );
}
