import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Gift,
  Copy,
  Check,
  PlusCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Trash2,
  LogIn,
  Loader2,
  AlertTriangle,
  Globe,
  ExternalLink,
  BarChart3,
  Eye,
  Upload,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import {
  ManualPaymentPanel,
  ManualTransferExactConfirmModal,
  PaymentGuideAndProofModal,
  PaymentProofLightboxModal,
} from '@/src/components/billing/ManualPaymentPanel';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type {
  AccountDeletionRequestRecord,
  ManualPaymentChannelSelection,
  PaymentRequestRecord,
  PublicTemplateRecord,
  ReferralRecord,
} from '@/src/types/cloud';
import {
  calculateDirectExternalCheckout,
  formatFeeRuleBadge,
  formatIdr,
  generateUniquePaymentCode,
  getActiveManualBanks,
} from '@/src/lib/cloud/pricing-engine';
import {
  cancelAccountDeletionRequest,
  fetchUserDeletionRequests,
  fetchUserPaymentRequests,
  fetchUserReferrals,
  submitAccountDeletionRequest,
  submitWalletTopupOrder,
  updatePendingPaymentProof,
} from '@/src/lib/cloud/cloud-service';
import { listCreatorPublicTemplates } from '@/src/lib/cloud/public-gallery-service';

interface WalletReferralPageProps {
  onNavigate: (path: string) => void;
}

export function WalletReferralPage({ onNavigate }: WalletReferralPageProps) {
  const {
    user,
    profile,
    wallet,
    walletTransactions,
    pricing,
    signInWithGoogle,
    refreshAccount,
  } = useAccountStore();
  const { toast } = useUiStore();

  const [orders, setOrders] = useState<PaymentRequestRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [creatorTemplates, setCreatorTemplates] = useState<PublicTemplateRecord[]>([]);
  const [deletionReqs, setDeletionReqs] = useState<AccountDeletionRequestRecord[]>([]);
  const [loadingLists, setLoadingLists] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  // Top-up modal
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState<number>(50000);
  const [topupMethod, setTopupMethod] = useState<'midtrans' | 'manual_transfer'>('manual_transfer');
  const [topupChannel, setTopupChannel] = useState<ManualPaymentChannelSelection | null>(null);
  const [topupRef, setTopupRef] = useState('');
  const [topupUniqueCode, setTopupUniqueCode] = useState<number>(0);
  const [topupExactConfirmOpen, setTopupExactConfirmOpen] = useState(false);
  const [submittingTopup, setSubmittingTopup] = useState(false);

  // Payment Guide & Proof modal + Proof viewer in Order History
  const [guideOrder, setGuideOrder] = useState<PaymentRequestRecord | null>(null);
  const [proofPreviewOrder, setProofPreviewOrder] = useState<PaymentRequestRecord | null>(null);
  const [pendingAutoOpenOrderId, setPendingAutoOpenOrderId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('payOrder');
  });

  // Account Deletion modal (UU PDP 1x24 jam)
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [submittingDelete, setSubmittingDelete] = useState(false);

  const topupChannelLabel = useMemo(() => {
    if (!topupChannel) return 'Transfer Manual';
    if (topupChannel.type === 'qris')
      return pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual';
    const bank = getActiveManualBanks(pricing).find((b) => b.id === topupChannel.bankId);
    return bank ? bank.bankName : 'Transfer Bank Manual';
  }, [topupChannel, pricing]);

  const midtransFeeBadge = formatFeeRuleBadge(
    pricing.midtransFeeType ?? 'fixed',
    pricing.midtransFeeFixedIdr ?? 0,
    pricing.midtransFeePercent ?? 0
  );

  const loadUserLists = useCallback(async () => {
    if (!user) return;
    setLoadingLists(true);
    try {
      const [ord, refs, dels, pubs] = await Promise.all([
        fetchUserPaymentRequests(user.uid),
        fetchUserReferrals(user.uid),
        fetchUserDeletionRequests(user.uid),
        listCreatorPublicTemplates(user.uid),
      ]);
      setOrders(ord);
      setReferrals(refs);
      setDeletionReqs(dels);
      setCreatorTemplates(pubs);
    } catch {
      // Non-fatal
    } finally {
      setLoadingLists(false);
    }
  }, [user]);

  useEffect(() => {
    loadUserLists();
  }, [loadUserLists]);

  // Auto-buka modal Panduan Bayar & Unggah Bukti saat diarahkan dari Checkout (?payOrder=...)
  useEffect(() => {
    if (!pendingAutoOpenOrderId || orders.length === 0) return;
    const found = orders.find((o) => o.id === pendingAutoOpenOrderId);
    if (found) {
      setGuideOrder(found);
      setPendingAutoOpenOrderId(null);
      if (typeof window !== 'undefined' && window.location.search.includes('payOrder=')) {
        window.history.replaceState({}, '', '/dompet');
      }
    }
  }, [pendingAutoOpenOrderId, orders]);

  const referralUrl = profile
    ? `${window.location.origin}/?ref=${encodeURIComponent(profile.referralCode)}`
    : '';

  const handleCopyRef = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedRef(true);
      toast('Tautan referral berhasil disalin.', 'success');
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      toast('Gagal menyalin tautan.', 'error');
    }
  };

  const handleOpenTopupModal = () => {
    setTopupRef('');
    setTopupChannel(null);
    setTopupExactConfirmOpen(false);
    setTopupUniqueCode(generateUniquePaymentCode());
    setTopupOpen(true);
  };

  const topupCleanAmount = Math.max(0, Math.round(topupAmount || 0));
  const topupBreakdown = useMemo(() => {
    if (topupCleanAmount < 10000) return null;
    return calculateDirectExternalCheckout({
      baseAmountIdr: topupCleanAmount,
      pricing,
      paymentMethod: topupMethod,
      manualChannel: topupChannel,
      uniqueCodeIdr: topupUniqueCode,
    });
  }, [topupCleanAmount, pricing, topupMethod, topupChannel, topupUniqueCode]);

  const handleTopupSubmit = async () => {
    if (!user) return;
    setSubmittingTopup(true);
    try {
      const res = await submitWalletTopupOrder({
        uid: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Pengguna',
        amountIdr: topupAmount,
        pricing,
        preferredGateway: topupMethod,
        manualChannel: topupChannel,
        manualReference: topupRef,
        uniqueCodeIdr: topupUniqueCode,
      });
      setTopupExactConfirmOpen(false);
      setTopupOpen(false);
      setTopupRef('');
      await Promise.all([refreshAccount(), loadUserLists()]);
      if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else if (res.order.method === 'manual_transfer') {
        toast(
          `Pesanan Top-Up ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} lalu unggah bukti transfer.`,
          'success'
        );
        setGuideOrder(res.order);
      } else {
        toast(
          `Permintaan Top-Up ${formatIdr(res.order.baseAmountIdr)} tercatat. Menunggu konfirmasi pembayaran.`,
          'success'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat permintaan top-up.', 'error');
    } finally {
      setSubmittingTopup(false);
    }
  };

  const handleTopupPrimaryClick = () => {
    if (topupMethod === 'manual_transfer') {
      if (!topupChannel) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setTopupExactConfirmOpen(true);
      return;
    }
    void handleTopupSubmit();
  };

  const handleSubmitDeletion = async () => {
    if (!user) return;
    setSubmittingDelete(true);
    try {
      await submitAccountDeletionRequest({
        uid: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Pengguna',
        reason: deleteReason,
      });
      setDeleteOpen(false);
      setDeleteReason('');
      await loadUserLists();
      toast('Pengajuan penghapusan akun diterima. Admin akan memverifikasi maksimal 1×24 jam.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengajukan penghapusan akun.', 'error');
    } finally {
      setSubmittingDelete(false);
    }
  };

  const handleCancelDeletion = async (reqId: string) => {
    try {
      await cancelAccountDeletionRequest(reqId);
      await loadUserLists();
      toast('Pengajuan penghapusan akun dibatalkan.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.', 'error');
    }
  };

  const pendingDeletion = deletionReqs.find((d) => d.status === 'pending');

  return (
    <div className="studio-page min-h-screen">
      <AppHeader currentPath="/dompet" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <section className="max-w-2xl border-b border-zinc-200/85 pb-8 sm:max-w-none dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Saldo Akun, Referral &amp; Pengaturan Privasi
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Gunakan Saldo Akun dari Top-Up maupun komisi Referral untuk memotong atau melunasi
              langganan Pro, Instansi, dan Add-On Kuota Cloud.
            </p>
          </div>
        </section>

        {!user ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-20 text-center dark:border-zinc-800 dark:bg-[#131720]/60">
            <Wallet className="h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Masuk untuk Mengakses Saldo &amp; Referral
            </h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
              Dapatkan kode referral unik Anda, pantau komisi yang masuk ke saldo akun, dan kelola
              riwayat pesanan pembayaran.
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
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk dengan Google</span>
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-8">
            {/* Top Row: Wallet + Referral */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Wallet Card */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-6 sm:p-7 lg:col-span-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-500 dark:text-zinc-400">
                      <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Saldo Akun myCertiCraft</span>
                    </div>
                    <div className="mt-2.5 font-mono text-3xl font-bold tracking-tight tabular-nums text-zinc-900 sm:text-[2rem] dark:text-zinc-50">
                      {formatIdr(wallet?.balanceIdr ?? 0)}
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Kredit internal non-tunai untuk pembayaran paket &amp; Add-On Cloud.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenTopupModal}
                    className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Top-Up Saldo</span>
                  </button>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-4 border-t border-zinc-200/80 pt-5 text-xs sm:grid-cols-3 lg:grid-cols-5 dark:border-zinc-800">
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Total Top-Up</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatIdr(wallet?.totalTopupIdr ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Komisi Referral</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                      {formatIdr(wallet?.totalEarnedReferralIdr ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Komisi Kreator</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                      {formatIdr(wallet?.totalEarnedCreatorIdr ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Kode Unik Kembali</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                      {formatIdr(wallet?.totalReturnedUniqueCodeIdr ?? 0)}
                    </div>
                    <div className="text-[10px] text-zinc-400">Non-tunai</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Total Terpakai</div>
                    <div className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatIdr(wallet?.totalSpentIdr ?? 0)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Referral Card */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-6 sm:p-7 lg:col-span-6">
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">
                    <Gift className="h-4 w-4" />
                    <span>Program Referral myCertiCraft</span>
                  </div>
                  <h2 className="mt-2 text-[17px] font-bold tracking-[-0.015em] text-zinc-900 dark:text-zinc-50">
                    Undang Teman, Dapatkan Komisi {pricing.referralCommissionPct}% ke Saldo
                  </h2>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Pengguna baru yang mendaftar lewat tautan Anda mendapat diskon{' '}
                    <strong className="font-semibold text-zinc-800 dark:text-zinc-200">{pricing.referralNewUserDiscountPct}%</strong> di langganan pertama, dan
                    komisi <strong className="font-semibold text-zinc-800 dark:text-zinc-200">{pricing.referralCommissionPct}%</strong> langsung masuk ke Saldo
                    Akun Anda saat pembayaran pertama mereka disetujui.
                  </p>
                </div>

                <div>
                  <div className="mt-5 flex items-center gap-2.5">
                    <input
                      type="text"
                      readOnly
                      value={referralUrl}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200/90 bg-zinc-50 px-3.5 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-200"
                    />
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                    >
                      {copiedRef ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span>{copiedRef ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                    <span>
                      Kode Anda:{' '}
                      <strong className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {profile?.referralCode || '—'}
                      </strong>
                    </span>
                    <span>
                      Terundang:{' '}
                      <strong className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {referrals.length}
                      </strong>
                    </span>
                    <span>
                      Berlangganan:{' '}
                      <strong className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {referrals.filter((r) => r.status === 'converted').length}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Middle Row: Wallet Ledger + Orders */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Wallet Transactions */}
              <div className="studio-surface rounded-2xl p-6 lg:col-span-6">
                <h2 className="text-[15px] font-bold tracking-[-0.01em] text-zinc-900 dark:text-zinc-50">
                  Mutasi Saldo Akun
                </h2>
                {walletTransactions.length === 0 ? (
                  <p className="mt-5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Belum ada mutasi saldo. Lakukan Top-Up atau bagikan tautan referral Anda.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-zinc-200/80 dark:divide-zinc-800/85">
                    {walletTransactions.map((tx) => {
                      const isCredit = tx.amountIdr >= 0;
                      return (
                        <div key={tx.id} className="flex items-center justify-between gap-3.5 py-3.5 text-[13px]">
                          <div className="flex min-w-0 items-start gap-3">
                            {isCredit ? (
                              <ArrowDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            ) : (
                              <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                                {tx.description}
                              </div>
                              <div className="mt-0.5 text-xs text-zinc-500">
                                {tx.type === 'creator_payout'
                                  ? 'Pencairan Komisi Kreator'
                                  : tx.type === 'creator_payout_refund'
                                    ? 'Pengembalian Pencairan'
                                    : tx.type === 'creator_commission'
                                      ? 'Komisi Kreator'
                                      : tx.type === 'referral_commission'
                                        ? 'Komisi Referral'
                                        : tx.type === 'unique_code_refund'
                                          ? 'Pengembalian Kode Unik (Non-Tunai)'
                                          : tx.type === 'topup'
                                            ? 'Top-Up Saldo'
                                            : 'Transaksi Dompet'}
                                {' · '}
                                {new Date(tx.createdAt).toLocaleString('id-ID')}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 font-mono font-semibold tabular-nums ${
                              isCredit
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-700 dark:text-zinc-300'
                            }`}
                          >
                            {isCredit ? '+' : '-'}
                            {formatIdr(Math.abs(tx.amountIdr))}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Payment Orders */}
              <div className="studio-surface rounded-2xl p-6 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-bold tracking-[-0.01em] text-zinc-900 dark:text-zinc-50">
                    Riwayat Pesanan Pembayaran
                  </h2>
                  {loadingLists && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
                </div>
                {orders.length === 0 ? (
                  <p className="mt-5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Belum ada pesanan langganan, Add-On, atau Top-Up.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-zinc-200/80 dark:divide-zinc-800/85">
                    {orders.map((ord) => {
                      const isManualPending =
                        ord.method === 'manual_transfer' && ord.status === 'pending';
                      const hasProof = Boolean(ord.paymentProofDataUrl);

                      return (
                        <div key={ord.id} className="flex items-start justify-between gap-3.5 py-4 text-[13px]">
                          <div className="min-w-0 space-y-1">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {ord.kind === 'wallet_topup'
                                ? 'Top-Up Saldo Akun'
                                : ord.kind === 'storage_addon'
                                  ? `Add-On Cloud +${ord.addonMb} MB`
                                  : ord.kind === 'bg_quota_addon'
                                    ? `Add-On Hapus Background (+${ord.addonBgQuota ?? 0} Kuota)`
                                    : ord.kind === 'ai_print_quota_addon'
                                      ? `Add-On Analisis Dokumen AI (+${ord.addonAiPrintQuota ?? 0} Analisis)`
                                      : ord.kind === 'template_purchase'
                                        ? `Beli Template: ${ord.publicTemplateTitle || 'Galeri Publik'}`
                                        : `Langganan ${ord.targetTier === 'institution' ? 'Instansi' : 'Pro'} (${ord.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan'})`}
                            </div>
                            <div className="font-mono text-xs text-zinc-500">
                              {ord.id} · {new Date(ord.createdAt).toLocaleDateString('id-ID')}
                            </div>
                            {ord.manualBankLabel && (
                              <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                Tujuan: {ord.manualBankLabel}
                              </div>
                            )}
                            {(hasProof || isManualPending) && (
                              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                                {isManualPending && !hasProof && (
                                  <button
                                    type="button"
                                    onClick={() => setGuideOrder(ord)}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                                  >
                                    <Upload className="h-3.5 w-3.5" />
                                    Bayar &amp; Unggah Bukti
                                  </button>
                                )}
                                {hasProof && (
                                  <button
                                    type="button"
                                    onClick={() => setProofPreviewOrder(ord)}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    Lihat Bukti
                                  </button>
                                )}
                                {isManualPending && hasProof && (
                                  <button
                                    type="button"
                                    onClick={() => setGuideOrder(ord)}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                                  >
                                    <Upload className="h-3.5 w-3.5" />
                                    Panduan &amp; Ganti Bukti
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="font-mono text-[13.5px] font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
                              {formatIdr(ord.finalPayableIdr > 0 ? ord.finalPayableIdr : ord.walletUsedIdr)}
                            </div>
                            {(ord.transactionFeeIdr ?? 0) > 0 && (
                              <div className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                                Biaya tx {formatIdr(ord.transactionFeeIdr ?? 0)}
                              </div>
                            )}
                            {(ord.uniqueCodeIdr ?? 0) > 0 && (
                              <div className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                                Kode unik {formatIdr(ord.uniqueCodeIdr ?? 0)}
                                {ord.status === 'approved' ? ' (kembali)' : ''}
                              </div>
                            )}
                            <div
                              className={`mt-1 text-xs font-semibold ${
                                ord.status === 'approved'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : ord.status === 'rejected'
                                    ? 'text-red-600 dark:text-red-400'
                                    : isManualPending && hasProof
                                      ? 'text-indigo-600 dark:text-indigo-400'
                                      : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {ord.status === 'approved'
                                ? 'Disetujui'
                                : ord.status === 'rejected'
                                  ? 'Ditolak'
                                  : isManualPending && !hasProof
                                    ? 'Menunggu Bukti Transfer'
                                    : isManualPending && hasProof
                                      ? 'Menunggu Verifikasi Admin'
                                      : 'Menunggu Verifikasi'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Creator Public Templates & Earnings */}
            <section className="studio-surface rounded-2xl p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200/80 pb-5 dark:border-zinc-800">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                    <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Karya &amp; Komisi Galeri Publik ({creatorTemplates.length})</span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Template yang telah disetujui tetap tayang dan terus menghasilkan komisi ke
                    Saldo Akun Anda bahkan bila masa langganan sempat kedaluwarsa.
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    Syarat pencairan komisi: min. 5 template publik · 5 undangan baru · 3
                    undangan berlangganan Pro/Instansi.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/kreator')}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <BarChart3 className="h-4 w-4" />
                    <span>Pencairan Komisi Kreator</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/galeri')}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-zinc-50 px-4 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    <span>Buka Galeri Publik</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {creatorTemplates.length === 0 ? (
                <p className="mt-5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Anda belum membagikan template ke Galeri Publik. Buka Dashboard Studio lalu klik
                  ikon bola dunia (Bagikan ke Galeri) pada kartu template orisinal Anda.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-zinc-200/80 text-[13px] dark:divide-zinc-800">
                  {creatorTemplates.map((ct) => (
                    <div
                      key={ct.id}
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        {ct.thumbnailDataUrl && (
                          <img
                            src={ct.thumbnailDataUrl}
                            alt={ct.title}
                            className="h-12 w-16 shrink-0 rounded-lg border border-zinc-200 bg-zinc-50 object-contain dark:border-zinc-700"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                            {ct.title}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {ct.accessType === 'paid'
                              ? `Berbayar ${formatIdr(ct.priceIdr)}`
                              : 'Gratis (Insentif Platform)'}{' '}
                            · Dipakai {ct.usageCount}× · Terjual {ct.purchaseCount}×
                          </div>
                          {ct.status === 'rejected' && ct.rejectionReason && (
                            <div className="mt-1 text-xs text-red-600 dark:text-red-400">
                              Catatan Kurator: {ct.rejectionReason}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-1">
                        <span className="font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                          +{formatIdr(ct.totalEarnedIdr)}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            ct.status === 'approved'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ct.status === 'rejected'
                                ? 'text-red-600 dark:text-red-400'
                                : ct.status === 'hidden'
                                  ? 'text-zinc-500'
                                  : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {ct.status === 'approved'
                            ? 'Tayang di Galeri'
                            : ct.status === 'rejected'
                              ? 'Ditolak Kurator'
                              : ct.status === 'hidden'
                                ? 'Disembunyikan'
                                : 'Menunggu Review Admin'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* UU PDP Account Deletion Section */}
            <section className="studio-surface rounded-2xl p-6 sm:p-7">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                    <Trash2 className="h-4 w-4 text-red-600 dark:text-red-400" />
                    <span>Hak Penghapusan Akun &amp; Data Cloud (UU PDP No. 27/2022)</span>
                  </div>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Anda berhak meminta penghapusan permanen atas profil akun, template Cloud, dan
                    data batch sertifikat Anda. Admin akan memverifikasi dan memproses permohonan
                    maksimal dalam <strong>1×24 jam kerja</strong>.
                  </p>
                </div>

                {pendingDeletion ? (
                  <div className="flex flex-col items-start gap-2.5 sm:items-end">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <Clock className="h-4 w-4" />
                      <span>Pengajuan Hapus Sedang Diverifikasi (1×24 Jam)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCancelDeletion(pendingDeletion.id)}
                      className="h-9 rounded-xl border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      Batalkan Pengajuan
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    className="h-10 shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 text-[13px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                  >
                    Ajukan Hapus Akun
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Top-Up Modal */}
      <Modal
        open={topupOpen && !topupExactConfirmOpen}
        onClose={() => setTopupOpen(false)}
        title="Top-Up Saldo Akun myCertiCraft"
        subtitle="Saldo akun digunakan untuk membayar atau memotong biaya langganan, Add-On, dan Template Galeri."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTopupOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={
                submittingTopup ||
                topupAmount < 10000 ||
                (topupMethod === 'manual_transfer' && !topupChannel)
              }
              onClick={handleTopupPrimaryClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingTopup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {topupMethod === 'manual_transfer' && !topupChannel
                  ? 'Pilih Tujuan Transfer Dulu'
                  : 'Buat Pesanan'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-zinc-700 dark:text-zinc-300">
              Pilih Nominal Top-Up
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {[25000, 50000, 100000, 250000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setTopupAmount(amt)}
                  className={`h-9 rounded-lg border font-mono font-semibold tabular-nums ${
                    topupAmount === amt
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/30 dark:text-indigo-300'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  {formatIdr(amt)}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={10000}
              step={5000}
              value={topupAmount}
              onChange={(e) => setTopupAmount(Number(e.target.value) || 0)}
              className="mt-2.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTopupMethod('midtrans')}
              className={`rounded-lg border p-2.5 text-left font-semibold ${
                topupMethod === 'midtrans'
                  ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                  : 'border-zinc-200 dark:border-zinc-800'
              }`}
            >
              <div>Midtrans</div>
              {midtransFeeBadge !== 'Gratis' && (
                <div className="text-[10px] font-normal text-zinc-500">
                  Biaya: {midtransFeeBadge}
                </div>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTopupMethod('manual_transfer')}
              className={`rounded-lg border p-2.5 text-left font-semibold ${
                topupMethod === 'manual_transfer'
                  ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                  : 'border-zinc-200 dark:border-zinc-800'
              }`}
            >
              <div>Transfer Manual</div>
              <div className="text-[10px] font-normal text-zinc-500">Bank / QRIS</div>
            </button>
          </div>

          {/* Ringkasan Nominal, Biaya Transaksi & Kode Unik Top-Up */}
          {topupBreakdown && (
            <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex justify-between">
                <span className="text-zinc-500">Nominal Saldo Masuk</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatIdr(topupBreakdown.baseAmountIdr)}
                </span>
              </div>
              {topupBreakdown.transactionFeeIdr > 0 && (
                <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                  <span>Biaya Transaksi ({topupBreakdown.transactionFeeRuleLabel})</span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(topupBreakdown.transactionFeeIdr)}
                  </span>
                </div>
              )}
              {topupBreakdown.qrisWaivedUnderThreshold && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Biaya Transaksi QRIS</span>
                  <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
                </div>
              )}
              {topupBreakdown.uniqueCodeIdr > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
                  <span className="font-mono font-semibold tabular-nums">
                    +{formatIdr(topupBreakdown.uniqueCodeIdr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
                <span>Total Bayar</span>
                <span className="font-mono text-indigo-600 tabular-nums dark:text-indigo-400">
                  {formatIdr(topupBreakdown.finalPayableIdr)}
                </span>
              </div>
              {topupBreakdown.uniqueCodeIdr > 0 && (
                <p className="pt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Kode unik (Rp 100 – Rp 1.999) akan otomatis masuk kembali ke Saldo Akun Anda
                  (kredit non-tunai) setelah top-up disetujui.
                </p>
              )}
            </div>
          )}

          {topupMethod === 'manual_transfer' && topupBreakdown && (
            <ManualPaymentPanel
              pricing={pricing}
              selectedChannel={topupChannel}
              onSelectChannel={setTopupChannel}
              finalPayableIdr={topupBreakdown.finalPayableIdr}
              transactionFeeIdr={topupBreakdown.transactionFeeIdr}
              transactionFeeRuleLabel={topupBreakdown.transactionFeeRuleLabel}
              qrisWaivedUnderThreshold={topupBreakdown.qrisWaivedUnderThreshold}
              manualReference={topupRef}
              onManualReferenceChange={setTopupRef}
              referencePlaceholder="Nama pengirim / berita transfer (opsional)"
            />
          )}
        </div>
      </Modal>

      <ManualTransferExactConfirmModal
        open={topupOpen && topupExactConfirmOpen && Boolean(topupBreakdown)}
        itemLabel={`Top-Up Saldo Akun ${formatIdr(topupBreakdown?.baseAmountIdr ?? topupCleanAmount)}`}
        channelLabel={topupChannelLabel}
        finalPayableIdr={topupBreakdown?.finalPayableIdr ?? 0}
        transactionFeeIdr={topupBreakdown?.transactionFeeIdr ?? 0}
        uniqueCodeIdr={topupBreakdown?.uniqueCodeIdr ?? 0}
        submitting={submittingTopup}
        onCancel={() => setTopupExactConfirmOpen(false)}
        onConfirm={() => void handleTopupSubmit()}
      />

      <PaymentGuideAndProofModal
        order={guideOrder}
        pricing={pricing}
        onClose={() => setGuideOrder(null)}
        onSubmitProof={async (payload) => {
          await updatePendingPaymentProof(payload);
          await loadUserLists();
          toast(
            'Bukti transfer berhasil dikirim. Menunggu verifikasi Admin.',
            'success'
          );
        }}
      />

      <PaymentProofLightboxModal
        order={proofPreviewOrder}
        onClose={() => setProofPreviewOrder(null)}
      />

      {/* Account Deletion Confirmation Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Ajukan Penghapusan Akun & Data Cloud?"
        subtitle="Sesuai UU PDP No. 27/2022, pengajuan Anda akan diverifikasi Admin maksimal 1×24 jam."
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submittingDelete}
              onClick={handleSubmitDeletion}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {submittingDelete && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Kirim Pengajuan Hapus</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="flex items-start gap-2.5 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Setelah diproses, template Cloud, riwayat terbit, portal peserta, dan sisa saldo non-tunai
              pada akun ini akan dihapus permanen. Pastikan Anda sudah mencadangkan template ke{' '}
              <code>.certpack</code>.
            </span>
          </div>
          <div>
            <label className="block font-medium text-zinc-700 dark:text-zinc-300">
              Alasan penghapusan (opsional)
            </label>
            <textarea
              rows={3}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Contoh: Sudah tidak membutuhkan akun Cloud..."
              className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
