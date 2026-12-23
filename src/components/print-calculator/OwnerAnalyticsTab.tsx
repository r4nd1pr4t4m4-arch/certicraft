'use client';

import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowUpRight,
  BarChart3,
  Download,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import type {
  PrintCalculatorEntitlements,
  PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';
import { formatDateTimeId } from '@/src/lib/print-calculator/quote-export';
import {
  PAYMENT_METHOD_META,
  PAYMENT_STATUS_META,
  QUOTE_STATUS_META,
  type PaymentMethod,
  type PrintQuoteRecord,
  type PrintUiVisibilityMap,
} from '@/src/lib/print-calculator/types';

type PeriodPreset = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';

interface OwnerAnalyticsTabProps {
  ownerUnlocked: boolean;
  hasPinConfigured: boolean;
  quotes: PrintQuoteRecord[];
  entitlements: PrintCalculatorEntitlements;
  uiVisibility?: PrintUiVisibilityMap;
  onRequestUnlock: () => void;
  onLockOwner: () => void;
  onRequestUpgrade: (featureKey: PrintFeatureKey, detail?: string) => void;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function toDateInputValue(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function OwnerAnalyticsTab({
  ownerUnlocked,
  hasPinConfigured,
  quotes,
  entitlements,
  uiVisibility,
  onRequestUnlock,
  onLockOwner,
  onRequestUpgrade,
}: OwnerAnalyticsTabProps) {
  const showExportButtons = uiVisibility ? uiVisibility.analytics_export_buttons : true;
  const [period, setPeriod] = useState<PeriodPreset>('30d');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toDateInputValue(d);
  });
  const [toDate, setToDate] = useState(() => toDateInputValue(new Date()));
  const [excludeCancelled, setExcludeCancelled] = useState(true);

  const filteredQuotes = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfToday = startOfToday + 86_400_000 - 1;

    let minTs = 0;
    let maxTs = Number.MAX_SAFE_INTEGER;

    if (period === 'today') {
      minTs = startOfToday;
      maxTs = endOfToday;
    } else if (period === '7d') {
      minTs = startOfToday - 6 * 86_400_000;
      maxTs = endOfToday;
    } else if (period === '30d') {
      minTs = startOfToday - 29 * 86_400_000;
      maxTs = endOfToday;
    } else if (period === 'month') {
      minTs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      maxTs = endOfToday;
    } else if (period === 'custom') {
      minTs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
      maxTs = toDate
        ? new Date(`${toDate}T23:59:59.999`).getTime()
        : Number.MAX_SAFE_INTEGER;
    }

    return quotes.filter((q) => {
      if (excludeCancelled && q.status === 'cancelled') return false;
      const ts = new Date(q.createdAt).getTime();
      if (!Number.isFinite(ts)) return false;
      return ts >= minTs && ts <= maxTs;
    });
  }, [quotes, period, fromDate, toDate, excludeCancelled]);

  const metrics = useMemo(() => {
    let grossRevenue = 0;
    let totalCogs = 0;
    let totalProfit = 0;
    let totalSheets = 0;
    let totalReceivables = 0;
    let totalCollected = 0;

    const methodBreakdown: Record<PaymentMethod, { count: number; amount: number }> = {
      cash: { count: 0, amount: 0 },
      qris: { count: 0, amount: 0 },
      transfer: { count: 0, amount: 0 },
    };

    const dailyMap = new Map<
      string,
      { dateKey: string; label: string; revenue: number; profit: number; orders: number }
    >();

    for (const q of filteredQuotes) {
      const rev = q.grandTotalIdr || 0;
      const cogs = q.estimatedCogsIdr ?? 0;
      const profit =
        typeof q.estimatedProfitIdr === 'number'
          ? q.estimatedProfitIdr
          : Math.max(0, rev - cogs);

      grossRevenue += rev;
      totalCogs += cogs;
      totalProfit += profit;
      totalSheets += q.totalSheets || 0;

      const payStatus = q.paymentStatus ?? 'unpaid';
      const paid =
        payStatus === 'paid'
          ? rev
          : payStatus === 'dp'
            ? q.paidAmountIdr ?? 0
            : 0;
      const remaining = Math.max(0, rev - paid);
      totalCollected += paid;
      totalReceivables += remaining;

      const method: PaymentMethod = q.paymentMethod ?? 'cash';
      methodBreakdown[method].count += 1;
      methodBreakdown[method].amount += paid;

      const d = new Date(q.createdAt);
      const dateKey = Number.isFinite(d.getTime())
        ? toDateInputValue(d)
        : q.createdAt.slice(0, 10);
      const label = Number.isFinite(d.getTime())
        ? d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
        : dateKey;

      const bucket = dailyMap.get(dateKey) || {
        dateKey,
        label,
        revenue: 0,
        profit: 0,
        orders: 0,
      };
      bucket.revenue += rev;
      bucket.profit += profit;
      bucket.orders += 1;
      dailyMap.set(dateKey, bucket);
    }

    const marginPct =
      grossRevenue > 0 ? Math.round((totalProfit / grossRevenue) * 1000) / 10 : 0;

    const dailySeries = Array.from(dailyMap.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(-14);

    return {
      orderCount: filteredQuotes.length,
      grossRevenue,
      totalCogs,
      totalProfit,
      marginPct,
      totalSheets,
      totalCollected,
      totalReceivables,
      methodBreakdown,
      dailySeries,
    };
  }, [filteredQuotes]);

  const buildLedgerRows = () =>
    filteredQuotes.map((q) => {
      const payStatus = q.paymentStatus ?? 'unpaid';
      const paid =
        payStatus === 'paid'
          ? q.grandTotalIdr
          : payStatus === 'dp'
            ? q.paidAmountIdr ?? 0
            : 0;
      const remaining = Math.max(0, q.grandTotalIdr - paid);
      const cogs = q.estimatedCogsIdr ?? 0;
      const profit =
        typeof q.estimatedProfitIdr === 'number'
          ? q.estimatedProfitIdr
          : Math.max(0, q.grandTotalIdr - cogs);

      return {
        'No. Nota': q.quoteNumber,
        Tanggal: formatDateTimeId(q.createdAt),
        Pelanggan: q.customerName || 'Pelanggan Umum',
        'No. WA': q.customerPhone || '',
        'Profil Harga': q.profileName,
        'Status Produksi': QUOTE_STATUS_META[q.status]?.label ?? q.status,
        'Status Bayar': PAYMENT_STATUS_META[payStatus].label,
        'Metode Bayar': PAYMENT_METHOD_META[q.paymentMethod ?? 'cash'],
        'Jumlah File': q.items.length,
        'Lembar Fisik': q.totalSheets,
        'Express (Rp)': q.expressFeeIdr ?? 0,
        'Diskon Grosir (Rp)': q.wholesaleDiscountIdr ?? 0,
        'Diskon Kasir (Rp)': q.manualDiscountIdr ?? 0,
        'PPN (Rp)': q.ppnAmountIdr ?? 0,
        'Omzet / Total (Rp)': q.grandTotalIdr,
        'Sudah Dibayar (Rp)': paid,
        'Piutang / Sisa (Rp)': remaining,
        'Estimasi HPP (Rp)': cogs,
        'Estimasi Laba (Rp)': profit,
      };
    });

  const handleExportXlsx = () => {
    const ledger = buildLedgerRows();
    const summarySheetRows = [
      { Metrik: 'Periode Laporan', Nilai: period.toUpperCase() },
      { Metrik: 'Jumlah Transaksi', Nilai: metrics.orderCount },
      { Metrik: 'Total Lembar Fisik', Nilai: metrics.totalSheets },
      { Metrik: 'Omzet Kotor (Rp)', Nilai: metrics.grossRevenue },
      { Metrik: 'Kas Masuk / Terbayar (Rp)', Nilai: metrics.totalCollected },
      { Metrik: 'Piutang / Sisa DP (Rp)', Nilai: metrics.totalReceivables },
      { Metrik: 'Estimasi HPP (Rp)', Nilai: metrics.totalCogs },
      { Metrik: 'Estimasi Laba Bersih (Rp)', Nilai: metrics.totalProfit },
      { Metrik: 'Margin Rata-rata (%)', Nilai: metrics.marginPct },
    ];

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summarySheetRows);
    const wsLedger = XLSX.utils.json_to_sheet(ledger);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');
    XLSX.utils.book_append_sheet(wb, wsLedger, 'Transaksi');

    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    downloadBlob(blob, `Laporan_Cetak_${toDateInputValue(new Date())}.xlsx`);
  };

  const handleExportCsv = () => {
    const ledger = buildLedgerRows();
    const ws = XLSX.utils.json_to_sheet(ledger);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `Laporan_Cetak_${toDateInputValue(new Date())}.csv`);
  };

  if (entitlements.analyticsAccess === 'none') {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-zinc-100">
          Laporan Keuangan &amp; Analitik Omzet
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
          Pantau grafik omzet harian, total lembar tercetak, kas masuk per metode bayar, dan piutang DP mulai paket Pro. Analisis HPP, laba bersih, serta ekspor pembukuan Excel/CSV tersedia di paket Instansi / Percetakan.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => onRequestUpgrade('analytics_report')}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <span>Lihat Manfaat &amp; Upgrade Paket</span>
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  const canSeeProfitAndExport = entitlements.analyticsAccess === 'full';

  if (canSeeProfitAndExport && !ownerUnlocked) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-zinc-100">
          Laporan Omzet, HPP &amp; Laba Dilindungi PIN Pemilik
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
          Data modal kertas, tinta (HPP), margin per transaksi, piutang DP, dan ekspor pembukuan Excel disembunyikan dari tampilan kasir harian.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={onRequestUnlock}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <ShieldCheck className="h-4 w-4" />
            {hasPinConfigured ? 'Buka Mode Pemilik (Masukkan PIN)' : 'Buat PIN & Buka Mode Pemilik'}
          </button>
        </div>
      </div>
    );
  }

  const maxDailyRevenue = Math.max(
    1,
    ...metrics.dailySeries.map((d) =>
      canSeeProfitAndExport ? Math.max(d.revenue, d.profit) : d.revenue
    )
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-zinc-800 dark:bg-zinc-950">
              {(
                [
                  ['today', 'Hari Ini'],
                  ['7d', '7 Hari'],
                  ['30d', '30 Hari'],
                  ['month', 'Bulan Ini'],
                  ['all', 'Semua'],
                  ['custom', 'Rentang Tanggal'],
                ] as Array<[PeriodPreset, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPeriod(id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    period === id
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {period === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                />
              </div>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 pl-1 text-xs text-slate-600 dark:text-zinc-400">
              <input
                type="checkbox"
                checked={excludeCancelled}
                onChange={(e) => setExcludeCancelled(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Kecualikan dibatalkan
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSeeProfitAndExport ? (
              <>
                {showExportButtons && (
                  <>
                    <button
                      type="button"
                      onClick={handleExportXlsx}
                      disabled={filteredQuotes.length === 0}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-40"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Ekspor Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={filteredQuotes.length === 0}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onLockOwner}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Kunci Pemilik
                </button>
              </>
            ) : showExportButtons ? (
              <>
                <button
                  type="button"
                  onClick={() => onRequestUpgrade('analytics_profit_export')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-indigo-700 dark:hover:text-indigo-300"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Ekspor Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => onRequestUpgrade('analytics_profit_export')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-indigo-700 dark:hover:text-indigo-300"
                >
                  <Lock className="h-3.5 w-3.5" />
                  CSV
                </button>
              </>
            ) : null}
          </div>
        </div>

        {!canSeeProfitAndExport && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-zinc-800 dark:text-zinc-400">
            <span>
              Mode <strong className="font-semibold text-slate-900 dark:text-zinc-100">Ringkasan Omzet (Paket Pro)</strong> aktif tanpa PIN. Estimasi HPP, Laba Bersih, Margin %, dan Ekspor Excel/CSV tersedia di paket Instansi / Percetakan.
            </span>
            <button
              type="button"
              onClick={() => onRequestUpgrade('analytics_profit_export')}
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <span>Buka Analisis Laba &amp; Ekspor</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 5 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Omzet Kotor
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-zinc-100">
            {formatIdr(metrics.grossRevenue)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            {metrics.orderCount} transaksi · Kas masuk {formatIdr(metrics.totalCollected)}
          </p>
        </div>

        {canSeeProfitAndExport ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              Estimasi HPP (Modal)
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-800 dark:text-zinc-200">
              {formatIdr(metrics.totalCogs)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
              Kertas, tinta &amp; beban jasa
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onRequestUpgrade('analytics_profit_export')}
            className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3.5 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-zinc-700 dark:bg-zinc-950/60 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/20"
          >
            <p className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              <span>Estimasi HPP (Modal)</span>
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-700 dark:text-zinc-300">
              Khusus Instansi
            </p>
            <p className="mt-0.5 text-[11px] text-indigo-600 dark:text-indigo-400">
              Lihat pratinjau fitur →
            </p>
          </button>
        )}

        {canSeeProfitAndExport ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              Estimasi Laba Bersih
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatIdr(metrics.totalProfit)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
              Margin rata-rata {metrics.marginPct.toFixed(1)}%
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onRequestUpgrade('analytics_profit_export')}
            className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3.5 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-zinc-700 dark:bg-zinc-950/60 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/20"
          >
            <p className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              <span>Estimasi Laba Bersih</span>
              <Lock className="h-3.5 w-3.5 text-slate-400" />
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-700 dark:text-zinc-300">
              Khusus Instansi
            </p>
            <p className="mt-0.5 text-[11px] text-indigo-600 dark:text-indigo-400">
              Margin bersih &amp; PIN Pemilik →
            </p>
          </button>
        )}

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Total Lembar Fisik
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {metrics.totalSheets.toLocaleString('id-ID')} lbr
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            Volume kertas tercetak
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Piutang / Sisa DP
          </p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              metrics.totalReceivables > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-900 dark:text-zinc-100'
            }`}
          >
            {formatIdr(metrics.totalReceivables)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            Belum dibayar atau menunggu pelunasan
          </p>
        </div>
      </div>

      {/* Chart & Payment Method Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {canSeeProfitAndExport
                  ? 'Tren Omzet & Estimasi Laba Harian'
                  : 'Tren Omzet Harian'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Maksimal 14 hari aktif terakhir dalam periode terpilih
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500" />
                Omzet
              </span>
              {canSeeProfitAndExport && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                  Laba Bersih
                </span>
              )}
            </div>
          </div>

          {metrics.dailySeries.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center text-center text-xs text-slate-400 dark:text-zinc-500">
              <BarChart3 className="h-7 w-7 opacity-50" />
              <p className="mt-2">Belum ada transaksi pada periode ini.</p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <svg
                viewBox={`0 0 ${Math.max(520, metrics.dailySeries.length * 52)} 210`}
                className="h-52 w-full min-w-[460px]"
                role="img"
                aria-label="Grafik Omzet dan Laba Harian"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = 172 - frac * 145;
                  return (
                    <line
                      key={frac}
                      x1={8}
                      x2={Math.max(520, metrics.dailySeries.length * 52) - 8}
                      y1={y}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-zinc-800"
                      strokeDasharray={frac === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                  );
                })}
                {metrics.dailySeries.map((day, idx) => {
                  const chartW = Math.max(520, metrics.dailySeries.length * 52);
                  const step = (chartW - 24) / metrics.dailySeries.length;
                  const cx = 12 + idx * step + step / 2;
                  const barW = Math.min(18, Math.max(8, step * 0.28));
                  const revH = Math.max(2, (day.revenue / maxDailyRevenue) * 142);
                  const profH = Math.max(
                    day.profit > 0 ? 2 : 0,
                    (Math.max(0, day.profit) / maxDailyRevenue) * 142
                  );

                  return (
                    <g key={day.dateKey}>
                      <rect
                        x={canSeeProfitAndExport ? cx - barW - 1.5 : cx - barW / 2}
                        y={172 - revH}
                        width={barW}
                        height={revH}
                        rx={3}
                        className="fill-indigo-500 dark:fill-indigo-400"
                      >
                        <title>{`${day.label}: Omzet ${formatIdr(day.revenue)} (${day.orders} order)`}</title>
                      </rect>
                      {canSeeProfitAndExport && (
                        <rect
                          x={cx + 1.5}
                          y={172 - profH}
                          width={barW}
                          height={profH}
                          rx={3}
                          className="fill-emerald-500 dark:fill-emerald-400"
                        >
                          <title>{`${day.label}: Est. Laba ${formatIdr(day.profit)}`}</title>
                        </rect>
                      )}
                      <text
                        x={cx}
                        y={192}
                        textAnchor="middle"
                        className="fill-slate-500 text-[10px] dark:fill-zinc-400"
                      >
                        {day.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Payment Method Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Kas Masuk per Metode Bayar
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            Hanya menghitung nominal yang sudah diterima (DP &amp; Lunas)
          </p>

          <div className="mt-4 space-y-3.5">
            {(['cash', 'qris', 'transfer'] as PaymentMethod[]).map((method) => {
              const row = metrics.methodBreakdown[method];
              const pct =
                metrics.totalCollected > 0
                  ? Math.round((row.amount / metrics.totalCollected) * 100)
                  : 0;
              return (
                <div key={method} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-zinc-300">
                      {PAYMENT_METHOD_META[method]}{' '}
                      <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                        · {row.count} nota
                      </span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                      {formatIdr(row.amount)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${
                        method === 'cash'
                          ? 'bg-emerald-500'
                          : method === 'qris'
                            ? 'bg-indigo-500'
                            : 'bg-sky-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 border-t border-slate-200 pt-3 text-xs dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-zinc-400">Total Kas Masuk</span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-zinc-100">
                {formatIdr(metrics.totalCollected)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Buku Besar Transaksi ({filteredQuotes.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              {canSeeProfitAndExport
                ? 'Rincian omzet, kas masuk, piutang, HPP, dan estimasi laba per nota'
                : 'Rincian omzet, kas masuk, dan piutang per nota (kolom HPP & Laba tersedia di paket Instansi)'}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredQuotes.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400">
              Belum ada data transaksi pada rentang waktu ini.
            </p>
          ) : (
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                  <th className="py-2.5 pr-3">Nota &amp; Tanggal</th>
                  <th className="px-3 py-2.5">Pelanggan</th>
                  <th className="px-3 py-2.5">Pembayaran</th>
                  <th className="px-3 py-2.5 text-right">Lembar</th>
                  <th className="px-3 py-2.5 text-right">Omzet</th>
                  {canSeeProfitAndExport && (
                    <>
                      <th className="px-3 py-2.5 text-right">Est. HPP</th>
                      <th className="py-2.5 pl-3 text-right">Est. Laba</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {filteredQuotes.map((q) => {
                  const payStatus = q.paymentStatus ?? 'unpaid';
                  const cogs = q.estimatedCogsIdr ?? 0;
                  const profit =
                    typeof q.estimatedProfitIdr === 'number'
                      ? q.estimatedProfitIdr
                      : Math.max(0, q.grandTotalIdr - cogs);
                  const margin =
                    q.grandTotalIdr > 0 ? Math.round((profit / q.grandTotalIdr) * 100) : 0;
                  return (
                    <tr
                      key={q.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <td className="py-2.5 pr-3 align-top">
                        <div className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                          {q.quoteNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {formatDateTimeId(q.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-medium text-slate-900 dark:text-zinc-100">
                          {q.customerName || 'Pelanggan Umum'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {q.profileName} · {q.items.length} file
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className={`font-medium ${PAYMENT_STATUS_META[payStatus].textClass}`}>
                          {PAYMENT_STATUS_META[payStatus].label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {PAYMENT_METHOD_META[q.paymentMethod ?? 'cash']}
                          {payStatus === 'dp' && (q.remainingBalanceIdr ?? 0) > 0
                            ? ` · Sisa ${formatIdr(q.remainingBalanceIdr ?? 0)}`
                            : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right align-top font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {q.totalSheets}
                      </td>
                      <td className="px-3 py-2.5 text-right align-top font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                        {formatIdr(q.grandTotalIdr)}
                      </td>
                      {canSeeProfitAndExport && (
                        <>
                          <td className="px-3 py-2.5 text-right align-top font-mono tabular-nums text-slate-600 dark:text-zinc-400">
                            {formatIdr(cogs)}
                          </td>
                          <td className="py-2.5 pl-3 text-right align-top">
                            <div className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatIdr(profit)}
                            </div>
                            <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-zinc-400">
                              {margin}% margin
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
