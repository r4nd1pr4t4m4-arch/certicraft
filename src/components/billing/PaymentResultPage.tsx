import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Check,
  ArrowRight,
  RotateCcw,
  Wallet,
  LayoutGrid,
  HelpCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import {
  syncMidtransStatusToOrder,
  type MidtransVerifyStatusResult,
} from '@/src/lib/cloud/v3-service';
import type { PaymentRequestRecord } from '@/src/types/cloud';

interface PaymentResultPageProps {
  status: 'success' | 'failed';
  onNavigate: (path: string) => void;
}

function getOrderKindLabel(order: PaymentRequestRecord): string {
  if (order.kind === 'subscription') {
    const tierName = order.targetTier === 'institution' ? 'Instansi / Percetakan' : 'Pro (Individu)';
    const cycleName = order.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';
    return `Langganan ${tierName} (${cycleName})`;
  }
  if (order.kind === 'storage_addon') {
    return `Add-On Kuota Cloud Permanen (+${order.addonMb ?? 0} MB)`;
  }
  if (order.kind === 'bg_quota_addon') {
    return `Add-On Kuota Hapus Background (+${order.addonBgQuota ?? 0} Kuota)`;
  }
  if (order.kind === 'ai_print_quota_addon') {
    return `Add-On Kuota Analisis Dokumen AI (+${order.addonAiPrintQuota ?? 0} Analisis)`;
  }
  if (order.kind === 'wallet_topup') {
    return 'Top-Up Saldo Akun myCertiCraft';
  }
  if (order.kind === 'template_purchase') {
    return `Pembelian Template Publik: ${order.publicTemplateTitle || order.publicTemplateId || ''}`;
  }
  return 'Transaksi myCertiCraft';
}

export function PaymentResultPage({ status, onNavigate }: PaymentResultPageProps) {
  const { user, legal, refreshAccount } = useAccountStore();
  const { toast } = useUiStore();

  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const rawOrderId = (searchParams.get('order_id') || searchParams.get('orderId') || '').trim();
  const orderId = /^[a-zA-Z0-9_-]{4,64}$/.test(rawOrderId) ? rawOrderId : '';
  const transactionStatus = (searchParams.get('transaction_status') || '').trim().toLowerCase();
  const statusCode = (searchParams.get('status_code') || '').trim();

  const [order, setOrder] = useState<PaymentRequestRecord | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [verifyingMidtrans, setVerifyingMidtrans] = useState(false);
  const [midtransCheck, setMidtransCheck] = useState<MidtransVerifyStatusResult | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const effectiveTxStatus = (
    midtransCheck?.found ? midtransCheck.transactionStatus : transactionStatus
  ).toLowerCase();

  const effectiveState: 'success' | 'pending' | 'failed' = (() => {
    if (midtransCheck?.found && midtransCheck.settled) {
      return 'success';
    }
    if (
      status === 'failed' ||
      ['deny', 'cancel', 'expire', 'failure'].includes(effectiveTxStatus) ||
      (statusCode && statusCode !== '200' && statusCode !== '201' && !midtransCheck?.settled)
    ) {
      return 'failed';
    }
    if (effectiveTxStatus === 'pending' || statusCode === '201') {
      return 'pending';
    }
    return 'success';
  })();

  const loadOrder = async () => {
    if (!user || !orderId) return;
    setLoadingOrder(true);
    try {
      const snap = await getDoc(doc(db, 'paymentRequests', orderId));
      if (snap.exists()) {
        setOrder(snap.data() as PaymentRequestRecord);
      }
    } catch {
      // Non-fatal: order details remain hidden if not signed in as owner
    } finally {
      setLoadingOrder(false);
    }
  };

  const checkMidtransLive = async (silent = false) => {
    if (!user || !orderId) return;
    setVerifyingMidtrans(true);
    try {
      const res = await syncMidtransStatusToOrder(orderId);
      setMidtransCheck(res);
      await loadOrder();
      if (!silent) {
        if (res.settled) {
          toast('Status Midtrans terverifikasi LUNAS (Settlement).', 'success');
        } else if (res.found) {
          toast(`Status Midtrans saat ini: ${res.transactionStatus.toUpperCase()}.`, 'info');
        } else {
          toast(res.message || 'Status transaksi belum tersedia di Midtrans.', 'info');
        }
      }
    } catch (err) {
      if (!silent) {
        toast(err instanceof Error ? err.message : 'Gagal memeriksa status Midtrans.', 'error');
      }
    } finally {
      setVerifyingMidtrans(false);
    }
  };

  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  useEffect(() => {
    void loadOrder();
    if (user && orderId) {
      void checkMidtransLive(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, orderId]);

  const handleCopyOrderId = async () => {
    if (!orderId) return;
    try {
      await navigator.clipboard.writeText(orderId);
      setCopiedId(true);
      toast('Kode pesanan disalin.', 'success');
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      toast('Gagal menyalin kode pesanan.', 'error');
    }
  };

  const retryPath =
    order?.kind === 'wallet_topup'
      ? '/dompet'
      : order?.kind === 'template_purchase'
      ? '/galeri'
      : '/paket';

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader
        currentPath={effectiveState === 'failed' ? '/payment/failed' : '/payment/success'}
        onNavigate={onNavigate}
      />

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
        <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          {/* Status Accent Strip */}
          <div
            className={`h-1.5 w-full ${
              effectiveState === 'success'
                ? 'bg-emerald-500'
                : effectiveState === 'pending'
                ? 'bg-amber-500'
                : 'bg-red-500'
            }`}
          />

          <div className="p-6 sm:p-8">
            {/* Icon & Headline */}
            <div className="flex flex-col items-center text-center">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-2xl ${
                  effectiveState === 'success'
                    ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                    : effectiveState === 'pending'
                    ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400'
                    : 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400'
                }`}
              >
                {effectiveState === 'success' ? (
                  <CheckCircle2 className="h-8 w-8" />
                ) : effectiveState === 'pending' ? (
                  <Clock className="h-8 w-8" />
                ) : (
                  <XCircle className="h-8 w-8" />
                )}
              </div>

              <h1 className="mt-4 text-xl font-bold tracking-tight sm:text-2xl [text-wrap:balance]">
                {effectiveState === 'success'
                  ? 'Pembayaran Berhasil Diterima'
                  : effectiveState === 'pending'
                  ? 'Menunggu Penyelesaian Pembayaran'
                  : 'Pembayaran Belum Berhasil'}
              </h1>

              <p className="mt-2 max-w-lg text-xs leading-relaxed text-zinc-600 sm:text-sm dark:text-zinc-400">
                {effectiveState === 'success'
                  ? 'Terima kasih! Pembayaran Midtrans Anda telah tercatat. Status paket, Add-On Cloud, Kuota Hapus Background, Saldo Akun, atau akses template Anda akan aktif segera setelah konfirmasi sistem selesai.'
                  : effectiveState === 'pending'
                  ? 'Instruksi pembayaran Anda telah diterbitkan oleh Midtrans (misalnya Virtual Account, QRIS, atau gerai retail). Selesaikan pembayaran sebelum batas waktu berakhir agar pesanan langsung diproses.'
                  : 'Transaksi Midtrans dibatalkan, kedaluwarsa, atau ditolak oleh penyedia pembayaran. Tidak ada saldo akun myCertiCraft yang terpotong secara permanen untuk transaksi gagal ini.'}
              </p>
            </div>

            {/* Order Details Box */}
            {(orderId || order || loadingOrder) && (
              <div className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-2.5 dark:border-zinc-800">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    Ringkasan Transaksi
                  </span>
                  {orderId && (
                    <button
                      type="button"
                      onClick={() => void handleCopyOrderId()}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <span className="break-all">{orderId}</span>
                      {copiedId ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {loadingOrder ? (
                  <div className="flex items-center gap-2 py-4 text-zinc-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Memuat detail pesanan Anda...</span>
                  </div>
                ) : order ? (
                  <dl className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <dt className="text-zinc-500 dark:text-zinc-400">Item Pesanan</dt>
                      <dd className="text-right font-semibold text-zinc-900 dark:text-zinc-100">
                        {getOrderKindLabel(order)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <dt className="text-zinc-500 dark:text-zinc-400">Nominal Pembayaran</dt>
                      <dd className="font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatIdr(order.finalPayableIdr || order.baseAmountIdr)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <dt className="text-zinc-500 dark:text-zinc-400">Status Pesanan</dt>
                      <dd
                        className={`font-semibold ${
                          order.status === 'approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : order.status === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {order.status === 'approved'
                          ? 'Disetujui & Aktif'
                          : order.status === 'rejected'
                          ? 'Ditolak / Dibatalkan'
                          : 'Menunggu Konfirmasi / Aktivasi'}
                      </dd>
                    </div>
                    {(midtransCheck?.found || order.midtransTransactionStatus) && (
                      <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                        <dt className="text-zinc-500 dark:text-zinc-400">
                          Verifikasi Langsung Midtrans
                        </dt>
                        <dd className="font-mono text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                          {midtransCheck?.found
                            ? `${midtransCheck.transactionStatus}${
                                midtransCheck.paymentType ? ` · ${midtransCheck.paymentType}` : ''
                              }`
                            : `${order.midtransTransactionStatus}${
                                order.midtransPaymentType ? ` · ${order.midtransPaymentType}` : ''
                              }`}
                        </dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <div className="mt-3 space-y-1.5 text-zinc-600 dark:text-zinc-400">
                    {transactionStatus && (
                      <div className="flex items-baseline justify-between gap-2">
                        <span>Status Midtrans</span>
                        <span className="font-mono font-semibold uppercase text-zinc-900 dark:text-zinc-100">
                          {transactionStatus}
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] leading-relaxed">
                      Simpan kode pesanan di atas sebagai referensi apabila Anda memerlukan bantuan
                      verifikasi dari tim dukungan.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Helpful note for Failed state */}
            {effectiveState === 'failed' && (
              <div className="mt-4 rounded-xl border border-red-200/80 bg-red-50/70 p-3.5 text-xs leading-relaxed text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
                <div className="font-semibold">Penyebab umum pembayaran gagal:</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
                  <li>Batas waktu pembayaran QRIS / Virtual Account telah berakhir.</li>
                  <li>Saldo e-wallet / limit kartu tidak mencukupi atau otorisasi 3DS dibatalkan.</li>
                  <li>Jendela pembayaran ditutup sebelum konfirmasi selesai.</li>
                </ul>
              </div>
            )}

            {/* Action Buttons */}
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
              {effectiveState === 'failed' ? (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate(retryPath)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Coba Bayar Lagi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/dompet')}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Lihat Riwayat Pesanan</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('/studio')}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    <LayoutGrid className="h-4 w-4" />
                    <span>Buka Studio myCertiCraft</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/dompet')}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Cek Saldo &amp; Riwayat</span>
                  </button>
                  {orderId && user && (
                    <button
                      type="button"
                      disabled={loadingOrder || verifyingMidtrans}
                      onClick={() => {
                        void refreshAccount();
                        void checkMidtransLive(false);
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          loadingOrder || verifyingMidtrans ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {verifyingMidtrans ? 'Memverifikasi Midtrans...' : 'Cek Status Midtrans'}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Support Footer Note */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-zinc-200 pt-4 text-center text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <HelpCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Butuh bantuan pembayaran? Hubungi</span>
              <a
                href={`mailto:${legal.supportEmail}`}
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {legal.supportEmail}
              </a>
              {legal.whatsappSupport && (
                <>
                  <span>atau WhatsApp</span>
                  <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                    {legal.whatsappSupport}
                  </span>
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
