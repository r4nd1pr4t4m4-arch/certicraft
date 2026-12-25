import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  QrCode,
  Trash2,
  Upload,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type {
  ManualBankAccountConfig,
  ManualPaymentChannelSelection,
  PaymentRequestRecord,
  PricingConfig,
} from '@/src/types/cloud';
import {
  formatFeeRuleBadge,
  formatIdr,
  getActiveManualBanks,
  getEffectiveManualBanks,
  isManualQrisAvailable,
  MANUAL_QRIS_FEE_THRESHOLD_IDR,
} from '@/src/lib/cloud/pricing-engine';
import {
  compressPaymentImageFile,
  triggerDataUrlDownload,
} from '@/src/lib/cloud/payment-image-utils';

interface ManualPaymentPanelProps {
  pricing: PricingConfig;
  selectedChannel: ManualPaymentChannelSelection | null;
  onSelectChannel: (channel: ManualPaymentChannelSelection | null) => void;
  finalPayableIdr: number;
  transactionFeeIdr: number;
  transactionFeeRuleLabel?: string;
  qrisWaivedUnderThreshold?: boolean;
  manualReference?: string;
  onManualReferenceChange?: (value: string) => void;
  referencePlaceholder?: string;
}

export const ManualPaymentPanel: React.FC<ManualPaymentPanelProps> = ({
  pricing,
  selectedChannel,
  onSelectChannel,
  finalPayableIdr,
  transactionFeeIdr,
  transactionFeeRuleLabel,
  qrisWaivedUnderThreshold = false,
  manualReference,
  onManualReferenceChange,
  referencePlaceholder = 'Nama pengirim / catatan transfer (opsional)',
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState<{ src: string; title: string } | null>(null);

  const activeBanks = getActiveManualBanks(pricing);
  const qrisAvailable = isManualQrisAvailable(pricing);
  const qrisFeeBadge = formatFeeRuleBadge(
    pricing.manualQrisFeeType ?? 'fixed',
    pricing.manualQrisFeeFixedIdr ?? 0,
    pricing.manualQrisFeePercent ?? 0
  );

  const dropdownValue =
    selectedChannel?.type === 'qris' && qrisAvailable
      ? 'qris'
      : selectedChannel?.type === 'bank' && activeBanks.some((b) => b.id === selectedChannel.bankId)
        ? `bank:${selectedChannel.bankId}`
        : '';

  const selectedBank: ManualBankAccountConfig | null =
    selectedChannel?.type === 'bank'
      ? activeBanks.find((b) => b.id === selectedChannel.bankId) ?? null
      : null;

  const isQrisSelected = selectedChannel?.type === 'qris' && qrisAvailable;

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleSelectChange = (value: string) => {
    if (!value) {
      onSelectChannel(null);
      return;
    }
    if (value === 'qris') {
      onSelectChannel({ type: 'qris' });
      return;
    }
    if (value.startsWith('bank:')) {
      onSelectChannel({ type: 'bank', bankId: value.slice(5) });
    }
  };

  return (
    <div className="space-y-3.5">
      {/* 1. Dropdown Pilih Tujuan Transfer Manual (Hanya Nama Bank / QRIS) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="manual-transfer-channel-select"
            className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200"
          >
            Pilih Tujuan Transfer Manual
          </label>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {activeBanks.length} Bank{qrisAvailable ? ' · QRIS' : ''}
          </span>
        </div>

        {activeBanks.length === 0 && !qrisAvailable ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
            Admin belum mengaktifkan rekening bank atau QRIS tujuan transfer manual.
          </div>
        ) : (
          <select
            id="manual-transfer-channel-select"
            value={dropdownValue}
            onChange={(e) => handleSelectChange(e.target.value)}
            className="h-10 w-full rounded-xl border border-zinc-300 bg-white px-3.5 text-[13px] font-medium text-zinc-900 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            <option value="">-- Pilih Bank / QRIS Tujuan --</option>
            {activeBanks.map((bank) => (
              <option key={bank.id} value={`bank:${bank.id}`}>
                {bank.bankName}
              </option>
            ))}
            {qrisAvailable && (
              <option value="qris">
                {pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual'}
              </option>
            )}
          </select>
        )}

        {!selectedBank && !isQrisSelected && (activeBanks.length > 0 || qrisAvailable) && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Pilih bank atau QRIS tujuan di atas untuk melihat rincian rekening dan biaya transaksi
            yang dikenakan.
          </p>
        )}
      </div>

      {/* 2A. Rincian Bank Terpilih (Baru muncul setelah dipilih di dropdown) */}
      {selectedBank && (
        <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {selectedBank.bankName}
              </span>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
              {transactionFeeIdr > 0
                ? `Biaya: +${formatIdr(transactionFeeIdr)}`
                : 'Biaya: Gratis'}
            </span>
          </div>

          <div className="space-y-1.5 border-t border-indigo-200/70 pt-2.5 text-xs dark:border-indigo-800/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Nomor Rekening</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold tabular-nums text-slate-900 select-all dark:text-white">
                  {selectedBank.accountNumber || '—'}
                </span>
                {selectedBank.accountNumber && (
                  <button
                    type="button"
                    onClick={() => handleCopy(`acct_${selectedBank.id}`, selectedBank.accountNumber)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {copiedKey === `acct_${selectedBank.id}` ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Salin
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {selectedBank.accountHolder && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Atas Nama</span>
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {selectedBank.accountHolder}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Biaya Transaksi ({formatFeeRuleBadge(
                  selectedBank.feeType,
                  selectedBank.feeFixedIdr,
                  selectedBank.feePercent
                )})
              </span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {transactionFeeIdr > 0 ? `+${formatIdr(transactionFeeIdr)}` : 'Rp 0 (Gratis)'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 2B. Rincian QRIS Terpilih (Baru muncul setelah dipilih di dropdown) */}
      {isQrisSelected && pricing.manualQrisImageDataUrl && (
        <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <QrCode className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual'}
              </span>
            </div>
            <span
              className={`shrink-0 text-[11px] font-semibold ${
                qrisWaivedUnderThreshold || transactionFeeIdr === 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-indigo-700 dark:text-indigo-300'
              }`}
            >
              {qrisWaivedUnderThreshold
                ? 'Gratis (≤ Rp 499.999)'
                : transactionFeeIdr > 0
                  ? `Biaya: +${formatIdr(transactionFeeIdr)}`
                  : 'Biaya: Gratis'}
            </span>
          </div>

          <div className="flex flex-col items-center gap-3 border-t border-indigo-200/70 pt-3 sm:flex-row dark:border-indigo-800/50">
            <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5">
              <img
                src={pricing.manualQrisImageDataUrl}
                alt="QRIS Pembayaran Transfer Manual"
                className="h-36 w-36 cursor-zoom-in object-contain"
                onClick={() =>
                  setZoomImage({
                    src: pricing.manualQrisImageDataUrl!,
                    title: pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual',
                  })
                }
              />
            </div>
            <div className="flex-1 space-y-2 text-center sm:text-left">
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                Scan langsung via m-Banking / e-Wallet. Ketentuan biaya QRIS ({qrisFeeBadge}) hanya
                berlaku jika total akhir setelah biaya QRIS &gt;{' '}
                <strong className="font-mono tabular-nums">
                  {formatIdr(MANUAL_QRIS_FEE_THRESHOLD_IDR)}
                </strong>
                .
              </p>
              <div className="text-[11px] text-slate-700 dark:text-slate-200">
                Biaya dikenakan:{' '}
                <strong className="font-mono tabular-nums">
                  {transactionFeeIdr > 0
                    ? `+${formatIdr(transactionFeeIdr)} (${transactionFeeRuleLabel || qrisFeeBadge})`
                    : 'Rp 0 (Gratis)'}
                </strong>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <button
                  type="button"
                  onClick={() =>
                    setZoomImage({
                      src: pricing.manualQrisImageDataUrl!,
                      title: pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual',
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  Perbesar QRIS
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerDataUrlDownload(
                      pricing.manualQrisImageDataUrl!,
                      'QRIS-myCertiCraft.png'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh QRIS
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {pricing.manualQrisNote && (selectedBank || isQrisSelected) && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Catatan Admin: {pricing.manualQrisNote}
        </p>
      )}

      {/* Catatan Pengirim Opsional */}
      {onManualReferenceChange && (selectedBank || isQrisSelected) && (
        <input
          type="text"
          value={manualReference ?? ''}
          onChange={(e) => onManualReferenceChange(e.target.value)}
          placeholder={referencePlaceholder}
          maxLength={140}
          className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
      )}

      {/* Info ringkas alur unggah bukti di Riwayat */}
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
        <span>
          Setelah menekan <strong>Buat Pesanan</strong>, Anda akan langsung diarahkan ke{' '}
          <strong>Riwayat Pembayaran</strong> untuk menyelesaikan transfer sebesar{' '}
          <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
            {formatIdr(finalPayableIdr)}
          </strong>{' '}
          dan mengunggah bukti transfer.
        </span>
      </div>

      {/* Lightbox Zoom Lokal QRIS */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setZoomImage(null)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {zoomImage.title}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerDataUrlDownload(zoomImage.src, `${zoomImage.title}.png`)}
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  title="Unduh gambar"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomImage(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              <img
                src={zoomImage.src}
                alt={zoomImage.title}
                className="max-h-[68vh] max-w-full rounded-lg bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// POPUP KONFIRMASI PROFESIONAL: PERINGATAN WAJIB TRANSFER SAMA PERSIS
// ============================================================================

export interface ManualTransferExactConfirmModalProps {
  open: boolean;
  itemLabel: string;
  channelLabel: string;
  finalPayableIdr: number;
  transactionFeeIdr: number;
  uniqueCodeIdr: number;
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ManualTransferExactConfirmModal: React.FC<ManualTransferExactConfirmModalProps> = ({
  open,
  itemLabel,
  channelLabel,
  finalPayableIdr,
  transactionFeeIdr,
  uniqueCodeIdr,
  submitting = false,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-[3px] sm:p-6"
      onClick={() => !submitting && onCancel()}
    >
      <div
        className="animate-modal-enter flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-2xl shadow-zinc-950/20 dark:border-zinc-800 dark:bg-[#131720] dark:shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3.5 border-b border-zinc-200/80 px-5 py-4 sm:px-6 sm:py-5 dark:border-zinc-800">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-bold leading-snug text-zinc-900 dark:text-zinc-50">
              Wajib Transfer Sama Persis Hingga Digit Terakhir
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Mohon periksa ketentuan pembayaran Transfer Manual sebelum pesanan dibuat.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Tutup konfirmasi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Ringkasan Tagihan Exact */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {itemLabel} · {channelLabel}
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-indigo-600 dark:text-indigo-400">
              {formatIdr(finalPayableIdr)}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {transactionFeeIdr > 0 && (
                <span>
                  Termasuk biaya tx{' '}
                  <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    {formatIdr(transactionFeeIdr)}
                  </strong>
                </span>
              )}
              {uniqueCodeIdr > 0 && (
                <span>
                  Kode unik{' '}
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    +{formatIdr(uniqueCodeIdr)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Peringatan Utama */}
          <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 leading-relaxed text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
            <p>
              Pembayaran via <strong>{channelLabel}</strong>{' '}
              <strong>wajib sama persis hingga digit terakhir total tagihan</strong> (
              <strong className="font-mono tabular-nums">{formatIdr(finalPayableIdr)}</strong>).
            </p>
            <p className="text-amber-900 dark:text-amber-200">
              Apabila nominal yang ditransfer berbeda, maka akan dikenakan{' '}
              <strong>penyesuaian saldo yang masuk ke akun Anda</strong> atau{' '}
              <strong>tagihan tambahan yang wajib Anda bayar</strong> sebelum pembayaran disetujui
              oleh Admin.
            </p>
          </div>

          {uniqueCodeIdr > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                Kode unik sebesar{' '}
                <strong className="font-mono tabular-nums">{formatIdr(uniqueCodeIdr)}</strong> akan{' '}
                <strong>otomatis masuk kembali ke Saldo Akun Anda</strong> (kredit internal
                non-tunai) setelah pembayaran berhasil dan disetujui.
              </span>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            Setelah klik <strong>Lanjut Buat Pesanan</strong>, Anda akan diarahkan langsung ke{' '}
            <strong>Riwayat Pembayaran</strong> untuk menyalin rekening / scan QRIS dan mengunggah
            bukti transfer.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-zinc-200/80 bg-zinc-50/80 px-5 py-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-900/50">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="h-10 rounded-xl border border-zinc-300 bg-white px-4 text-[13px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onConfirm}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            <span>{submitting ? 'Membuat Pesanan...' : 'Lanjut Buat Pesanan'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODAL PANDUAN BAYAR & UNGGAH BUKTI TRANSFER (DI HALAMAN RIWAYAT)
// ============================================================================

interface PaymentGuideAndProofModalProps {
  order: PaymentRequestRecord | null;
  pricing: PricingConfig;
  onClose: () => void;
  onSubmitProof: (params: {
    orderId: string;
    paymentProofDataUrl: string;
    paymentProofFileName: string;
    paymentReference?: string;
  }) => Promise<void>;
}

function getOrderKindTitle(order: PaymentRequestRecord): string {
  if (order.kind === 'wallet_topup') return 'Top-Up Saldo Akun';
  if (order.kind === 'storage_addon') return `Add-On Cloud +${order.addonMb ?? 0} MB`;
  if (order.kind === 'bg_quota_addon')
    return `Add-On Hapus Background (+${order.addonBgQuota ?? 0} Kuota)`;
  if (order.kind === 'ai_print_quota_addon')
    return `Add-On Analisis Dokumen AI (+${order.addonAiPrintQuota ?? 0} Analisis)`;
  if (order.kind === 'template_purchase')
    return `Beli Template: ${order.publicTemplateTitle || 'Galeri Publik'}`;
  return `Langganan ${order.targetTier === 'institution' ? 'Instansi' : 'Pro'} (${
    order.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan'
  })`;
}

export const PaymentGuideAndProofModal: React.FC<PaymentGuideAndProofModalProps> = ({
  order,
  pricing,
  onClose,
  onSubmitProof,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [proofUrl, setProofUrl] = useState('');
  const [proofName, setProofName] = useState('');
  const [reference, setReference] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState<{ src: string; title: string } | null>(null);

  useEffect(() => {
    if (!order) return;
    setProofUrl(order.paymentProofDataUrl ?? '');
    setProofName(order.paymentProofFileName ?? '');
    setReference(order.paymentReference ?? '');
    setUploadError(null);
  }, [order?.id, order?.paymentProofDataUrl, order?.paymentProofFileName, order?.paymentReference]);

  if (!order) return null;

  const allBanks = getEffectiveManualBanks(pricing);
  const matchedBank =
    order.manualChannelType === 'qris'
      ? null
      : (order.manualBankId
          ? allBanks.find((b) => b.id === order.manualBankId)
          : undefined) ?? null;

  const isQrisOrder = order.manualChannelType === 'qris';
  const qrisImage = pricing.manualQrisImageDataUrl;
  const isPending = order.status === 'pending';

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setCompressing(true);
    try {
      const compressed = await compressPaymentImageFile(file, {
        maxDimension: 1280,
        maxDataUrlChars: 420000,
        whiteBackground: false,
      });
      setProofUrl(compressed.dataUrl);
      setProofName(compressed.fileName);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal memproses gambar bukti transfer.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSave = async () => {
    if (!proofUrl) {
      setUploadError('Silakan unggah gambar bukti transfer terlebih dahulu.');
      return;
    }
    setSaving(true);
    setUploadError(null);
    try {
      await onSubmitProof({
        orderId: order.id,
        paymentProofDataUrl: proofUrl,
        paymentProofFileName: proofName || 'bukti-transfer.jpg',
        paymentReference: reference.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal menyimpan bukti transfer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-[3px] sm:p-6"
      onClick={() => !saving && onClose()}
    >
      <div
        className="animate-modal-enter flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-2xl shadow-zinc-950/20 dark:border-zinc-800 dark:bg-[#131720] dark:shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 sm:px-6 sm:py-5 dark:border-zinc-800">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-zinc-900 dark:text-zinc-50">
              Panduan Bayar &amp; Unggah Bukti Transfer
            </h3>
            <p className="mt-1 truncate text-xs text-zinc-500 dark:text-zinc-400">
              {getOrderKindTitle(order)} · <span className="font-mono">{order.id}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-5 text-xs sm:px-6">
          {/* Zona 1: Nominal Exact + Rincian Tujuan Pembayaran */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Total Tagihan Exact (Wajib Sama Persis)
                </div>
                <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-indigo-700 dark:text-indigo-300">
                  {formatIdr(order.finalPayableIdr)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('guide_exact', String(order.finalPayableIdr))}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
              >
                {copiedKey === 'guide_exact' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Nominal</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-indigo-200/70 pt-2.5 text-[11px] text-slate-600 dark:border-indigo-800/50 dark:text-slate-300">
              {(order.transactionFeeIdr ?? 0) > 0 && (
                <span>
                  Biaya transaksi:{' '}
                  <strong className="font-mono tabular-nums">
                    {formatIdr(order.transactionFeeIdr ?? 0)}
                  </strong>
                </span>
              )}
              {(order.uniqueCodeIdr ?? 0) > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  Kode unik:{' '}
                  <strong className="font-mono tabular-nums">
                    +{formatIdr(order.uniqueCodeIdr ?? 0)}
                  </strong>{' '}
                  (kembali ke Saldo Akun saat disetujui)
                </span>
              )}
            </div>
          </div>

          {/* Detail Rekening Bank atau Gambar QRIS */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              {isQrisOrder ? (
                <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              ) : (
                <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              )}
              <span>
                {isQrisOrder
                  ? pricing.manualQrisLabel?.trim() || order.manualBankLabel || 'QRIS Transfer Manual'
                  : matchedBank?.bankName || 'Rekening Bank Tujuan'}
              </span>
            </div>

            {isQrisOrder ? (
              qrisImage ? (
                <div className="flex flex-col items-center gap-3 pt-1 sm:flex-row">
                  <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5">
                    <img
                      src={qrisImage}
                      alt="QRIS Pembayaran Transfer Manual"
                      className="h-40 w-40 cursor-zoom-in object-contain"
                      onClick={() =>
                        setZoomImage({
                          src: qrisImage,
                          title: pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual',
                        })
                      }
                    />
                  </div>
                  <div className="flex-1 space-y-2 text-center sm:text-left">
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      Scan QRIS di samping via aplikasi m-Banking atau e-Wallet, lalu masukkan nominal
                      persis{' '}
                      <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatIdr(order.finalPayableIdr)}
                      </strong>
                      .
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: qrisImage,
                            title: pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                        Perbesar QRIS
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerDataUrlDownload(qrisImage, 'QRIS-myCertiCraft.png')
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh QRIS
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Gambar QRIS sedang tidak tersedia. Tujuan tercatat: {order.manualBankLabel || 'QRIS'}.
                </p>
              )
            ) : matchedBank ? (
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Nomor Rekening
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900 select-all dark:text-white">
                      {matchedBank.accountNumber || '—'}
                    </span>
                    {matchedBank.accountNumber && (
                      <button
                        type="button"
                        onClick={() => handleCopy('guide_acct', matchedBank.accountNumber)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {copiedKey === 'guide_acct' ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            Tersalin
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Salin
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
                {matchedBank.accountHolder && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Atas Nama</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {matchedBank.accountHolder}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {order.manualBankLabel || 'Transfer Manual sesuai instruksi Admin.'}
              </p>
            )}
          </div>

          {/* Pengingat Ringkas Nominal Exact */}
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Transfer <strong>wajib sama persis hingga digit terakhir</strong>. Selisih nominal
              akan dikenakan penyesuaian saldo yang masuk ke akun atau tagihan tambahan sebelum
              disetujui Admin.
            </span>
          </div>

          {/* Zona 2: Unggah / Ganti Bukti Transfer */}
          <div className="space-y-2 border-t border-slate-200 pt-3.5 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                <span>Unggah Bukti Transfer</span>
              </label>
              <span className="text-[11px] text-slate-400">JPG / PNG / WebP</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelected}
              className="hidden"
            />

            {proofUrl ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800/70 dark:bg-emerald-950/20">
                <img
                  src={proofUrl}
                  alt="Preview bukti transfer"
                  onClick={() =>
                    setZoomImage({
                      src: proofUrl,
                      title: proofName || 'Bukti Transfer',
                    })
                  }
                  className="h-16 w-16 shrink-0 cursor-zoom-in rounded-lg border border-slate-200 bg-white object-cover dark:border-slate-700"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{proofName || 'Bukti transfer siap'}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Klik gambar untuk memperbesar.
                  </p>
                  {isPending && (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={compressing || saving}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Upload className="h-3 w-3" />
                        Ganti Gambar
                      </button>
                      {!order.paymentProofDataUrl && (
                        <button
                          type="button"
                          disabled={compressing || saving}
                          onClick={() => {
                            setProofUrl('');
                            setProofName('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={compressing || saving || !isPending}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-5 text-center transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/20"
              >
                {compressing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Mengompresi gambar bukti transfer...
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="h-5 w-5 text-indigo-500" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Klik untuk unggah screenshot / foto bukti transfer
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Pesanan baru dapat disetujui Admin setelah bukti transfer berhasil diunggah
                    </span>
                  </>
                )}
              </button>
            )}

            {isPending && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Nama Pengirim / Catatan Transfer (Opsional)
                </label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  maxLength={140}
                  placeholder="Contoh: Transfer dari BCA a.n. Budi Santoso"
                  className="h-9 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            )}

            {uploadError && (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                {uploadError}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-zinc-200/80 bg-zinc-50/80 px-5 py-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-900/50">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-10 rounded-xl border border-zinc-300 bg-white px-4 text-[13px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            Tutup
          </button>
          {isPending && (
            <button
              type="button"
              disabled={saving || compressing || !proofUrl}
              onClick={handleSave}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>
                {saving
                  ? 'Mengirim...'
                  : order.paymentProofDataUrl
                    ? 'Simpan Bukti Baru'
                    : 'Kirim Bukti Transfer'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Lightbox Zoom Lokal */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
          onClick={() => setZoomImage(null)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {zoomImage.title}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerDataUrlDownload(zoomImage.src, `${zoomImage.title}.png`)}
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  title="Unduh gambar"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomImage(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              <img
                src={zoomImage.src}
                alt={zoomImage.title}
                className="max-h-[68vh] max-w-full rounded-lg bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// LIGHTBOX VERIFIKASI BUKTI TRANSFER (ADMIN & PRATINJAU PENGGUNA)
// ============================================================================

interface PaymentProofLightboxModalProps {
  order: PaymentRequestRecord | null;
  onClose: () => void;
  onApprove?: (order: PaymentRequestRecord) => void;
  onReject?: (order: PaymentRequestRecord) => void;
  busy?: boolean;
}

export const PaymentProofLightboxModal: React.FC<PaymentProofLightboxModalProps> = ({
  order,
  onClose,
  onApprove,
  onReject,
  busy = false,
}) => {
  if (!order) return null;

  const missingProofLock = order.method === 'manual_transfer' && !order.paymentProofDataUrl;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-[3px] sm:p-6"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200/90 bg-white shadow-2xl shadow-zinc-950/20 dark:border-zinc-800 dark:bg-[#131720] dark:shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200/80 px-5 py-4 sm:px-6 dark:border-zinc-800">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-zinc-900 dark:text-zinc-50">
              Bukti Transfer — Pesanan #{order.id.slice(-8)}
            </h3>
            <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
              {order.userName || order.userEmail} ({order.userEmail})
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {order.paymentProofDataUrl && (
              <button
                type="button"
                onClick={() =>
                  triggerDataUrlDownload(
                    order.paymentProofDataUrl!,
                    order.paymentProofFileName || `bukti-${order.id.slice(-8)}.jpg`
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">Total Tagihan Exact</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatIdr(order.finalPayableIdr)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">Biaya Transaksi</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {formatIdr(order.transactionFeeIdr ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">Kode Unik (Kembali)</div>
              <div className="mt-0.5 font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{formatIdr(order.uniqueCodeIdr ?? 0)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="text-[10px] text-slate-500">Status</div>
              <div className="mt-0.5 font-bold capitalize text-slate-800 dark:text-slate-100">
                {order.status}
              </div>
            </div>
          </div>

          {(order.manualBankLabel || order.paymentReference) && (
            <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              {order.manualBankLabel && (
                <div>
                  <span className="text-slate-500">Tujuan: </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {order.manualBankLabel}
                  </span>
                </div>
              )}
              {order.paymentReference && (
                <div>
                  <span className="text-slate-500">Catatan / Ref: </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {order.paymentReference}
                  </span>
                </div>
              )}
              {order.paymentProofUploadedAt && (
                <div className="text-[11px] text-slate-400">
                  Diunggah: {new Date(order.paymentProofUploadedAt).toLocaleString('id-ID')}
                </div>
              )}
            </div>
          )}

          <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-slate-200 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-950">
            {order.paymentProofDataUrl ? (
              <img
                src={order.paymentProofDataUrl}
                alt={`Bukti transfer ${order.id}`}
                className="max-h-[55vh] max-w-full rounded-lg bg-white object-contain shadow-xs"
              />
            ) : (
              <p className="text-xs text-slate-500">
                Pengguna belum mengunggah bukti transfer untuk pesanan ini.
              </p>
            )}
          </div>
        </div>

        {order.status === 'pending' && (onApprove || onReject) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            {missingProofLock ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>Persetujuan dikunci hingga pengguna mengunggah bukti transfer.</span>
              </span>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              {onReject && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onReject(order)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-100 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-200 disabled:opacity-50 dark:bg-rose-900/40 dark:text-rose-300 dark:hover:bg-rose-900/60"
                >
                  <XCircle className="h-4 w-4" />
                  Tolak Pesanan
                </button>
              )}
              {onApprove && (
                <button
                  type="button"
                  disabled={busy || missingProofLock}
                  title={
                    missingProofLock
                      ? 'Menunggu pengguna mengunggah bukti transfer terlebih dahulu'
                      : undefined
                  }
                  onClick={() => onApprove(order)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {missingProofLock ? (
                    <Lock className="h-4 w-4" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Verifikasi &amp; Setujui
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
