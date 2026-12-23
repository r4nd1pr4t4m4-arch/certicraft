import React, { useEffect, useState } from 'react';
import { Printer, FileDown, Loader2 } from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import {
  formatDateTimeId,
  generateThermalReceiptPdfBlob,
  printThermalReceiptDirect,
} from '@/src/lib/print-calculator/quote-export';
import {
  PAYMENT_METHOD_META,
  PAYMENT_STATUS_META,
  type PrintQuoteRecord,
  type PrintShopConfig,
  type ThermalWidthMm,
} from '@/src/lib/print-calculator/types';

interface ThermalReceiptModalProps {
  open: boolean;
  onClose: () => void;
  quote: PrintQuoteRecord | null;
  shopConfig: PrintShopConfig | null;
}

export function ThermalReceiptModal({
  open,
  onClose,
  quote,
  shopConfig,
}: ThermalReceiptModalProps) {
  const [widthMm, setWidthMm] = useState<ThermalWidthMm>(
    shopConfig?.defaultThermalWidthMm === 80 ? 80 : 58
  );
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (open && shopConfig?.defaultThermalWidthMm) {
      setWidthMm(shopConfig.defaultThermalWidthMm === 80 ? 80 : 58);
    }
  }, [open, shopConfig?.defaultThermalWidthMm]);

  if (!quote) return null;

  const payStatus = quote.paymentStatus ?? 'unpaid';
  const methodLabel = PAYMENT_METHOD_META[quote.paymentMethod ?? 'cash'];

  const handleDownloadThermalPdf = async () => {
    setExportingPdf(true);
    try {
      const blob = await generateThermalReceiptPdfBlob(quote, widthMm, shopConfig);
      triggerBlobDownload(blob, `Struk_${widthMm}mm_${quote.quoteNumber}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pratinjau & Cetak Struk Thermal"
      subtitle="Pilih ukuran kertas printer kasir (58mm atau 80mm), lalu cetak langsung atau unduh PDF presisi."
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Width switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-lg">
            <button
              type="button"
              onClick={() => setWidthMm(58)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                widthMm === 58
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              Thermal 58mm (Mini)
            </button>
            <button
              type="button"
              onClick={() => setWidthMm(80)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                widthMm === 80
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              Thermal 80mm (Standar)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadThermalPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              PDF {widthMm}mm
            </button>
            <button
              type="button"
              onClick={() => printThermalReceiptDirect(quote, widthMm, shopConfig)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Langsung
            </button>
          </div>
        </div>

        {/* Receipt live preview paper */}
        <div className="bg-slate-100 dark:bg-zinc-950 rounded-xl p-4 flex justify-center overflow-y-auto max-h-[60vh]">
          <div
            className={`bg-white text-black font-mono tabular-nums p-4 border border-slate-200 shadow-xs ${
              widthMm === 80 ? 'w-[302px] text-[11px]' : 'w-[228px] text-[10px]'
            }`}
          >
            {shopConfig?.shopLogoDataUrl && (
              <div className="flex justify-center mb-1.5">
                <img
                  src={shopConfig.shopLogoDataUrl}
                  alt="Logo Toko"
                  referrerPolicy="no-referrer"
                  className="max-h-10 max-w-[70%] object-contain"
                />
              </div>
            )}
            <div className="text-center font-bold text-xs uppercase tracking-tight">
              {quote.shopName || 'PERCETAKAN DIGITAL'}
            </div>
            {quote.shopAddress && (
              <div className="text-center text-[9.5px] leading-snug text-neutral-700">
                {quote.shopAddress}
              </div>
            )}
            {quote.shopPhone && (
              <div className="text-center text-[9.5px] text-neutral-700">
                WA: {quote.shopPhone}
              </div>
            )}

            <div className="border-t border-dashed border-neutral-400 my-2" />

            <div className="space-y-0.5">
              <div className="flex justify-between font-bold">
                <span>Nota</span>
                <span>{quote.quoteNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Tgl</span>
                <span>{formatDateTimeId(quote.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Plg</span>
                <span className="truncate max-w-[65%] text-right">
                  {quote.customerName || 'Umum'}
                </span>
              </div>
              {quote.estimatedFinishAt && (
                <div className="flex justify-between">
                  <span>Selesai</span>
                  <span>{formatDateTimeId(quote.estimatedFinishAt)}</span>
                </div>
              )}
            </div>

            <div className="border-t border-dashed border-neutral-400 my-2" />

            <div className="space-y-2">
              {quote.items.map((it, idx) => (
                <div key={`${it.fileName}-${idx}`}>
                  <div className="font-bold leading-tight break-words">
                    {idx + 1}. {it.fileName}
                  </div>
                  <div className="text-[9px] text-neutral-700">
                    {it.paperName} · {it.sideMode === 'duplex' ? '2 Sisi' : '1 Sisi'} ·{' '}
                    {it.copies}× ({it.totalPhysicalSheets} lbr)
                  </div>
                  {(it.coverLabel || it.finishingSummary) && (
                    <div className="text-[9px] text-neutral-700">
                      {[it.coverLabel, it.finishingSummary].filter(Boolean).join(', ')}
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>
                      BW:{it.tierCounts.bw} W:
                      {it.tierCounts.color_low +
                        it.tierCounts.color_mid +
                        it.tierCounts.color_high}
                    </span>
                    <span>{formatIdr(it.fileTotalIdr)}</span>
                  </div>
                </div>
              ))}
            </div>

            {quote.orderExtras.length > 0 && (
              <>
                <div className="border-t border-dashed border-neutral-400 my-2" />
                {quote.orderExtras.map((ex, i) => (
                  <div key={i} className="flex justify-between">
                    <span className="truncate pr-2">
                      {ex.label} ({ex.quantity}×)
                    </span>
                    <span>{formatIdr(ex.subtotalIdr)}</span>
                  </div>
                ))}
              </>
            )}

            <div className="border-t border-dashed border-neutral-400 my-2" />
            <div className="space-y-0.5">
              {quote.wholesaleDiscountIdr > 0 && (
                <div className="flex justify-between">
                  <span>Grosir {quote.wholesaleDiscountPct}%</span>
                  <span>-{formatIdr(quote.wholesaleDiscountIdr)}</span>
                </div>
              )}
              {(quote.expressFeeIdr ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>Express</span>
                  <span>+{formatIdr(quote.expressFeeIdr ?? 0)}</span>
                </div>
              )}
              {(quote.manualDiscountIdr ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>Diskon</span>
                  <span>-{formatIdr(quote.manualDiscountIdr ?? 0)}</span>
                </div>
              )}
              {(quote.ppnAmountIdr ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>PPN {quote.ppnRatePct ?? 11}%</span>
                  <span>+{formatIdr(quote.ppnAmountIdr ?? 0)}</span>
                </div>
              )}
            </div>

            <div className="border-t border-black my-1.5" />
            <div className="flex justify-between font-bold text-xs">
              <span>TOTAL</span>
              <span>{formatIdr(quote.grandTotalIdr)}</span>
            </div>
            <div className="flex justify-between mt-0.5">
              <span>Status</span>
              <span>
                {PAYMENT_STATUS_META[payStatus].label} ({methodLabel})
              </span>
            </div>
            {payStatus === 'dp' && (
              <>
                <div className="flex justify-between">
                  <span>DP Dibayar</span>
                  <span>{formatIdr(quote.paidAmountIdr ?? 0)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>SISA BAYAR</span>
                  <span>{formatIdr(quote.remainingBalanceIdr ?? 0)}</span>
                </div>
              </>
            )}

            {shopConfig?.shopQrisDataUrl && payStatus !== 'paid' && (
              <div className="mt-2 pt-2 border-t border-dashed border-neutral-400 text-center">
                <div className="font-bold text-[9.5px] mb-1">SCAN QRIS</div>
                <img
                  src={shopConfig.shopQrisDataUrl}
                  alt="QRIS Pembayaran"
                  referrerPolicy="no-referrer"
                  className="mx-auto w-28 h-auto object-contain"
                />
              </div>
            )}

            {shopConfig?.shopBankName && shopConfig?.shopBankAccount && (
              <div className="text-center text-[9px] mt-1.5 text-neutral-700">
                Rek: {shopConfig.shopBankName} {shopConfig.shopBankAccount}
                {shopConfig.shopBankHolder ? ` a.n. ${shopConfig.shopBankHolder}` : ''}
              </div>
            )}

            <div className="border-t border-dashed border-neutral-400 my-2" />
            <div className="text-center text-[9px] text-neutral-700 leading-snug">
              {quote.shopFooterNote || 'Terima kasih telah mencetak bersama kami!'}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
