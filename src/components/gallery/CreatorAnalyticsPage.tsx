import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Eye,
  Users,
  ShoppingBag,
  TrendingUp,
  Wallet,
  Banknote,
  ArrowUpDown,
  LogIn,
  Loader2,
  ExternalLink,
  CheckCircle2,
  Clock,
  XCircle,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type {
  CreatorPayoutRecord,
  CreatorPayoutStatus,
  PublicTemplateRecord,
  ReferralRecord,
} from '@/src/types/cloud';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import { fetchUserReferrals } from '@/src/lib/cloud/cloud-service';
import { evaluateCreatorPayoutEligibility } from '@/src/lib/cloud/payout-eligibility';
import { listCreatorPublicTemplates } from '@/src/lib/cloud/public-gallery-service';
import { listMyCreatorPayouts, requestCreatorPayout } from '@/src/lib/cloud/v3-service';

interface CreatorAnalyticsPageProps {
  onNavigate: (path: string) => void;
}

type ChartMetric = 'views' | 'usage' | 'earned';
type SortKey = 'title' | 'views' | 'conversions' | 'rate' | 'earned';

const BANK_PROVIDERS = ['BCA', 'Mandiri', 'BRI', 'BNI', 'BSI', 'CIMB Niaga', 'Bank Jago', 'SeaBank'];
const EWALLET_PROVIDERS = ['GoPay', 'OVO', 'DANA', 'ShopeePay', 'LinkAja'];

function getLastSixMonths(): Array<{ key: string; label: string }> {
  const out: Array<{ key: string; label: string }> = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('id-ID', { month: 'short' });
    out.push({ key, label });
  }
  return out;
}

function payoutStatusMeta(status: CreatorPayoutStatus): {
  label: string;
  className: string;
  icon: typeof Clock;
} {
  if (status === 'completed') {
    return {
      label: 'Selesai Ditransfer',
      className: 'text-emerald-600 dark:text-emerald-400',
      icon: CheckCircle2,
    };
  }
  if (status === 'processing') {
    return {
      label: 'Sedang Diproses',
      className: 'text-indigo-600 dark:text-indigo-400',
      icon: Clock,
    };
  }
  if (status === 'rejected') {
    return {
      label: 'Ditolak (Saldo Dikembalikan)',
      className: 'text-red-600 dark:text-red-400',
      icon: XCircle,
    };
  }
  return {
    label: 'Menunggu Antrean Admin',
    className: 'text-amber-600 dark:text-amber-400',
    icon: Clock,
  };
}

export function CreatorAnalyticsPage({ onNavigate }: CreatorAnalyticsPageProps) {
  const { user, profile, wallet, pricing, signInWithGoogle, refreshAccount } = useAccountStore();
  const { toast } = useUiStore();

  const [templates, setTemplates] = useState<PublicTemplateRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [payouts, setPayouts] = useState<CreatorPayoutRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [metric, setMetric] = useState<ChartMetric>('earned');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('earned');
  const [sortAsc, setSortAsc] = useState(false);

  // Payout form state
  const minPayout = Math.max(10000, pricing.minCreatorPayoutIdr ?? 50000);
  const [channel, setChannel] = useState<'bank' | 'ewallet'>('bank');
  const [providerName, setProviderName] = useState('BCA');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [amountIdr, setAmountIdr] = useState<number>(minPayout);
  const [submittingPayout, setSubmittingPayout] = useState(false);

  useEffect(() => {
    setAmountIdr((prev) => (prev < minPayout ? minPayout : prev));
  }, [minPayout]);

  useEffect(() => {
    setProviderName(channel === 'bank' ? BANK_PROVIDERS[0] : EWALLET_PROVIDERS[0]);
  }, [channel]);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [tpls, payList, refList] = await Promise.all([
        listCreatorPublicTemplates(user.uid),
        listMyCreatorPayouts(user.uid),
        fetchUserReferrals(user.uid),
      ]);
      setTemplates(tpls);
      setPayouts(payList);
      setReferrals(refList);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memuat analitik kreator.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const summary = useMemo(() => {
    let totalViews = 0;
    let totalFreeUsages = 0;
    let totalPaidSales = 0;
    let totalEarned = 0;
    for (const t of templates) {
      totalViews += t.viewCount ?? 0;
      totalFreeUsages += t.usageCount ?? 0;
      totalPaidSales += t.purchaseCount ?? 0;
      totalEarned += t.totalEarnedIdr ?? 0;
    }
    const totalActions = totalFreeUsages + totalPaidSales;
    const convRate = totalViews > 0 ? (totalActions / totalViews) * 100 : 0;
    return {
      totalViews,
      totalFreeUsages,
      totalPaidSales,
      totalActions,
      convRate,
      totalEarned,
    };
  }, [templates]);

  const months = useMemo(() => getLastSixMonths(), []);

  const monthlySeries = useMemo(() => {
    return months.map((m) => {
      let views = 0;
      let usage = 0;
      let earned = 0;
      for (const t of templates) {
        views += t.monthlyViewsMap?.[m.key] ?? 0;
        usage += t.monthlyUsageMap?.[m.key] ?? 0;
        earned += t.monthlyEarnedMap?.[m.key] ?? 0;
      }
      return { ...m, views, usage, earned };
    });
  }, [months, templates]);

  const chartMax = useMemo(() => {
    const vals = monthlySeries.map((s) =>
      metric === 'views' ? s.views : metric === 'usage' ? s.usage : s.earned
    );
    return Math.max(1, ...vals);
  }, [monthlySeries, metric]);

  const activeMonth = useMemo(() => {
    if (selectedMonthKey) {
      return monthlySeries.find((m) => m.key === selectedMonthKey) ?? monthlySeries[monthlySeries.length - 1];
    }
    return monthlySeries[monthlySeries.length - 1];
  }, [monthlySeries, selectedMonthKey]);

  const sortedTemplates = useMemo(() => {
    const rows = templates.map((t) => {
      const views = t.viewCount ?? 0;
      const conversions = (t.usageCount ?? 0) + (t.purchaseCount ?? 0);
      const rate = views > 0 ? (conversions / views) * 100 : 0;
      return { tpl: t, views, conversions, rate, earned: t.totalEarnedIdr ?? 0 };
    });
    rows.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'title') diff = a.tpl.title.localeCompare(b.tpl.title);
      else if (sortKey === 'views') diff = a.views - b.views;
      else if (sortKey === 'conversions') diff = a.conversions - b.conversions;
      else if (sortKey === 'rate') diff = a.rate - b.rate;
      else diff = a.earned - b.earned;
      return sortAsc ? diff : -diff;
    });
    return rows;
  }, [templates, sortKey, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const eligibility = useMemo(
    () =>
      evaluateCreatorPayoutEligibility({
        templates,
        referrals,
        creatorUid: user?.uid,
      }),
    [templates, referrals, user?.uid]
  );

  const committedPayoutsIdr = useMemo(
    () =>
      payouts
        .filter((p) => p.status !== 'rejected')
        .reduce((sum, p) => sum + Math.max(0, Math.round(p.amountIdr || 0)), 0),
    [payouts]
  );

  const availableBalance = useMemo(() => {
    const walletBal = Math.max(0, Math.round(wallet?.balanceIdr ?? 0));
    const remainingCreator = Math.max(
      0,
      Math.round(wallet?.totalEarnedCreatorIdr ?? 0) - committedPayoutsIdr
    );
    return Math.min(walletBal, remainingCreator);
  }, [wallet?.balanceIdr, wallet?.totalEarnedCreatorIdr, committedPayoutsIdr]);

  const handleSubmitPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submittingPayout) return;
    if (!eligibility.eligible) {
      toast(eligibility.unmetSummary, 'error');
      return;
    }
    if (amountIdr < minPayout) {
      toast(`Nominal pencairan minimal ${formatIdr(minPayout)}.`, 'error');
      return;
    }
    if (amountIdr > availableBalance) {
      toast(
        `Nominal pencairan melebihi saldo Komisi Kreator yang bisa dicairkan (${formatIdr(availableBalance)}). Saldo Top-Up, Referral & Pengembalian Kode Unik bersifat non-tunai.`,
        'error'
      );
      return;
    }
    if (accountNumber.trim().length < 5) {
      toast('Nomor rekening / e-wallet minimal 5 digit.', 'error');
      return;
    }
    if (accountHolder.trim().length < 2) {
      toast('Nama pemilik rekening wajib diisi.', 'error');
      return;
    }

    setSubmittingPayout(true);
    try {
      await requestCreatorPayout({
        creatorUid: user.uid,
        creatorName: profile?.displayName || user.displayName || 'Kreator',
        creatorEmail: user.email || '',
        amountIdr,
        minPayoutIdr: minPayout,
        channel,
        providerName,
        accountNumber,
        accountHolder,
      });
      setAccountNumber('');
      setAccountHolder('');
      await Promise.all([refreshAccount(), loadData()]);
      toast(
        `Pengajuan pencairan ${formatIdr(amountIdr)} ke ${providerName} berhasil dikirim dan menunggu proses Admin.`,
        'success'
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal mengajukan pencairan komisi.',
        'error'
      );
    } finally {
      setSubmittingPayout(false);
    }
  };

  const meetsMinBalance = availableBalance >= minPayout;
  const canRequestPayout = meetsMinBalance && eligibility.eligible;

  return (
    <div className="studio-page min-h-screen">
      <AppHeader currentPath="/kreator" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <section className="flex flex-col gap-5 border-b border-zinc-200/85 pb-8 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Studio Kreator &amp; Pencairan Komisi
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Pantau tayangan, konversi, tren komisi bulanan karya Galeri Publik Anda, dan ajukan
              pencairan saldo ke rekening bank atau e-wallet.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/galeri')}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <span>Galeri Publik</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/studio')}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
            >
              <span>Buka Studio Desain</span>
            </button>
          </div>
        </section>

        {!user ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-20 text-center dark:border-zinc-800 dark:bg-[#131720]/60">
            <BarChart3 className="h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Masuk untuk Mengakses Studio Kreator
            </h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
              Lihat statistik tayangan, rasio konversi, dan tarik komisi dari template yang Anda
              bagikan di Galeri Publik.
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
            {/* KPI Strip */}
            <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Total Tayangan', value: summary.totalViews.toLocaleString('id-ID'), icon: Eye },
                { label: 'Pemakaian Gratis', value: `${summary.totalFreeUsages.toLocaleString('id-ID')}×`, icon: Users },
                { label: 'Penjualan Berbayar', value: `${summary.totalPaidSales.toLocaleString('id-ID')}×`, icon: ShoppingBag },
                { label: 'Konversi', value: `${summary.convRate.toFixed(1)}%`, icon: TrendingUp },
                { label: 'Total Komisi', value: formatIdr(summary.totalEarned), icon: Banknote, highlight: true },
                { label: 'Saldo Tersedia', value: formatIdr(availableBalance), icon: Wallet },
              ].map((kpi) => {
                const Icon = kpi.icon;
                return (
                  <div
                    key={kpi.label}
                    className="studio-surface rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      <span className="truncate">{kpi.label}</span>
                      <Icon className="h-4 w-4 shrink-0 opacity-75" />
                    </div>
                    <div
                      className={`mt-2.5 truncate font-mono text-lg font-bold tabular-nums ${
                        kpi.highlight
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-zinc-900 dark:text-zinc-50'
                      }`}
                    >
                      {kpi.value}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* 6-Month Pure-SVG Trend Chart */}
            <section className="studio-surface rounded-2xl p-6 sm:p-7">
              <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-[15px] font-bold tracking-[-0.01em] text-zinc-900 dark:text-zinc-50">
                    Tren Performa 6 Bulan Terakhir
                  </h2>
                  <p className="mt-1 text-[13px] text-zinc-500 tabular-nums dark:text-zinc-400">
                    {activeMonth
                      ? `${activeMonth.label} (${activeMonth.key}) · ${activeMonth.views} tayangan · ${activeMonth.usage} pakai/jual · ${formatIdr(activeMonth.earned)}`
                      : 'Klik batang bulan untuk melihat rincian.'}
                  </p>
                </div>
                <div className="inline-flex h-9 shrink-0 items-center rounded-xl border border-zinc-200/80 bg-zinc-200/50 p-1 text-xs font-semibold dark:border-zinc-800 dark:bg-zinc-900/90">
                  {(
                    [
                      ['earned', 'Komisi (Rp)'],
                      ['views', 'Tayangan'],
                      ['usage', 'Pakai / Jual'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setMetric(k)}
                      className={`h-7 rounded-lg px-3 transition-all ${
                        metric === k
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-[#1B212E] dark:text-indigo-300'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-5 w-full overflow-x-auto">
                <svg
                  viewBox="0 0 600 185"
                  role="img"
                  aria-label="Grafik tren performa kreator 6 bulan terakhir"
                  className="h-48 w-full min-w-[380px]"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = 20 + (1 - frac) * 125;
                    return (
                      <line
                        key={frac}
                        x1="20"
                        x2="580"
                        y1={y}
                        y2={y}
                        className="stroke-zinc-200 dark:stroke-zinc-800"
                        strokeWidth="1"
                      />
                    );
                  })}

                  {monthlySeries.map((item, idx) => {
                    const val =
                      metric === 'views'
                        ? item.views
                        : metric === 'usage'
                          ? item.usage
                          : item.earned;
                    const barW = 54;
                    const gap = (560 - barW * 6) / 5;
                    const x = 20 + idx * (barW + gap);
                    const h = Math.max(val > 0 ? 6 : 2, Math.round((val / chartMax) * 125));
                    const y = 145 - h;
                    const isSelected = activeMonth?.key === item.key;
                    const valLabel =
                      metric === 'earned'
                        ? val >= 1000
                          ? `${Math.round(val / 1000)}k`
                          : String(val)
                        : String(val);
                    return (
                      <g
                        key={item.key}
                        onClick={() => setSelectedMonthKey(item.key)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx="6"
                          className={
                            isSelected
                              ? 'fill-indigo-600 dark:fill-indigo-400'
                              : 'fill-indigo-200 hover:fill-indigo-400 dark:fill-indigo-900/70 dark:hover:fill-indigo-500/80'
                          }
                        />
                        <text
                          x={x + barW / 2}
                          y={Math.max(13, y - 6)}
                          textAnchor="middle"
                          className="fill-zinc-600 font-mono text-[11px] dark:fill-zinc-300"
                        >
                          {valLabel}
                        </text>
                        <text
                          x={x + barW / 2}
                          y={168}
                          textAnchor="middle"
                          className={`text-[12px] ${
                            isSelected
                              ? 'fill-zinc-900 font-semibold dark:fill-zinc-100'
                              : 'fill-zinc-500 dark:fill-zinc-400'
                          }`}
                        >
                          {item.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </section>

            {/* Bottom Grid: Per-Template Performance + Payout Form & History */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Per-template table */}
              <section className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold">
                    Performa per Template ({templates.length})
                  </h2>
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
                </div>

                {templates.length === 0 ? (
                  <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
                    Belum ada karya yang dipublikasikan ke Galeri Publik. Buka Studio dan klik
                    tombol <strong>Galeri</strong> di bilah atas untuk mengirim desain pertama Anda.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                          <th className="pb-2.5 pr-2 font-semibold">
                            <button
                              type="button"
                              onClick={() => handleSort('title')}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <span>Judul Template</span>
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          </th>
                          <th className="pb-2.5 pr-2 text-right font-semibold">
                            <button
                              type="button"
                              onClick={() => handleSort('views')}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <span>Tayangan</span>
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          </th>
                          <th className="pb-2.5 pr-2 text-right font-semibold">
                            <button
                              type="button"
                              onClick={() => handleSort('conversions')}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <span>Pakai/Jual</span>
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          </th>
                          <th className="pb-2.5 pr-2 text-right font-semibold">
                            <button
                              type="button"
                              onClick={() => handleSort('rate')}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <span>Konversi</span>
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          </th>
                          <th className="pb-2.5 text-right font-semibold">
                            <button
                              type="button"
                              onClick={() => handleSort('earned')}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <span>Komisi</span>
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {sortedTemplates.map(({ tpl, views, conversions, rate, earned }) => (
                          <tr key={tpl.id}>
                            <td className="py-3 pr-2">
                              <div className="max-w-[200px] truncate font-semibold text-zinc-900 dark:text-zinc-100">
                                {tpl.title}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {tpl.accessType === 'paid'
                                  ? `Berbayar ${formatIdr(tpl.priceIdr)}`
                                  : 'Gratis'}
                                {' · '}
                                {tpl.status === 'approved'
                                  ? 'Tayang'
                                  : tpl.status === 'rejected'
                                    ? 'Ditolak'
                                    : tpl.status === 'hidden'
                                      ? 'Disembunyikan'
                                      : 'Review'}
                              </div>
                            </td>
                            <td className="py-3 pr-2 text-right font-mono tabular-nums">
                              {views.toLocaleString('id-ID')}
                            </td>
                            <td className="py-3 pr-2 text-right font-mono tabular-nums">
                              {conversions.toLocaleString('id-ID')}×
                            </td>
                            <td className="py-3 pr-2 text-right font-mono tabular-nums">
                              {rate.toFixed(1)}%
                            </td>
                            <td className="py-3 text-right font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                              {formatIdr(earned)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Payout Form + History */}
              <section className="space-y-5 lg:col-span-5">
                <form
                  onSubmit={handleSubmitPayout}
                  className="space-y-3.5 rounded-xl border border-zinc-200 bg-white p-5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div>
                    <h2 className="text-sm font-bold">Ajukan Pencairan Komisi</h2>
                    <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      Minimal penarikan {formatIdr(minPayout)} · Saldo tersedia{' '}
                      <strong className="text-zinc-900 dark:text-zinc-100">
                        {formatIdr(availableBalance)}
                      </strong>
                    </p>
                  </div>

                  {/* Checklist Syarat Wajib Pencairan Komisi */}
                  <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                        Syarat Pencairan Komisi
                      </span>
                      <span
                        className={`text-[11px] font-semibold tabular-nums ${
                          eligibility.eligible
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {eligibility.metCount} / 3 terpenuhi
                      </span>
                    </div>

                    <div className="space-y-2">
                      {eligibility.requirements.map((req) => {
                        const pct = Math.min(100, Math.round((req.current / req.target) * 100));
                        return (
                          <div key={req.id} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="flex min-w-0 items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
                                {req.met ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                )}
                                <span className="truncate">{req.label}</span>
                              </span>
                              <span
                                className={`shrink-0 font-mono font-semibold tabular-nums ${
                                  req.met
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-zinc-700 dark:text-zinc-300'
                                }`}
                              >
                                {Math.min(req.current, req.target)}/{req.target}
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                              <div
                                className={`h-full rounded-full transition-all duration-200 ${
                                  req.met ? 'bg-emerald-600' : 'bg-indigo-600'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {!eligibility.eligible && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2 text-[10px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                        <span>Lengkapi syarat di atas untuk membuka pencairan.</span>
                        <div className="flex items-center gap-2.5">
                          {!eligibility.meetsTemplates && (
                            <button
                              type="button"
                              onClick={() => onNavigate('/studio')}
                              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              Publish Template →
                            </button>
                          )}
                          {(!eligibility.meetsInvited || !eligibility.meetsSubscribed) && (
                            <button
                              type="button"
                              onClick={() => onNavigate('/dompet')}
                              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              Link Referral →
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-100 p-1 font-semibold dark:bg-zinc-800">
                    <button
                      type="button"
                      onClick={() => setChannel('bank')}
                      className={`h-8 rounded-md ${
                        channel === 'bank'
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-900 dark:text-indigo-300'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Transfer Bank
                    </button>
                    <button
                      type="button"
                      onClick={() => setChannel('ewallet')}
                      className={`h-8 rounded-md ${
                        channel === 'ewallet'
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-900 dark:text-indigo-300'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      E-Wallet
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-zinc-500">
                        {channel === 'bank' ? 'Nama Bank' : 'Penyedia E-Wallet'}
                      </span>
                      <select
                        value={providerName}
                        onChange={(e) => setProviderName(e.target.value)}
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        {(channel === 'bank' ? BANK_PROVIDERS : EWALLET_PROVIDERS).map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-zinc-500">Nominal (Rp)</span>
                      <input
                        type="number"
                        min={minPayout}
                        max={Math.max(minPayout, availableBalance)}
                        step={1000}
                        value={amountIdr}
                        onChange={(e) => setAmountIdr(Math.max(0, Number(e.target.value) || 0))}
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-zinc-500">
                      {channel === 'bank' ? 'Nomor Rekening' : 'Nomor HP E-Wallet'}
                    </span>
                    <input
                      type="text"
                      required
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder={channel === 'bank' ? '1234567890' : '081234567890'}
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-zinc-500">Nama Pemilik Rekening / Akun</span>
                    <input
                      type="text"
                      required
                      value={accountHolder}
                      onChange={(e) => setAccountHolder(e.target.value)}
                      placeholder="Sesuai buku tabungan / akun e-wallet"
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={submittingPayout || !canRequestPayout}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                  >
                    {submittingPayout && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {!eligibility.eligible
                        ? `Lengkapi Syarat Pencairan (${eligibility.metCount}/3)`
                        : !meetsMinBalance
                          ? `Saldo Belum Mencapai ${formatIdr(minPayout)}`
                          : `Ajukan Pencairan ${formatIdr(amountIdr)}`}
                    </span>
                  </button>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Saldo akan dikunci otomatis saat pengajuan dikirim. Jika ditolak Admin, saldo
                    otomatis dikembalikan utuh ke Dompet Anda.
                  </p>
                </form>

                {/* Payout history */}
                <div className="rounded-xl border border-zinc-200 bg-white p-5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                  <h3 className="text-sm font-bold">Riwayat Pencairan ({payouts.length})</h3>
                  {payouts.length === 0 ? (
                    <p className="mt-3 text-zinc-500 dark:text-zinc-400">
                      Belum ada tiket pencairan komisi.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                      {payouts.map((p) => {
                        const meta = payoutStatusMeta(p.status);
                        const StatusIcon = meta.icon;
                        return (
                          <div key={p.id} className="space-y-1 py-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold tabular-nums">
                                {formatIdr(p.amountIdr)}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold ${meta.className}`}
                              >
                                <StatusIcon className="h-3.5 w-3.5" />
                                <span>{meta.label}</span>
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {p.providerName} · <span className="font-mono">{p.accountNumber}</span> · a.n.{' '}
                              {p.accountHolder}
                            </div>
                            <div className="text-[11px] text-zinc-400 tabular-nums">
                              {new Date(p.createdAt).toLocaleString('id-ID')}
                            </div>
                            {p.adminNote && (
                              <div className="text-[11px] text-zinc-600 dark:text-zinc-300">
                                Catatan Admin: {p.adminNote}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
