import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Sparkles,
  LogIn,
  Wallet,
  CreditCard,
  Loader2,
  CheckCircle2,
  Crown,
  Users,
  ShoppingBag,
  Layers,
  ArrowRight,
  Lock,
  BarChart3,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type {
  ManualPaymentChannelSelection,
  PublicTemplateCategory,
  PublicTemplateRecord,
} from '@/src/types/cloud';
import {
  calculateDirectExternalCheckout,
  formatFeeRuleBadge,
  formatIdr,
  generateUniquePaymentCode,
  getActiveManualBanks,
} from '@/src/lib/cloud/pricing-engine';
import { fetchMidtransGatewayStatus } from '@/src/lib/cloud/cloud-service';
import {
  ManualPaymentPanel,
  ManualTransferExactConfirmModal,
} from '@/src/components/billing/ManualPaymentPanel';
import { recordPublicTemplateView } from '@/src/lib/cloud/v3-service';
import {
  clonePublicTemplateToLocalStudio,
  listApprovedPublicTemplates,
  listUserPurchasedTemplateIds,
  PUBLIC_TEMPLATE_CATEGORIES,
  purchasePublicTemplateWithWallet,
  submitPaidTemplateExternalOrder,
} from '@/src/lib/cloud/public-gallery-service';

interface PublicGalleryPageProps {
  onOpenEditor: (templateId: string) => void;
  onNavigate: (path: string) => void;
}

export function PublicGalleryPage({ onOpenEditor, onNavigate }: PublicGalleryPageProps) {
  const { user, profile, wallet, pricing, signInWithGoogle, refreshAccount } = useAccountStore();
  const { toast } = useUiStore();

  const [items, setItems] = useState<PublicTemplateRecord[]>([]);
  const [purchasedIds, setPurchasedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | PublicTemplateCategory>('all');
  const [accessFilter, setAccessFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Checkout modal for Paid template
  const [buyTarget, setBuyTarget] = useState<PublicTemplateRecord | null>(null);
  const [midtransReady, setMidtransReady] = useState(false);
  const [payMethod, setPayMethod] = useState<'wallet' | 'midtrans' | 'manual_transfer'>('wallet');
  const [manualChannel, setManualChannel] = useState<ManualPaymentChannelSelection | null>(null);
  const [tplUniqueCode, setTplUniqueCode] = useState<number>(0);
  const [manualRef, setManualRef] = useState('');
  const [exactConfirmOpen, setExactConfirmOpen] = useState(false);
  const [buying, setBuying] = useState(false);

  const selectedManualChannelLabel = useMemo(() => {
    if (!manualChannel) return 'Transfer Manual';
    if (manualChannel.type === 'qris')
      return pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual';
    const bank = getActiveManualBanks(pricing).find((b) => b.id === manualChannel.bankId);
    return bank ? bank.bankName : 'Transfer Bank Manual';
  }, [manualChannel, pricing]);

  const midtransFeeBadge = formatFeeRuleBadge(
    pricing.midtransFeeType ?? 'fixed',
    pricing.midtransFeeFixedIdr ?? 0,
    pricing.midtransFeePercent ?? 0
  );

  const tplBreakdown = useMemo(() => {
    if (!buyTarget || payMethod === 'wallet') return null;
    return calculateDirectExternalCheckout({
      baseAmountIdr: buyTarget.priceIdr,
      pricing,
      paymentMethod: payMethod,
      manualChannel,
      uniqueCodeIdr: tplUniqueCode,
    });
  }, [buyTarget, payMethod, pricing, manualChannel, tplUniqueCode]);

  const loadGallery = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listApprovedPublicTemplates();
      setItems(list);
      if (user) {
        const bought = await listUserPurchasedTemplateIds(user.uid);
        setPurchasedIds(bought);
      } else {
        setPurchasedIds(new Set());
      }
    } catch {
      toast('Gagal memuat Galeri Template Publik.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  useEffect(() => {
    fetchMidtransGatewayStatus().then((s) => {
      setMidtransReady(Boolean(s.configured && pricing.midtransEnabled));
    });
  }, [pricing.midtransEnabled]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (accessFilter !== 'all' && item.accessType !== accessFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.creatorName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [items, category, accessFilter, search]);

  const handleUseTemplate = async (pubTpl: PublicTemplateRecord) => {
    void recordPublicTemplateView(pubTpl.id);
    if (!user) {
      try {
        await signInWithGoogle();
        toast('Berhasil masuk! Klik template lagi untuk membukanya di Studio.', 'success');
      } catch {
        toast('Wajib masuk dengan akun Google untuk memakai template publik.', 'info');
      }
      return;
    }

    const isOwner = pubTpl.creatorUid === user.uid;
    const isUnlocked =
      pubTpl.accessType === 'free' || isOwner || purchasedIds.has(pubTpl.id);

    if (!isUnlocked) {
      const canUseWallet = (wallet?.balanceIdr ?? 0) >= pubTpl.priceIdr;
      setPayMethod(canUseWallet ? 'wallet' : midtransReady ? 'midtrans' : 'manual_transfer');
      setManualChannel(null);
      setExactConfirmOpen(false);
      setTplUniqueCode(generateUniquePaymentCode());
      setManualRef('');
      setBuyTarget(pubTpl);
      return;
    }

    setBusyId(pubTpl.id);
    try {
      const localTpl = await clonePublicTemplateToLocalStudio(pubTpl, user.uid);
      toast(`Template "${pubTpl.title}" berhasil disalin ke Studio Anda.`, 'success');
      onOpenEditor(localTpl.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuka template.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPurchase = async () => {
    if (!buyTarget || !user) return;
    setBuying(true);
    try {
      if (payMethod === 'wallet') {
        await purchasePublicTemplateWithWallet({
          buyerUid: user.uid,
          pubTpl: buyTarget,
          pricing,
        });
        await refreshAccount();
        const nextSet = new Set(purchasedIds);
        nextSet.add(buyTarget.id);
        setPurchasedIds(nextSet);
        const target = buyTarget;
        setBuyTarget(null);
        toast(`Pembelian "${target.title}" lunas! Membuka di Studio...`, 'success');
        const localTpl = await clonePublicTemplateToLocalStudio(target, user.uid);
        onOpenEditor(localTpl.id);
      } else {
        const res = await submitPaidTemplateExternalOrder({
          buyerUid: user.uid,
          buyerEmail: user.email || '',
          buyerName: profile?.displayName || user.displayName || 'Pengguna',
          pubTpl: buyTarget,
          pricing,
          preferredGateway: payMethod,
          manualChannel,
          manualReference: manualRef,
          uniqueCodeIdr: tplUniqueCode,
        });
        setExactConfirmOpen(false);
        setBuyTarget(null);
        if (res.midtransNotice) {
          toast(res.midtransNotice, 'info');
        } else if (res.order.method === 'manual_transfer') {
          toast(
            `Pesanan ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} dan unggah bukti di Riwayat.`,
            'success'
          );
          onNavigate(`/dompet?payOrder=${encodeURIComponent(res.order.id)}`);
        } else {
          toast(
            `Pesanan ${res.order.id} tercatat. Akses template terbuka otomatis setelah pembayaran terkonfirmasi.`,
            'success'
          );
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses pembelian template.', 'error');
    } finally {
      setBuying(false);
    }
  };

  const handlePrimaryPurchaseClick = () => {
    if (payMethod === 'manual_transfer') {
      if (!manualChannel) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setExactConfirmOpen(true);
      return;
    }
    void handleConfirmPurchase();
  };

  const categoryLabel = (id: PublicTemplateCategory) =>
    PUBLIC_TEMPLATE_CATEGORIES.find((c) => c.id === id)?.label ?? 'Lainnya';

  const sharePct = pricing.paidTemplateCreatorSharePct ?? 80;

  return (
    <div className="studio-page min-h-screen">
      <AppHeader currentPath="/galeri" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        {/* Header */}
        <section className="flex flex-col gap-5 border-b border-zinc-200/85 pb-8 lg:flex-row lg:items-end lg:justify-between dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Galeri Template Publik Kreator
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Temukan desain sertifikat &amp; piagam kurasi komunitas siap pakai. Pelanggan Pro
              &amp; Instansi dapat membagikan karya desainnya dan meraih bagi hasil{' '}
              <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{sharePct}%</strong> atau insentif{' '}
              <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{formatIdr(pricing.freeTemplateCommissionIdr ?? 500)}</strong> per pemakai
              unik langsung ke Saldo Akun.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/kreator')}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <BarChart3 className="h-4 w-4" />
              <span>Studio Kreator</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/studio')}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
            >
              <Sparkles className="h-4 w-4" />
              <span>Bagikan Template dari Studio</span>
            </button>
          </div>
        </section>

        {/* Filter Bar */}
        <section className="mt-8 flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`h-9 shrink-0 rounded-xl px-3.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                category === 'all'
                  ? 'bg-indigo-600 font-semibold text-white'
                  : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              Semua Kategori
            </button>
            {PUBLIC_TEMPLATE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`h-9 shrink-0 rounded-xl px-3.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  category === c.id
                    ? 'bg-indigo-600 font-semibold text-white'
                    : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex h-10 items-center rounded-xl border border-zinc-200/80 bg-zinc-200/50 p-1 text-[13px] dark:border-zinc-800 dark:bg-zinc-900/90">
              {(['all', 'free', 'paid'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setAccessFilter(f)}
                  className={`h-8 rounded-lg px-3 font-medium transition-all whitespace-nowrap ${
                    accessFilter === f
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-[#1B212E] dark:text-zinc-50'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {f === 'all' ? 'Semua' : f === 'free' ? 'Gratis' : 'Premium'}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari judul atau kreator..."
                className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white pr-3.5 pl-10 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100"
              />
            </div>
          </div>
        </section>

        {/* Gallery Grid */}
        {loading ? (
          <div className="mt-16 flex items-center justify-center gap-2.5 text-sm text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>Memuat Galeri Template Publik...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-20 text-center dark:border-zinc-800 dark:bg-[#131720]/60">
            <Layers className="mx-auto h-10 w-10 text-zinc-400" />
            <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Belum Ada Template Publik di Kategori Ini
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
              Jadilah kreator pertama! Buka Studio Anda, pilih desain terbaik Anda, lalu klik{' '}
              <strong>Bagikan ke Galeri</strong> untuk mulai mengumpulkan komisi ke Saldo Akun.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/studio')}
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <span>Buka Studio Saya</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <section className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => {
              const isOwner = Boolean(user && item.creatorUid === user.uid);
              const isOwned = Boolean(user && purchasedIds.has(item.id));
              const isBusy = busyId === item.id;

              return (
                <article
                  key={item.id}
                  className="studio-surface group flex flex-col overflow-hidden rounded-2xl transition-all duration-200 hover:border-zinc-300 hover:shadow-[0_10px_28px_-14px_rgba(15,23,42,0.14)] dark:hover:border-zinc-700 dark:hover:shadow-[0_12px_30px_-14px_rgba(0,0,0,0.5)]"
                >
                  {/* Thumbnail */}
                  <div className="studio-canvas-bg relative aspect-[16/11] w-full overflow-hidden border-b border-zinc-200/80 dark:border-zinc-800/85">
                    {item.thumbnailDataUrl ? (
                      <img
                        src={item.thumbnailDataUrl}
                        alt={item.title}
                        className="h-full w-full object-contain p-4 transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                        Pratinjau Desain
                      </div>
                    )}
                    <div className="absolute top-3 right-3 rounded-lg bg-zinc-900/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-white tabular-nums backdrop-blur-xs">
                      {item.accessType === 'free' ? 'GRATIS' : formatIdr(item.priceIdr)}
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-medium">{categoryLabel(item.category)}</span>
                        <span className="tabular-nums">
                          {item.paperLabel} · {item.pageCount} hal
                        </span>
                      </div>
                      <h3 className="mt-1.5 line-clamp-1 text-[15px] font-semibold tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </h3>
                      <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        Oleh <strong className="font-medium text-zinc-700 dark:text-zinc-300">{item.creatorName}</strong>
                      </div>
                      {item.description && (
                        <p className="mt-2.5 line-clamp-2 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 border-t border-zinc-100 pt-3.5 dark:border-zinc-800/80">
                      <div className="mb-3 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                        {item.accessType === 'free' ? (
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <Users className="h-3.5 w-3.5" />
                            <span>{item.usageCount} pemakaian terverifikasi</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span>{item.purchaseCount} terjual</span>
                          </span>
                        )}
                        {isOwner && (
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            Karya Anda
                          </span>
                        )}
                        {!isOwner && isOwned && (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Sudah Dimiliki</span>
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUseTemplate(item)}
                        className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition-colors disabled:opacity-50 ${
                          !user
                            ? 'border border-zinc-300 bg-zinc-50 text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'
                            : item.accessType === 'paid' && !isOwner && !isOwned
                              ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                              : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-indigo-600 dark:hover:bg-indigo-700'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : !user ? (
                          <LogIn className="h-4 w-4" />
                        ) : item.accessType === 'paid' && !isOwner && !isOwned ? (
                          <Crown className="h-4 w-4" />
                        ) : (
                          <ArrowRight className="h-4 w-4" />
                        )}
                        <span>
                          {isBusy
                            ? 'Menyalin ke Studio...'
                            : !user
                              ? 'Masuk Google untuk Pakai'
                              : item.accessType === 'paid' && !isOwner && !isOwned
                                ? `Beli & Pakai (${formatIdr(item.priceIdr)})`
                                : 'Pakai di Studio'}
                        </span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {/* Checkout Modal for Paid Template */}
      <Modal
        open={Boolean(buyTarget) && !exactConfirmOpen}
        onClose={() => setBuyTarget(null)}
        title={buyTarget ? `Beli Template: ${buyTarget.title}` : 'Beli Template'}
        subtitle="Sekali beli berlaku permanen di akun Anda untuk cetak satuan maupun massal."
        maxWidthClass="max-w-lg"
      >
        {buyTarget && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
              <div>
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {buyTarget.title}
                </div>
                <div className="text-[11px] text-zinc-500">Kreator: {buyTarget.creatorName}</div>
              </div>
              <div className="font-mono text-base font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
                {formatIdr(buyTarget.priceIdr)}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-zinc-700 dark:text-zinc-200">
                Pilih Metode Pembayaran
              </div>

              <label
                className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 ${
                  payMethod === 'wallet'
                    ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="tplPay"
                    checked={payMethod === 'wallet'}
                    disabled={(wallet?.balanceIdr ?? 0) < buyTarget.priceIdr}
                    onChange={() => setPayMethod('wallet')}
                  />
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Wallet className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Saldo Akun (Langsung Terbuka · Tanpa Biaya)</span>
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      Saldo Anda: {formatIdr(wallet?.balanceIdr ?? 0)}
                    </div>
                  </div>
                </div>
              </label>

              {midtransReady && (
                <label
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-3 ${
                    payMethod === 'midtrans'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="tplPay"
                      checked={payMethod === 'midtrans'}
                      onChange={() => setPayMethod('midtrans')}
                    />
                    <CreditCard className="h-3.5 w-3.5 text-indigo-600" />
                    <span className="font-semibold">Midtrans (QRIS / VA / E-Wallet)</span>
                  </div>
                  {midtransFeeBadge !== 'Gratis' && (
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      Biaya: {midtransFeeBadge}
                    </span>
                  )}
                </label>
              )}

              <label
                className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 ${
                  payMethod === 'manual_transfer'
                    ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <input
                  type="radio"
                  name="tplPay"
                  checked={payMethod === 'manual_transfer'}
                  onChange={() => setPayMethod('manual_transfer')}
                />
                <span className="font-semibold">Transfer Bank / QRIS Manual</span>
              </label>
            </div>

            {tplBreakdown && (
              <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Harga Template</span>
                  <span className="font-mono tabular-nums">
                    {formatIdr(tplBreakdown.baseAmountIdr)}
                  </span>
                </div>
                {tplBreakdown.transactionFeeIdr > 0 && (
                  <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                    <span>Biaya Transaksi ({tplBreakdown.transactionFeeRuleLabel})</span>
                    <span className="font-mono tabular-nums">
                      +{formatIdr(tplBreakdown.transactionFeeIdr)}
                    </span>
                  </div>
                )}
                {tplBreakdown.qrisWaivedUnderThreshold && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Biaya Transaksi QRIS</span>
                    <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
                  </div>
                )}
                {tplBreakdown.uniqueCodeIdr > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-400">
                    <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
                    <span className="font-mono tabular-nums">
                      +{formatIdr(tplBreakdown.uniqueCodeIdr)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
                  <span>Total Dibayar</span>
                  <span className="font-mono text-indigo-600 tabular-nums dark:text-indigo-400">
                    {formatIdr(tplBreakdown.finalPayableIdr)}
                  </span>
                </div>
              </div>
            )}

            {payMethod === 'manual_transfer' && tplBreakdown && (
              <ManualPaymentPanel
                pricing={pricing}
                selectedChannel={manualChannel}
                onSelectChannel={setManualChannel}
                finalPayableIdr={tplBreakdown.finalPayableIdr}
                transactionFeeIdr={tplBreakdown.transactionFeeIdr}
                transactionFeeRuleLabel={tplBreakdown.transactionFeeRuleLabel}
                qrisWaivedUnderThreshold={tplBreakdown.qrisWaivedUnderThreshold}
                manualReference={manualRef}
                onManualReferenceChange={setManualRef}
                referencePlaceholder="Nama pengirim / catatan transfer (opsional)"
              />
            )}

            <div className="flex items-start gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Salinan template publik bebas Anda edit dan ekspor, namun tidak dapat dipublikasikan
                ulang ke Galeri Publik.
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBuyTarget(null)}
                className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={buying || (payMethod === 'manual_transfer' && !manualChannel)}
                onClick={handlePrimaryPurchaseClick}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {buying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {buying
                    ? 'Memproses...'
                    : payMethod === 'wallet'
                      ? `Bayar Instan ${formatIdr(buyTarget.priceIdr)}`
                      : payMethod === 'manual_transfer' && !manualChannel
                        ? 'Pilih Tujuan Transfer Dulu'
                        : 'Buat Pesanan'}
                </span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ManualTransferExactConfirmModal
        open={Boolean(buyTarget && tplBreakdown && exactConfirmOpen)}
        itemLabel={buyTarget ? `Template: ${buyTarget.title}` : 'Template Galeri'}
        channelLabel={selectedManualChannelLabel}
        finalPayableIdr={tplBreakdown?.finalPayableIdr ?? 0}
        transactionFeeIdr={tplBreakdown?.transactionFeeIdr ?? 0}
        uniqueCodeIdr={tplBreakdown?.uniqueCodeIdr ?? 0}
        submitting={buying}
        onCancel={() => setExactConfirmOpen(false)}
        onConfirm={() => void handleConfirmPurchase()}
      />

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
