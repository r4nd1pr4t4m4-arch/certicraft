import React, { useMemo, useState } from 'react';
import {
  Search,
  FileDown,
  Copy,
  Trash2,
  Eye,
  MessageCircle,
  Loader2,
  ReceiptText,
  Printer,
  ClipboardList,
  RotateCcw,
  Wallet,
  Lock,
} from 'lucide-react';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import type {
  PrintCalculatorEntitlements,
  PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import {
  PAYMENT_METHOD_META,
  PAYMENT_STATUS_META,
  QUOTE_STATUS_META,
  type PaymentMethod,
  type PaymentStatus,
  type PrintQuoteRecord,
  type PrintQuoteStatus,
  type PrintShopConfig,
  type PrintUiVisibilityMap,
} from '@/src/lib/print-calculator/types';
import {
  buildWhatsAppDirectUrl,
  formatWhatsAppQuoteSummary,
  generateQuotePdfBlob,
  generateSpkPdfBlob,
} from '@/src/lib/print-calculator/quote-export';
import { Modal } from '@/src/components/ui/Modal';

interface QuoteHistoryTabProps {
  quotes: PrintQuoteRecord[];
  loading: boolean;
  shopConfig: PrintShopConfig | null;
  ownerUnlocked: boolean;
  entitlements: PrintCalculatorEntitlements;
  uiVisibility?: PrintUiVisibilityMap;
  onUpdateStatus: (quoteId: string, status: PrintQuoteStatus) => Promise<void>;
  onUpdatePayment: (
    quoteId: string,
    payload: {
      paymentStatus: PaymentStatus;
      paymentMethod: PaymentMethod;
      paidAmountIdr: number;
      remainingBalanceIdr: number;
      estimatedFinishAt?: string;
      status?: PrintQuoteStatus;
      notes?: string;
    }
  ) => Promise<void>;
  onDeleteQuote: (quoteId: string) => Promise<void>;
  onOpenThermalReceipt: (quote: PrintQuoteRecord) => void;
  onReorderQuote: (quote: PrintQuoteRecord) => void;
  onRequestUpgrade: (featureKey: PrintFeatureKey, detail?: string) => void;
  onToast: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

function formatDateShort(iso?: string): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function QuoteHistoryTab({
  quotes,
  loading,
  shopConfig,
  ownerUnlocked,
  entitlements,
  uiVisibility,
  onUpdateStatus,
  onUpdatePayment,
  onDeleteQuote,
  onOpenThermalReceipt,
  onReorderQuote,
  onRequestUpgrade,
  onToast,
}: QuoteHistoryTabProps) {
  const showPaymentActions = uiVisibility ? uiVisibility.history_payment_actions : true;
  const showThermalSpk = uiVisibility ? uiVisibility.history_thermal_spk : true;
  const showRepeatOrder = uiVisibility ? uiVisibility.history_repeat_order : true;

  const [queryText, setQueryText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PrintQuoteStatus>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [detailQuote, setDetailQuote] = useState<PrintQuoteRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PrintQuoteRecord | null>(null);

  // Payment update modal state
  const [payTarget, setPayTarget] = useState<PrintQuoteRecord | null>(null);
  const [payStatus, setPayStatus] = useState<PaymentStatus>('paid');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payAmountInput, setPayAmountInput] = useState('0');
  const [payFinishInput, setPayFinishInput] = useState('');
  const [payOrderStatus, setPayOrderStatus] = useState<PrintQuoteStatus>('processing');
  const [savingPayment, setSavingPayment] = useState(false);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return quotes.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      const effPay = item.paymentStatus ?? 'unpaid';
      if (showPaymentActions && paymentFilter !== 'all' && effPay !== paymentFilter) return false;
      if (!q) return true;
      return (
        item.quoteNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.customerPhone.toLowerCase().includes(q) ||
        item.profileName.toLowerCase().includes(q) ||
        item.items.some((f) => f.fileName.toLowerCase().includes(q))
      );
    });
  }, [quotes, queryText, statusFilter, paymentFilter, showPaymentActions]);

  const effectiveShopConfig = entitlements.canUseShopBranding ? shopConfig : null;
  const exportTierOptions = useMemo(
    () => ({
      allowShopBranding: entitlements.canUseShopBranding,
      allowPaymentDetails: entitlements.canTrackPayment,
      showFreeWatermark: !entitlements.canUseShopBranding,
    }),
    [entitlements.canUseShopBranding, entitlements.canTrackPayment]
  );
  const canShowOwnerProfit = entitlements.canUseOwnerPinAndHpp && ownerUnlocked;
  const quoteCap = entitlements.maxSavedQuotes;

  const openPaymentModal = (quote: PrintQuoteRecord) => {
    if (!entitlements.canTrackPayment) {
      onRequestUpgrade('payment_tracking');
      return;
    }
    setPayTarget(quote);
    const currentPay = quote.paymentStatus ?? 'unpaid';
    setPayStatus(currentPay === 'unpaid' ? 'paid' : currentPay);
    setPayMethod(quote.paymentMethod ?? 'cash');
    setPayAmountInput(
      String(
        currentPay === 'dp'
          ? quote.paidAmountIdr ?? 0
          : currentPay === 'paid'
            ? quote.grandTotalIdr
            : quote.grandTotalIdr
      )
    );
    setPayFinishInput(toLocalDateTimeInput(quote.estimatedFinishAt));
    setPayOrderStatus(quote.status === 'quoted' ? 'processing' : quote.status);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const total = payTarget.grandTotalIdr;
    const parsedPaid =
      payStatus === 'paid'
        ? total
        : payStatus === 'unpaid'
          ? 0
          : Math.min(total, Math.max(0, Math.round(Number(payAmountInput) || 0)));
    const remaining = Math.max(0, total - parsedPaid);
    const estimatedFinishIso = payFinishInput
      ? new Date(payFinishInput).toISOString()
      : '';

    setSavingPayment(true);
    try {
      await onUpdatePayment(payTarget.id, {
        paymentStatus: payStatus,
        paymentMethod: payMethod,
        paidAmountIdr: parsedPaid,
        remainingBalanceIdr: remaining,
        estimatedFinishAt: estimatedFinishIso,
        status: payOrderStatus,
      });
      if (detailQuote?.id === payTarget.id) {
        setDetailQuote((prev) =>
          prev
            ? {
                ...prev,
                paymentStatus: payStatus,
                paymentMethod: payMethod,
                paidAmountIdr: parsedPaid,
                remainingBalanceIdr: remaining,
                estimatedFinishAt: estimatedFinishIso,
                status: payOrderStatus,
              }
            : null
        );
      }
      setPayTarget(null);
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDownloadPdf = async (quote: PrintQuoteRecord) => {
    setBusyId(quote.id);
    try {
      const blob = await generateQuotePdfBlob(
        quote,
        effectiveShopConfig,
        exportTierOptions
      );
      triggerBlobDownload(blob, `${quote.quoteNumber}.pdf`);
      onToast(`Nota A4 ${quote.quoteNumber}.pdf berhasil diunduh.`, 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal membuat nota PDF.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadSpk = async (quote: PrintQuoteRecord) => {
    if (!entitlements.canExportSpk) {
      onRequestUpgrade('spk_operator');
      return;
    }
    setBusyId(quote.id);
    try {
      const blob = await generateSpkPdfBlob(quote);
      triggerBlobDownload(blob, `SPK_${quote.quoteNumber}.pdf`);
      onToast(`SPK Operator ${quote.quoteNumber} berhasil diunduh (tanpa harga).`, 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal membuat dokumen SPK.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenThermal = (quote: PrintQuoteRecord) => {
    if (!entitlements.canUseThermalReceipt) {
      onRequestUpgrade('thermal_receipt');
      return;
    }
    onOpenThermalReceipt(quote);
  };

  const handleReorder = (quote: PrintQuoteRecord) => {
    if (!entitlements.canRepeatOrder) {
      onRequestUpgrade('repeat_order');
      return;
    }
    onReorderQuote(quote);
  };

  const handleCopyWa = async (quote: PrintQuoteRecord) => {
    try {
      const text = formatWhatsAppQuoteSummary(
        quote,
        effectiveShopConfig,
        exportTierOptions
      );
      await navigator.clipboard.writeText(text);
      onToast('Ringkasan WhatsApp disalin ke clipboard.', 'success');
    } catch {
      onToast('Gagal menyalin ke clipboard.', 'error');
    }
  };

  const handleStatusChange = async (quoteId: string, nextStatus: PrintQuoteStatus) => {
    setBusyId(quoteId);
    try {
      await onUpdateStatus(quoteId, nextStatus);
      if (detailQuote?.id === quoteId) {
        setDetailQuote((prev) => (prev ? { ...prev, status: nextStatus } : null));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await onDeleteQuote(deleteTarget.id);
      if (detailQuote?.id === deleteTarget.id) setDetailQuote(null);
      setDeleteTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Cari no. nota, pelanggan, no. WA, atau nama file..."
              className="h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50/70 pr-3 pl-9 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Production status filter */}
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-950">
              {(['all', 'quoted', 'processing', 'completed', 'cancelled'] as const).map(
                (key) => {
                  const active = statusFilter === key;
                  const label = key === 'all' ? 'Semua Status' : QUOTE_STATUS_META[key].label;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`h-7 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                }
              )}
            </div>

            {/* Payment status filter */}
            {showPaymentActions && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-1 dark:border-zinc-800 dark:bg-zinc-950">
                {(['all', 'unpaid', 'dp', 'paid'] as const).map((key) => {
                  const active = paymentFilter === key;
                  const label =
                    key === 'all'
                      ? 'Semua Bayar'
                      : key === 'dp'
                        ? 'DP'
                        : PAYMENT_STATUS_META[key].label;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPaymentFilter(key)}
                      className={`h-7 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white text-emerald-700 shadow-xs dark:bg-zinc-800 dark:text-emerald-300'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {quoteCap !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <span className="font-mono tabular-nums">
              Kapasitas riwayat paket {entitlements.tierLabel}:{' '}
              <strong
                className={
                  quotes.length >= quoteCap
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-zinc-800 dark:text-zinc-200'
                }
              >
                {quotes.length} / {quoteCap} nota
              </strong>
              {quotes.length > quoteCap
                ? ' · Data lama tetap aman. Hapus nota lama atau upgrade untuk menyimpan transaksi baru.'
                : ''}
            </span>
            {quotes.length >= quoteCap && (
              <button
                type="button"
                onClick={() =>
                  onRequestUpgrade(
                    'saved_quote_limit',
                    `Riwayat tersimpan Anda saat ini ${quotes.length} dari batas ${quoteCap} nota pada paket ${entitlements.tierLabel}.`
                  )
                }
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Tambah Kapasitas Riwayat →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Table / Empty / Loading */}
      {loading ? (
        <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-12 animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/70"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <ReceiptText className="mx-auto h-9 w-9 text-zinc-300 dark:text-zinc-700" />
          <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {quotes.length === 0
              ? 'Belum ada riwayat transaksi tersimpan'
              : 'Tidak ada transaksi yang cocok dengan filter'}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {quotes.length === 0
              ? 'Hitung file di tab Kalkulator lalu tekan Simpan Transaksi agar tercatat otomatis di Cloud.'
              : 'Coba ubah kata kunci pencarian atau filter status pembayaran.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                <th className="px-4 py-3">No. Nota &amp; Tanggal</th>
                <th className="px-3 py-3">Pelanggan</th>
                <th className="px-3 py-3">Ringkasan Dokumen</th>
                <th className="px-3 py-3">Produksi</th>
                <th className="px-3 py-3">Pembayaran</th>
                <th className="px-3 py-3 text-right">Total Bayar</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {filtered.map((q) => {
                const isBusy = busyId === q.id;
                const payStat: PaymentStatus = q.paymentStatus ?? 'unpaid';
                const methodLabel = PAYMENT_METHOD_META[q.paymentMethod ?? 'cash'];
                const remaining =
                  payStat === 'paid'
                    ? 0
                    : payStat === 'dp'
                      ? q.remainingBalanceIdr ?? Math.max(0, q.grandTotalIdr - (q.paidAmountIdr ?? 0))
                      : q.grandTotalIdr;

                return (
                  <tr
                    key={q.id}
                    className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                        {q.quoteNumber}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {formatDateShort(q.createdAt)} · {q.profileName}
                      </div>
                      {q.estimatedFinishAt && (
                        <div className="mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                          Est. selesai: {formatDateShort(q.estimatedFinishAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100">
                        {q.customerName || 'Pelanggan Umum'}
                      </div>
                      {q.customerPhone && (
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {q.customerPhone}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="max-w-[230px] truncate font-medium text-zinc-800 dark:text-zinc-200">
                        {q.items[0]?.fileName || 'Layanan Order'}
                        {q.items.length > 1 ? ` (+${q.items.length - 1} file)` : ''}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        {q.items.length} file · {q.totalSheets} lbr
                        {q.expressEnabled ? ' · Express' : ''}
                        {q.ppnEnabled ? ` · PPN ${q.ppnRatePct ?? 11}%` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <select
                        aria-label={`Status ${q.quoteNumber}`}
                        disabled={isBusy}
                        value={q.status}
                        onChange={(e) =>
                          void handleStatusChange(
                            q.id,
                            e.target.value as PrintQuoteStatus
                          )
                        }
                        className={`h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-semibold focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 ${QUOTE_STATUS_META[q.status].textClass}`}
                      >
                        <option value="quoted">Penawaran</option>
                        <option value="processing">Diproses</option>
                        <option value="completed">Selesai</option>
                        <option value="cancelled">Dibatalkan</option>
                      </select>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className={`font-semibold ${PAYMENT_STATUS_META[payStat].textClass}`}>
                        {PAYMENT_STATUS_META[payStat].label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {methodLabel}
                        {payStat === 'dp' && (
                          <span className="font-mono tabular-nums">
                            {' '}
                            · Sisa {formatIdr(remaining)}
                          </span>
                        )}
                      </div>
                      {showPaymentActions && payStat !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(q)}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          {entitlements.canTrackPayment ? (
                            <Wallet className="h-3 w-3" />
                          ) : (
                            <Lock className="h-3 w-3" />
                          )}
                          Catat Bayar / DP
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right align-top">
                      <div className="font-mono text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                        {formatIdr(q.grandTotalIdr)}
                      </div>
                      {canShowOwnerProfit && typeof q.estimatedProfitIdr === 'number' && (
                        <div className="mt-0.5 font-mono text-[10px] font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                          Laba ±{formatIdr(q.estimatedProfitIdr)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-top">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailQuote(q)}
                          title="Lihat detail nota"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {showThermalSpk && (
                          <button
                            type="button"
                            onClick={() => handleOpenThermal(q)}
                            title={
                              entitlements.canUseThermalReceipt
                                ? 'Cetak Struk Thermal 58mm / 80mm'
                                : 'Struk Thermal 58mm / 80mm (Paket Pro)'
                            }
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                              entitlements.canUseThermalReceipt
                                ? 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                : 'border-dashed border-zinc-200 text-zinc-400 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-500'
                            }`}
                          >
                            {entitlements.canUseThermalReceipt ? (
                              <Printer className="h-3.5 w-3.5" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDownloadPdf(q)}
                          title="Unduh Nota A4 PDF"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {showThermalSpk && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownloadSpk(q)}
                            title={
                              entitlements.canExportSpk
                                ? 'Unduh SPK Operator (Tanpa Harga)'
                                : 'SPK Operator (Paket Instansi)'
                            }
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors disabled:opacity-50 ${
                              entitlements.canExportSpk
                                ? 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
                                : 'border-dashed border-zinc-200 text-zinc-400 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-500'
                            }`}
                          >
                            {entitlements.canExportSpk ? (
                              <ClipboardList className="h-3.5 w-3.5" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        {showRepeatOrder && (
                          <button
                            type="button"
                            onClick={() => handleReorder(q)}
                            title={
                              entitlements.canRepeatOrder
                                ? 'Order Ulang pelanggan & profil ini ke Kasir'
                                : 'Order Ulang 1-Klik (Paket Pro)'
                            }
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                              entitlements.canRepeatOrder
                                ? 'border-indigo-200 text-indigo-600 hover:bg-indigo-50 dark:border-indigo-900/60 dark:text-indigo-400 dark:hover:bg-indigo-950/40'
                                : 'border-dashed border-zinc-200 text-zinc-400 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-500'
                            }`}
                          >
                            {entitlements.canRepeatOrder ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(q)}
                          title="Hapus riwayat"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-rose-600 transition-colors hover:bg-rose-50 dark:border-zinc-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailQuote)}
        onClose={() => setDetailQuote(null)}
        title={detailQuote ? `Detail Nota ${detailQuote.quoteNumber}` : 'Detail Nota'}
        subtitle={
          detailQuote
            ? `${detailQuote.customerName} · ${formatDateShort(detailQuote.createdAt)} · Profil: ${detailQuote.profileName}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          detailQuote ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {showPaymentActions && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal(detailQuote)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                  >
                    {entitlements.canTrackPayment ? (
                      <Wallet className="h-3.5 w-3.5" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                    <span>Update Bayar</span>
                  </button>
                )}
                {showThermalSpk && (
                  <button
                    type="button"
                    onClick={() => handleOpenThermal(detailQuote)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {entitlements.canUseThermalReceipt ? (
                      <Printer className="h-3.5 w-3.5" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                    <span>Thermal</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf(detailQuote)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>Nota A4</span>
                </button>
                {showThermalSpk && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadSpk(detailQuote)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {entitlements.canExportSpk ? (
                      <ClipboardList className="h-3.5 w-3.5" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                    <span>SPK</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyWa(detailQuote)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin WA</span>
                </button>
                <a
                  href={buildWhatsAppDirectUrl(
                    detailQuote.customerPhone,
                    formatWhatsAppQuoteSummary(
                      detailQuote,
                      effectiveShopConfig,
                      exportTierOptions
                    )
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Buka WA</span>
                </a>
              </div>
              <button
                type="button"
                onClick={() => setDetailQuote(null)}
                className="inline-flex h-9 items-center rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Tutup
              </button>
            </div>
          ) : undefined
        }
      >
        {detailQuote && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Pembayaran: </span>
                <strong
                  className={
                    PAYMENT_STATUS_META[detailQuote.paymentStatus ?? 'unpaid'].textClass
                  }
                >
                  {PAYMENT_STATUS_META[detailQuote.paymentStatus ?? 'unpaid'].label}
                </strong>
                <span className="text-zinc-500 dark:text-zinc-400">
                  {' '}
                  · {PAYMENT_METHOD_META[detailQuote.paymentMethod ?? 'cash']}
                </span>
              </div>
              {detailQuote.estimatedFinishAt && (
                <div className="font-medium text-indigo-600 dark:text-indigo-400">
                  Est. Selesai: {formatDateShort(detailQuote.estimatedFinishAt)}
                </div>
              )}
            </div>

            <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {detailQuote.items.map((item, idx) => (
                <div key={`${item.fileName}_${idx}`} className="space-y-1 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {idx + 1}. {item.fileName}
                    </div>
                    <div className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                      {formatIdr(item.fileTotalIdr)}
                    </div>
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {item.paperName} · {item.sideMode === 'duplex' ? 'Dupleks' : 'Satu Sisi'} ·{' '}
                    {item.nupLayoutLabel} · Kualitas {item.printQualityLabel}
                  </div>
                  <div className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                    Hal. {item.pageRangeLabel} ({item.selectedPagesCount} hal.) × {item.copies}{' '}
                    rangkap = {item.totalPhysicalSheets} lbr · Sisi: {item.tierCounts.bw} BW ·{' '}
                    {item.tierCounts.color_low} ≤30% · {item.tierCounts.color_mid} ≤60% ·{' '}
                    {item.tierCounts.color_high} &gt;60%
                  </div>
                  {(item.bwPageRangeSummary || item.colorPageRangeSummary) && (
                    <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                      {item.bwPageRangeSummary ? `Hal BW: ${item.bwPageRangeSummary}` : ''}
                      {item.bwPageRangeSummary && item.colorPageRangeSummary ? ' · ' : ''}
                      {item.colorPageRangeSummary ? `Hal Warna: ${item.colorPageRangeSummary}` : ''}
                    </div>
                  )}
                  {(item.coverLabel ||
                    item.finishingSummary ||
                    item.cuttingSummary ||
                    item.editSummary) && (
                    <div className="text-[11px] text-indigo-700 dark:text-indigo-400">
                      {[
                        item.coverLabel ? `Cover: ${item.coverLabel}` : '',
                        item.finishingSummary ? `Finishing: ${item.finishingSummary}` : '',
                        item.cuttingSummary ? `Potong: ${item.cuttingSummary}` : '',
                        item.editSummary ? `Edit: ${item.editSummary}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {detailQuote.orderExtras.length > 0 && (
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <p className="mb-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                  Layanan Tambahan Order
                </p>
                {detailQuote.orderExtras.map((ex, i) => (
                  <div
                    key={`${ex.label}_${i}`}
                    className="flex items-center justify-between py-0.5 text-zinc-600 dark:text-zinc-300"
                  >
                    <span>
                      {ex.label} ({ex.quantity}×)
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatIdr(ex.subtotalIdr)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>Subtotal Cetak</span>
                <span className="font-mono tabular-nums">
                  {formatIdr(detailQuote.printSubtotalIdr)}
                </span>
              </div>
              {detailQuote.servicesSubtotalIdr > 0 && (
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Cover, Jilid, Finishing &amp; Jasa File</span>
                  <span className="font-mono tabular-nums">
                    {formatIdr(detailQuote.servicesSubtotalIdr)}
                  </span>
                </div>
              )}
              {detailQuote.orderExtrasSubtotalIdr > 0 && (
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Jasa Tambahan Order</span>
                  <span className="font-mono tabular-nums">
                    {formatIdr(detailQuote.orderExtrasSubtotalIdr)}
                  </span>
                </div>
              )}
              {detailQuote.wholesaleDiscountIdr > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Diskon Grosir ({detailQuote.wholesaleDiscountPct}%)</span>
                  <span className="font-mono tabular-nums">
                    -{formatIdr(detailQuote.wholesaleDiscountIdr)}
                  </span>
                </div>
              )}
              {(detailQuote.expressFeeIdr ?? 0) > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>{detailQuote.expressLabel || 'Biaya Express'}</span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(detailQuote.expressFeeIdr ?? 0)}
                  </span>
                </div>
              )}
              {(detailQuote.manualDiscountIdr ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>
                    Diskon Kasir
                    {detailQuote.manualDiscountNote
                      ? ` (${detailQuote.manualDiscountNote})`
                      : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    -{formatIdr(detailQuote.manualDiscountIdr ?? 0)}
                  </span>
                </div>
              )}
              {detailQuote.minOrderAdjustmentIdr > 0 && (
                <div className="flex justify-between text-indigo-700 dark:text-indigo-400">
                  <span>Penyesuaian Minimal Order</span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(detailQuote.minOrderAdjustmentIdr)}
                  </span>
                </div>
              )}
              {(detailQuote.ppnAmountIdr ?? 0) > 0 && (
                <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                  <span>PPN ({detailQuote.ppnRatePct ?? 11}%)</span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(detailQuote.ppnAmountIdr ?? 0)}
                  </span>
                </div>
              )}
              {detailQuote.roundingAdjustmentIdr !== 0 && (
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Pembulatan (Rp{detailQuote.roundingStepIdr})</span>
                  <span className="font-mono tabular-nums">
                    {detailQuote.roundingAdjustmentIdr > 0 ? '+' : '-'}
                    {formatIdr(Math.abs(detailQuote.roundingAdjustmentIdr))}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
                <span>Total Bayar</span>
                <span className="font-mono text-indigo-600 tabular-nums dark:text-indigo-400">
                  {formatIdr(detailQuote.grandTotalIdr)}
                </span>
              </div>
              {detailQuote.paymentStatus === 'dp' && (
                <>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Sudah Dibayar (DP)</span>
                    <span className="font-mono tabular-nums">
                      {formatIdr(detailQuote.paidAmountIdr ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-rose-600 dark:text-rose-400">
                    <span>Sisa Tagihan</span>
                    <span className="font-mono tabular-nums">
                      {formatIdr(detailQuote.remainingBalanceIdr ?? 0)}
                    </span>
                  </div>
                </>
              )}
              {canShowOwnerProfit && typeof detailQuote.estimatedCogsIdr === 'number' && (
                <div className="flex justify-between border-t border-dashed border-zinc-200 pt-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <span>Mode Pemilik · Est. HPP {formatIdr(detailQuote.estimatedCogsIdr)}</span>
                  <span className="font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                    Est. Laba {formatIdr(detailQuote.estimatedProfitIdr ?? 0)}
                  </span>
                </div>
              )}
            </div>

            {detailQuote.notes && (
              <div className="rounded-lg bg-zinc-50 p-3 text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">Catatan:</span>{' '}
                {detailQuote.notes}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Quick Payment / Pelunasan Update Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={payTarget ? `Pembayaran Nota ${payTarget.quoteNumber}` : 'Update Pembayaran'}
        subtitle={
          payTarget
            ? `${payTarget.customerName} · Total Tagihan ${formatIdr(payTarget.grandTotalIdr)}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {payTarget && (
          <form onSubmit={handleSavePayment} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-3 gap-1.5">
              {(['unpaid', 'dp', 'paid'] as PaymentStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setPayStatus(st);
                    if (st === 'paid') setPayAmountInput(String(payTarget.grandTotalIdr));
                    if (st === 'unpaid') setPayAmountInput('0');
                  }}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    payStatus === st
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300'
                  }`}
                >
                  {st === 'dp' ? 'DP / Sebagian' : PAYMENT_STATUS_META[st].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Metode Pembayaran
                </span>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="cash">Tunai</option>
                  <option value="qris">QRIS</option>
                  <option value="transfer">Transfer Bank</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Status Produksi
                </span>
                <select
                  value={payOrderStatus}
                  onChange={(e) => setPayOrderStatus(e.target.value as PrintQuoteStatus)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="quoted">Penawaran</option>
                  <option value="processing">Diproses</option>
                  <option value="completed">Selesai</option>
                  <option value="cancelled">Dibatalkan</option>
                </select>
              </label>
            </div>

            {payStatus === 'dp' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Nominal DP Diterima (Rp)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPayAmountInput(String(Math.round(payTarget.grandTotalIdr * 0.5)))
                    }
                    className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Isi 50%
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  max={payTarget.grandTotalIdr}
                  step={500}
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                />
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>Sisa tagihan setelah DP:</span>
                  <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                    {formatIdr(
                      Math.max(
                        0,
                        payTarget.grandTotalIdr - Math.max(0, Number(payAmountInput) || 0)
                      )
                    )}
                  </span>
                </div>
              </div>
            )}

            <label className="block space-y-1">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Estimasi Selesai (Opsional)
              </span>
              <input
                type="datetime-local"
                value={payFinishInput}
                onChange={(e) => setPayFinishInput(e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {savingPayment && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Simpan Pembayaran</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Riwayat Transaksi?"
        subtitle={
          deleteTarget
            ? `Nota ${deleteTarget.quoteNumber} atas nama ${deleteTarget.customerName} akan dihapus permanen dari Cloud.`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busyId === deleteTarget?.id}
              onClick={() => void handleConfirmDelete()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {busyId === deleteTarget?.id && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>Hapus Permanen</span>
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          Tindakan ini tidak dapat dibatalkan. Pastikan Anda telah mengunduh nota PDF bila
          masih diperlukan untuk arsip.
        </p>
      </Modal>
    </div>
  );
}
