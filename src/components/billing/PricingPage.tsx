import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  X,
  Crown,
  HardDrive,
  Ticket,
  Tag,
  Wallet,
  CreditCard,
  Building2,
  Sparkles,
  Loader2,
  LogIn,
  Eraser,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type { CouponRecord } from '@/src/types/cloud';
import {
  calculateAddonCheckout,
  calculateBgAddonCheckout,
  calculateSubscriptionCheckout,
  formatIdr,
  formatMb,
  generateUniquePaymentCode,
  getBasePlanPrice,
  getBgQuotaStatus,
  getOriginalPlanPrice,
  getRenewalDiscountPct,
} from '@/src/lib/cloud/pricing-engine';
import {
  fetchMidtransGatewayStatus,
  lookupCoupon,
  redeemActivationVoucher,
  submitBgAddonOrder,
  submitStorageAddonOrder,
  submitSubscriptionOrder,
} from '@/src/lib/cloud/cloud-service';

interface PricingPageProps {
  onNavigate: (path: string) => void;
}

export function PricingPage({ onNavigate }: PricingPageProps) {
  const {
    user,
    profile,
    subscription,
    wallet,
    pricing,
    isAdmin,
    pendingReferralCode,
    signInWithGoogle,
    refreshAccount,
    syncPendingReferralFromUrl,
    applyReferralCodeManually,
    getEffectiveTier,
    isPaidActive,
    getEffectiveCloudQuotaMb,
  } = useAccountStore();
  const { toast } = useUiStore();

  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [midtransReady, setMidtransReady] = useState(false);

  // Voucher state
  const [voucherCode, setVoucherCode] = useState('');
  const [redeemingVoucher, setRedeemingVoucher] = useState(false);

  // Subscription Checkout Modal
  const [checkoutTier, setCheckoutTier] = useState<'pro' | 'institution' | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponRecord | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [referralInput, setReferralInput] = useState('');
  const [applyingReferral, setApplyingReferral] = useState(false);
  const [useWalletSub, setUseWalletSub] = useState(true);
  const [payMethodSub, setPayMethodSub] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualRefSub, setManualRefSub] = useState('');
  const [subUniqueCode, setSubUniqueCode] = useState<number>(0);
  const [submittingSub, setSubmittingSub] = useState(false);

  // Cloud Storage Add-On state
  const [addonMb, setAddonMb] = useState<number>(100);
  const [addonModalOpen, setAddonModalOpen] = useState(false);
  const [useWalletAddon, setUseWalletAddon] = useState(true);
  const [payMethodAddon, setPayMethodAddon] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualRefAddon, setManualRefAddon] = useState('');
  const [addonUniqueCode, setAddonUniqueCode] = useState<number>(0);
  const [submittingAddon, setSubmittingAddon] = useState(false);

  // Permanent Photo Background Removal Quota Add-On state
  const [bgAddonQty, setBgAddonQty] = useState<number>(10);
  const [bgAddonModalOpen, setBgAddonModalOpen] = useState(false);
  const [useWalletBgAddon, setUseWalletBgAddon] = useState(true);
  const [payMethodBgAddon, setPayMethodBgAddon] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualRefBgAddon, setManualRefBgAddon] = useState('');
  const [bgAddonUniqueCode, setBgAddonUniqueCode] = useState<number>(0);
  const [submittingBgAddon, setSubmittingBgAddon] = useState(false);

  useEffect(() => {
    fetchMidtransGatewayStatus().then((s) => {
      setMidtransReady(Boolean(s.configured && pricing.midtransEnabled));
      if (!s.configured || !pricing.midtransEnabled) {
        setPayMethodSub('manual_transfer');
        setPayMethodAddon('manual_transfer');
        setPayMethodBgAddon('manual_transfer');
      }
    });
  }, [pricing.midtransEnabled]);

  useEffect(() => {
    if (user && profile && !profile.referredBy && !subscription?.hasSubscribedBefore) {
      void syncPendingReferralFromUrl();
    }
  }, [user, profile?.uid, profile?.referredBy, subscription?.hasSubscribedBefore, pendingReferralCode, syncPendingReferralFromUrl]);

  const effectiveTier = getEffectiveTier();
  const paidActive = isPaidActive();
  const isRenewal = Boolean(subscription?.hasSubscribedBefore);
  const refDiscountPct = Math.max(0, Math.min(50, Number(pricing.referralNewUserDiscountPct) || 0));
  const hasRefDiscount = Boolean(
    !isRenewal &&
      refDiscountPct > 0 &&
      profile?.referredBy &&
      !profile?.referralBonusClaimed
  );

  const subBreakdown = useMemo(() => {
    if (!checkoutTier) return null;
    return calculateSubscriptionCheckout({
      tier: checkoutTier,
      cycle,
      pricing,
      isRenewal,
      hasReferralNewUserDiscount: hasRefDiscount,
      coupon: appliedCoupon,
      walletBalanceIdr: wallet?.balanceIdr ?? 0,
      useWallet: useWalletSub,
      uniqueCodeIdr: subUniqueCode,
    });
  }, [
    checkoutTier,
    cycle,
    pricing,
    isRenewal,
    hasRefDiscount,
    appliedCoupon,
    wallet?.balanceIdr,
    useWalletSub,
    subUniqueCode,
  ]);

  const addonCalc = useMemo(
    () =>
      calculateAddonCheckout({
        addonMb,
        pricing,
        walletBalanceIdr: wallet?.balanceIdr ?? 0,
        useWallet: useWalletAddon,
        uniqueCodeIdr: addonUniqueCode,
      }),
    [addonMb, pricing, wallet?.balanceIdr, useWalletAddon, addonUniqueCode]
  );

  const addonWalletUsed = addonCalc.walletUsedIdr;
  const addonFinalPayable = addonCalc.finalPayableIdr;

  const bgStatus = useMemo(
    () => getBgQuotaStatus(subscription, pricing, isAdmin),
    [subscription, pricing, isAdmin]
  );

  const bgMaxSelectable = Math.max(1, bgStatus.maxPurchasableAddon);
  const effectiveBgAddonQty = Math.max(1, Math.min(bgMaxSelectable, Math.floor(bgAddonQty || 1)));

  const bgAddonCalc = useMemo(
    () =>
      calculateBgAddonCheckout({
        addonBgQuota: effectiveBgAddonQty,
        pricing,
        walletBalanceIdr: wallet?.balanceIdr ?? 0,
        useWallet: useWalletBgAddon,
        uniqueCodeIdr: bgAddonUniqueCode,
      }),
    [effectiveBgAddonQty, pricing, wallet?.balanceIdr, useWalletBgAddon, bgAddonUniqueCode]
  );

  const bgAddonWalletUsed = bgAddonCalc.walletUsedIdr;
  const bgAddonFinalPayable = bgAddonCalc.finalPayableIdr;

  const ensureLoggedIn = async (): Promise<boolean> => {
    if (user) return true;
    try {
      await signInWithGoogle();
      toast('Berhasil masuk dengan Google.', 'success');
      return true;
    } catch {
      toast('Silakan masuk dengan akun Google untuk melanjutkan.', 'info');
      return false;
    }
  };

  const handleOpenCheckout = async (tier: 'pro' | 'institution') => {
    const ok = await ensureLoggedIn();
    if (!ok) return;

    // Jika baru selesai login Google, tunggu data profil/langganan selesai dimuat agar diskon referral langsung terbaca.
    let state = useAccountStore.getState();
    if (!state.profile || state.loadingAccount) {
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        state = useAccountStore.getState();
        if (state.profile && !state.loadingAccount) break;
      }
    }
    if (state.user && state.profile && !state.profile.referredBy && !state.subscription?.hasSubscribedBefore) {
      await state.syncPendingReferralFromUrl();
      state = useAccountStore.getState();
    }

    setAppliedCoupon(null);
    setCouponInput('');
    setReferralInput(state.pendingReferralCode || '');
    setManualRefSub('');
    setUseWalletSub((state.wallet?.balanceIdr ?? 0) > 0);
    setSubUniqueCode(generateUniquePaymentCode());
    setCheckoutTier(tier);
  };

  const handleApplyReferralInCheckout = async () => {
    if (!referralInput.trim()) return;
    setApplyingReferral(true);
    try {
      const res = await applyReferralCodeManually(referralInput);
      toast(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setReferralInput('');
      }
    } finally {
      setApplyingReferral(false);
    }
  };

  const handleCheckCoupon = async () => {
    if (!couponInput.trim() || !checkoutTier) return;
    setCheckingCoupon(true);
    try {
      const c = await lookupCoupon(couponInput);
      if (!c) {
        toast('Kode kupon promo tidak ditemukan.', 'error');
        setAppliedCoupon(null);
      } else if (!c.active) {
        toast('Kupon promo ini sudah tidak aktif.', 'error');
        setAppliedCoupon(null);
      } else if (c.usedCount >= c.maxUses) {
        toast('Kuota pemakaian kupon promo ini sudah habis.', 'error');
        setAppliedCoupon(null);
      } else if (c.expiresAt && Date.parse(c.expiresAt) <= Date.now()) {
        toast('Masa berlaku kupon promo sudah berakhir.', 'error');
        setAppliedCoupon(null);
      } else if (c.applicableTier !== 'all' && c.applicableTier !== checkoutTier) {
        toast(
          `Kupon ini khusus untuk paket ${c.applicableTier === 'pro' ? 'Pro' : 'Instansi/Percetakan'}.`,
          'error'
        );
        setAppliedCoupon(null);
      } else {
        setAppliedCoupon(c);
        toast(`Kupon ${c.code} berhasil diterapkan.`, 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa kupon.', 'error');
    } finally {
      setCheckingCoupon(false);
    }
  };

  const handleConfirmSubOrder = async () => {
    const latest = useAccountStore.getState();
    const activeUser = latest.user ?? user;
    const activeSub = latest.subscription ?? subscription;
    const activeProfile = latest.profile ?? profile;
    const activeWallet = latest.wallet ?? wallet;
    if (!checkoutTier || !activeUser || !activeSub || !activeProfile || !activeWallet) {
      toast('Data akun sedang dimuat. Silakan coba beberapa saat lagi.', 'info');
      return;
    }
    setSubmittingSub(true);
    try {
      const res = await submitSubscriptionOrder({
        uid: activeUser.uid,
        userEmail: activeUser.email || '',
        userName: activeProfile.displayName || activeUser.displayName || 'Pengguna',
        tier: checkoutTier,
        cycle,
        pricing: latest.pricing,
        currentSub: activeSub,
        profile: activeProfile,
        wallet: activeWallet,
        coupon: appliedCoupon,
        useWallet: useWalletSub,
        preferredGateway: payMethodSub,
        manualReference: manualRefSub,
        uniqueCodeIdr: subUniqueCode,
      });

      setCheckoutTier(null);
      await refreshAccount();

      if (res.instantActivated) {
        toast('Pembayaran lunas dengan Saldo Akun! Paket Anda langsung aktif.', 'success');
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else {
        const codeNote =
          (res.order.uniqueCodeIdr ?? 0) > 0
            ? ` Total bayar tepat ${formatIdr(res.order.finalPayableIdr)} (termasuk kode unik ${formatIdr(res.order.uniqueCodeIdr ?? 0)}).`
            : '';
        toast(
          `Pesanan ${res.order.id} tercatat.${codeNote} Admin akan memverifikasi dan mengaktifkan paket Anda.`,
          'success'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses pesanan.', 'error');
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleRedeemVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await ensureLoggedIn();
    if (!ok) return;
    const state = useAccountStore.getState();
    if (!state.user || !state.subscription) return;

    setRedeemingVoucher(true);
    try {
      const v = await redeemActivationVoucher(state.user.uid, voucherCode, state.subscription);
      setVoucherCode('');
      await refreshAccount();
      toast(
        `Voucher ${v.code} berhasil ditukar! Paket ${v.tier === 'pro' ? 'Pro' : 'Instansi'} aktif selama ${v.durationDays} hari.`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menukar voucher.', 'error');
    } finally {
      setRedeemingVoucher(false);
    }
  };

  const handleConfirmAddonOrder = async () => {
    if (!user || !subscription || !wallet) return;
    setSubmittingAddon(true);
    try {
      const res = await submitStorageAddonOrder({
        uid: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Pengguna',
        addonMb: addonCalc.addonMb,
        pricing,
        currentSub: subscription,
        wallet,
        useWallet: useWalletAddon,
        preferredGateway: payMethodAddon,
        manualReference: manualRefAddon,
        uniqueCodeIdr: addonUniqueCode,
      });

      setAddonModalOpen(false);
      await refreshAccount();

      if (res.instantActivated) {
        toast(
          `Add-On +${addonCalc.addonMb} MB berhasil ditambahkan permanen ke Penyimpanan Cloud Anda!`,
          'success'
        );
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else {
        const codeNote =
          (res.order.uniqueCodeIdr ?? 0) > 0
            ? ` Total bayar tepat ${formatIdr(res.order.finalPayableIdr)} (termasuk kode unik ${formatIdr(res.order.uniqueCodeIdr ?? 0)}).`
            : '';
        toast(
          `Pesanan Add-On ${res.order.id} tercatat.${codeNote} Kuota akan bertambah segera setelah konfirmasi.`,
          'success'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses Add-On.', 'error');
    } finally {
      setSubmittingAddon(false);
    }
  };

  const handleConfirmBgAddonOrder = async () => {
    if (!user || !subscription || !wallet) return;
    if (bgStatus.maxPurchasableAddon <= 0) {
      toast(
        `Saldo Add-On Hapus Background Anda sudah mencapai batas maksimal (${bgStatus.addonMaxCap} kuota).`,
        'info'
      );
      return;
    }
    setSubmittingBgAddon(true);
    try {
      const res = await submitBgAddonOrder({
        uid: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Pengguna',
        addonBgQuota: bgAddonCalc.addonBgQuota,
        pricing,
        currentSub: subscription,
        wallet,
        useWallet: useWalletBgAddon,
        preferredGateway: payMethodBgAddon,
        manualReference: manualRefBgAddon,
        uniqueCodeIdr: bgAddonUniqueCode,
      });

      setBgAddonModalOpen(false);
      await refreshAccount();

      if (res.instantActivated) {
        toast(
          `Add-On +${bgAddonCalc.addonBgQuota} Kuota Hapus Background berhasil ditambahkan permanen ke akun Anda!`,
          'success'
        );
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else {
        const codeNote =
          (res.order.uniqueCodeIdr ?? 0) > 0
            ? ` Total bayar tepat ${formatIdr(res.order.finalPayableIdr)} (termasuk kode unik ${formatIdr(res.order.uniqueCodeIdr ?? 0)}).`
            : '';
        toast(
          `Pesanan Add-On Hapus Background ${res.order.id} tercatat.${codeNote} Kuota akan bertambah segera setelah konfirmasi.`,
          'success'
        );
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memproses Add-On Hapus Background.',
        'error'
      );
    } finally {
      setSubmittingBgAddon(false);
    }
  };

  const proPrice = getBasePlanPrice('pro', cycle, pricing);
  const proOriginal = getOriginalPlanPrice('pro', cycle, pricing);
  const proDisplayPrice = hasRefDiscount
    ? Math.max(0, proPrice - Math.round((proPrice * refDiscountPct) / 100))
    : proPrice;
  const proSavePct =
    proOriginal > proPrice ? Math.round(((proOriginal - proPrice) / proOriginal) * 100) : 0;

  const instPrice = getBasePlanPrice('institution', cycle, pricing);
  const instOriginal = getOriginalPlanPrice('institution', cycle, pricing);
  const instDisplayPrice = hasRefDiscount
    ? Math.max(0, instPrice - Math.round((instPrice * refDiscountPct) / 100))
    : instPrice;
  const instSavePct =
    instOriginal > instPrice ? Math.round(((instOriginal - instPrice) / instOriginal) * 100) : 0;

  const proRenewPct = getRenewalDiscountPct('pro', cycle, pricing);
  const instRenewPct = getRenewalDiscountPct('institution', cycle, pricing);

  const comparisonRows = [
    {
      label: 'Resolusi Ekspor PDF & PNG',
      free: '300 DPI Penuh (Tanpa Watermark)',
      pro: '300 DPI Penuh (Tanpa Watermark)',
      inst: '300 DPI Penuh (Tanpa Watermark)',
    },
    {
      label: 'Unduhan Satuan',
      free: 'Maks. 2 kali / hari',
      pro: 'Tanpa Batas',
      inst: 'Tanpa Batas',
    },
    {
      label: 'Ekspor Massal (Excel → PDF Duplex & ZIP)',
      free: false,
      pro: true,
      inst: true,
    },
    {
      label: 'Kuota Penyimpanan Cloud',
      free: formatMb(pricing.freeCloudStorageMb),
      pro: `${formatMb(pricing.proCloudStorageMb)} (+Add-On Permanen)`,
      inst: `${formatMb(pricing.instCloudStorageMb)} (+Add-On Permanen)`,
    },
    {
      label: 'Sinkronisasi Template Cloud',
      free: 'Sesuai kuota 5 MB',
      pro: `Hingga ${pricing.proMaxCloudTemplates} template`,
      inst: 'Tanpa batas jumlah template',
    },
    {
      label: 'Penerbitan QR Verifikasi & Portal Peserta',
      free: false,
      pro: `${pricing.proMonthlyCertQuota.toLocaleString('id-ID')} sertifikat / bulan`,
      inst: `${pricing.instMonthlyCertQuota.toLocaleString('id-ID')} sertifikat / bulan`,
    },
    {
      label: 'Hapus Background AI & Ganti Warna Pas Foto',
      free: false,
      pro: `${pricing.proDailyBgQuota ?? 5}/hari · ${pricing.proMonthlyBgQuota ?? 100}/bln (+Add-On)`,
      inst: `${pricing.instDailyBgQuota ?? 12}/hari · ${pricing.instMonthlyBgQuota ?? 250}/bln (+Add-On)`,
    },
    {
      label: 'Branding Instansi (Logo & Nama di Halaman Verifikasi)',
      free: false,
      pro: false,
      inst: true,
    },
    {
      label: 'Diskon Perpanjangan Otomatis',
      free: '—',
      pro: `${pricing.proRenewalMonthlyPct}% (Bln) / ${pricing.proRenewalYearlyPct}% (Thn)`,
      inst: `${pricing.instRenewalMonthlyPct}% (Bln) / ${pricing.instRenewalYearlyPct}% (Thn)`,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader currentPath="/paket" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header + Cycle Toggle */}
        <section className="flex flex-col gap-5 border-b border-zinc-200 pb-6 lg:flex-row lg:items-end lg:justify-between dark:border-zinc-800">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl [text-wrap:balance]">
              Paket Langganan &amp; Add-On Cloud myCertiCraft
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Mulai gratis dengan cetak 300 DPI tanpa watermark, atau aktifkan Pro dan
              Instansi/Percetakan untuk ekspor massal, QR Verifikasi, Portal Peserta, dan
              Penyimpanan Cloud yang dapat diperluas permanen.
            </p>
          </div>

          {/* Billing Cycle Segmented Control */}
          <div className="inline-flex h-11 max-w-full self-start items-center rounded-xl border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors ${
                cycle === 'monthly'
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Bulanan
            </button>
            <button
              type="button"
              onClick={() => setCycle('yearly')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition-colors ${
                cycle === 'yearly'
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <span>Tahunan</span>
              <span
                className={`text-[10px] font-bold ${
                  cycle === 'yearly' ? 'text-indigo-100' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                Hemat ~20%
              </span>
            </button>
          </div>
        </section>

        {/* Active Account Status Bar */}
        {user && (
          <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white px-5 py-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Status paket saat ini:{' '}
                <strong className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {effectiveTier === 'institution'
                    ? 'Instansi / Percetakan'
                    : effectiveTier === 'pro'
                      ? 'Pro (Individu)'
                      : 'Gratis'}
                </strong>
              </span>
              {subscription?.expiresAt && paidActive && (
                <span className="text-zinc-500 dark:text-zinc-400">
                  Aktif hingga{' '}
                  <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                    {new Date(subscription.expiresAt).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </strong>
                </span>
              )}
              <span className="text-zinc-500 dark:text-zinc-400">
                Kuota Cloud:{' '}
                <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                  {formatMb(getEffectiveCloudQuotaMb())}
                </strong>
              </span>
              {paidActive && (
                <span className="text-zinc-500 dark:text-zinc-400">
                  Hapus BG AI:{' '}
                  <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                    {bgStatus.dailyRemaining}/{bgStatus.dailyLimit} hari ini · Add-On{' '}
                    {bgStatus.addonBalance}/{bgStatus.addonMaxCap}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-zinc-500 dark:text-zinc-400">
                Saldo Akun:{' '}
                <strong className="font-mono text-zinc-900 tabular-nums dark:text-zinc-100">
                  {formatIdr(wallet?.balanceIdr ?? 0)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('/dompet')}
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Top-Up / Referral →
              </button>
            </div>
          </section>
        )}

        {/* 3 Tier Cards */}
        <section className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Gratis */}
          <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Gratis</div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Ideal untuk mencoba desain &amp; cetak satuan resolusi 300 DPI.
              </p>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="font-mono text-3xl font-bold tracking-tight tabular-nums">
                  Rp 0
                </span>
                <span className="text-xs text-zinc-500">/ selamanya</span>
              </div>

              <ul className="mt-6 space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Ekspor PDF &amp; PNG 300 DPI penuh tanpa watermark</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Maksimal 2 unduhan satuan per hari (Tamu &amp; Akun Gratis)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Penyimpanan Cloud {formatMb(pricing.freeCloudStorageMb)} + penyimpanan lokal
                    browser
                  </span>
                </li>
                <li className="flex items-start gap-2 text-zinc-400 dark:text-zinc-500">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Ekspor massal (Excel/batch) terkunci</span>
                </li>
                <li className="flex items-start gap-2 text-zinc-400 dark:text-zinc-500">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>QR Verifikasi &amp; Portal Peserta tidak tersedia</span>
                </li>
                <li className="flex items-start gap-2 text-zinc-400 dark:text-zinc-500">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Hapus Background AI &amp; Ganti Warna Latar Pas Foto terkunci</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 h-10 w-full rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {effectiveTier === 'free' ? 'Paket Aktif Saat Ini' : 'Kembali ke Studio'}
            </button>
          </div>

          {/* Pro (Individu) */}
          <div className="relative flex flex-col justify-between rounded-xl border-2 border-indigo-600 bg-white p-6 dark:border-indigo-500 dark:bg-zinc-900">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  <Crown className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Pro (Individu)</span>
                </div>
                <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  Paling Populer
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Untuk panitia acara, guru, desainer lepas, &amp; penyelenggara seminar.
              </p>

              <div className="mt-5">
                {hasRefDiscount ? (
                  <div className="mb-0.5 flex items-baseline gap-2">
                    <span className="font-mono text-sm font-medium text-zinc-400 line-through decoration-zinc-400/80 tabular-nums dark:text-zinc-500">
                      {formatIdr(proPrice)}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Hemat {refDiscountPct}% referral
                    </span>
                  </div>
                ) : (
                  proOriginal > proPrice && (
                    <div className="mb-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-sm font-medium text-zinc-400 line-through decoration-zinc-400/80 tabular-nums dark:text-zinc-500">
                        {formatIdr(proOriginal)}
                      </span>
                      {proSavePct > 0 && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Hemat {proSavePct}%
                        </span>
                      )}
                    </div>
                  )
                )}
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-3xl font-bold tracking-tight tabular-nums">
                    {formatIdr(proDisplayPrice)}
                  </span>
                  <span className="text-xs text-zinc-500">
                    / {cycle === 'yearly' ? 'tahun' : 'bulan'}
                  </span>
                </div>
              </div>
              <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                {isRenewal
                  ? `Diskon perpanjangan Anda aktif: hemat ${proRenewPct}%`
                  : hasRefDiscount
                    ? `Diskon referral pengguna baru aktif: hemat ${refDiscountPct}% otomatis`
                    : `Diskon perpanjangan berikutnya ${proRenewPct}% · Bisa digabung kupon promo`}
              </p>

              <ul className="mt-5 space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Unduhan satuan &amp; ekspor massal Excel tanpa batas (300 DPI)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Penyimpanan Cloud {formatMb(pricing.proCloudStorageMb)} (hingga{' '}
                    {pricing.proMaxCloudTemplates} template) + bisa beli Add-On Permanen
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    QR Verifikasi &amp; Portal Peserta mandiri ({pricing.proMonthlyCertQuota}{' '}
                    sertifikat/bln)
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Riwayat terbit, koreksi nama/nomor, cetak ulang &amp; cabut sertifikat</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Hapus Background AI Pas Foto</strong> ({pricing.proDailyBgQuota ?? 5}
                    /hari · {pricing.proMonthlyBgQuota ?? 100}/bln) + ganti warna latar instan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Impor <strong>Google Sheets</strong>, arsip <strong>Google Drive</strong> &amp;
                    publikasi karya Galeri Publik berbayar/komisi
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleOpenCheckout('pro')}
              className="mt-6 h-10 w-full rounded-lg bg-indigo-600 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              {effectiveTier === 'pro' ? 'Perpanjang Paket Pro' : 'Pilih Paket Pro'}
            </button>
          </div>

          {/* Instansi / Percetakan */}
          <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Instansi / Percetakan</span>
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Untuk kampus, sekolah, lembaga pelatihan, perusahaan, &amp; percetakan volume tinggi.
              </p>

              <div className="mt-5">
                {hasRefDiscount ? (
                  <div className="mb-0.5 flex items-baseline gap-2">
                    <span className="font-mono text-sm font-medium text-zinc-400 line-through decoration-zinc-400/80 tabular-nums dark:text-zinc-500">
                      {formatIdr(instPrice)}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Hemat {refDiscountPct}% referral
                    </span>
                  </div>
                ) : (
                  instOriginal > instPrice && (
                    <div className="mb-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-sm font-medium text-zinc-400 line-through decoration-zinc-400/80 tabular-nums dark:text-zinc-500">
                        {formatIdr(instOriginal)}
                      </span>
                      {instSavePct > 0 && (
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Hemat {instSavePct}%
                        </span>
                      )}
                    </div>
                  )
                )}
                <div className="flex items-baseline gap-1">
                  <span className="font-mono text-3xl font-bold tracking-tight tabular-nums">
                    {formatIdr(instDisplayPrice)}
                  </span>
                  <span className="text-xs text-zinc-500">
                    / {cycle === 'yearly' ? 'tahun' : 'bulan'}
                  </span>
                </div>
              </div>
              <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                {isRenewal
                  ? `Diskon perpanjangan Anda aktif: hemat ${instRenewPct}%`
                  : hasRefDiscount
                    ? `Diskon referral pengguna baru aktif: hemat ${refDiscountPct}% otomatis`
                    : `Diskon perpanjangan berikutnya ${instRenewPct}% · Bisa digabung kupon promo`}
              </p>

              <ul className="mt-5 space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>Semua fitur Pro tanpa batas ekspor massal 300 DPI</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Penyimpanan Cloud {formatMb(pricing.instCloudStorageMb)} + template Cloud tanpa
                    batas + Add-On Permanen
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {pricing.instMonthlyCertQuota.toLocaleString('id-ID')} sertifikat QR &amp;
                    Portal Peserta / bulan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Branding Instansi</strong>, Alat Percetakan (Bleed 3 mm, Crop Marks,
                    N-up) &amp; multi-halaman hingga 12 hal
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Hapus Background AI Pas Foto</strong> ({pricing.instDailyBgQuota ?? 12}
                    /hari · {pricing.instMonthlyBgQuota ?? 250}/bln) + ganti warna latar instan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Ekosistem penuh <strong>Google Sheets, Drive &amp; Kirim Massal Gmail PDF</strong>
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleOpenCheckout('institution')}
              className="mt-6 h-10 w-full rounded-lg bg-zinc-900 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {effectiveTier === 'institution'
                ? 'Perpanjang Paket Instansi'
                : 'Pilih Paket Instansi'}
            </button>
          </div>
        </section>

        {/* Activation Voucher + Permanent Cloud Storage Add-On */}
        <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Voucher Aktivasi */}
          <div className="rounded-xl border border-zinc-200 bg-white p-6 lg:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Ticket className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Punya Kode Voucher Aktivasi?</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Masukkan kode voucher dari Admin atau mitra resmi untuk langsung mengaktifkan paket
              Pro atau Instansi secara instan.
            </p>
            <form onSubmit={handleRedeemVoucher} className="mt-4 flex gap-2">
              <input
                type="text"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                placeholder="Contoh: PRO-8X2K9M"
                className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs uppercase focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
              />
              <button
                type="submit"
                disabled={redeemingVoucher || !voucherCode.trim()}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {redeemingVoucher ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Tukar'}
              </button>
            </form>
          </div>

          {/* Add-On Kuota Penyimpanan Cloud Permanen (Pro & Instansi) */}
          <div className="rounded-xl border border-zinc-200 bg-white p-6 lg:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold">
                <HardDrive className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Add-On Kuota Penyimpanan Cloud Permanen</span>
              </div>
              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                Khusus Pro &amp; Instansi
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Sekali beli berlaku <strong>permanen selama paket Pro atau Instansi aktif</strong>.
              Pilih paket blok cepat hemat atau geser slider bebas kelipatan 1 MB (
              {formatIdr(pricing.addonPricePerMbIdr)}/MB).
            </p>

            {/* Quick Blocks */}
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {(
                [
                  { mb: 100, label: '+100 MB', price: pricing.addonBlock100MbIdr },
                  { mb: 500, label: '+500 MB', price: pricing.addonBlock500MbIdr },
                  { mb: 1024, label: '+1 GB', price: pricing.addonBlock1024MbIdr },
                ] as const
              ).map((blk) => (
                <button
                  key={blk.mb}
                  type="button"
                  onClick={() => setAddonMb(blk.mb)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    addonMb === blk.mb
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                  }`}
                >
                  <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    {blk.label}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                    {formatIdr(blk.price)}
                  </div>
                </button>
              ))}
            </div>

            {/* Free 1 MB Slider + Number Input */}
            <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label htmlFor="addon-mb-slider" className="font-medium text-zinc-700 dark:text-zinc-300">
                  Atau atur bebas (kelipatan 1 MB):
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={2048}
                    step={1}
                    value={addonMb}
                    onChange={(e) =>
                      setAddonMb(Math.max(1, Math.min(2048, Number(e.target.value) || 1)))
                    }
                    className="h-8 w-24 rounded-md border border-zinc-200 bg-white px-2 text-right font-mono text-xs font-semibold tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                  />
                  <span className="font-mono text-xs text-zinc-500">MB</span>
                </div>
              </div>
              <input
                id="addon-mb-slider"
                type="range"
                min={1}
                max={2048}
                step={1}
                value={addonMb}
                onChange={(e) => setAddonMb(Number(e.target.value))}
                className="mt-2.5 w-full accent-indigo-600"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">Estimasi harga sekali bayar: </span>
                  <strong className="font-mono text-sm text-zinc-900 tabular-nums dark:text-zinc-100">
                    {formatIdr(addonCalc.baseAmountIdr)}
                  </strong>
                  {addonCalc.isBlockDiscount && (
                    <span className="ml-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      (Harga Blok Hemat)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!paidActive}
                  onClick={() => {
                    setManualRefAddon('');
                    setUseWalletAddon((wallet?.balanceIdr ?? 0) > 0);
                    setAddonUniqueCode(generateUniquePaymentCode());
                    setAddonModalOpen(true);
                  }}
                  className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {paidActive
                    ? `Beli +${formatMb(addonCalc.addonMb)}`
                    : 'Aktifkan Pro/Instansi Dulu'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Add-On Kuota Hapus Background Pas Foto (Permanen) */}
        <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Eraser className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Add-On Kuota Hapus Background Pas Foto (Permanen)</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              {paidActive && (
                <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                  Saldo Add-On: {bgStatus.addonBalance} / {bgStatus.addonMaxCap} Kuota
                  {bgStatus.maxPurchasableAddon > 0
                    ? ` (bisa tambah maks. +${bgStatus.maxPurchasableAddon})`
                    : ' (Penuh)'}
                </span>
              )}
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                Khusus Pro &amp; Instansi
              </span>
            </div>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Otomatis terpakai saat kuota harian/bulanan paket Anda habis. Saldo Add-On berlaku{' '}
            <strong>permanen (tidak hangus saat ganti bulan)</strong> dan{' '}
            <strong>bebas batas harian</strong>. Tarif satuan{' '}
            <strong className="font-mono">{formatIdr(pricing.bgAddonPricePerQuotaIdr ?? 1000)}/kuota</strong>{' '}
            atau pilih blok hemat. Maksimal pembelian <strong>+{bgStatus.addonMaxCap} kuota</strong>{' '}
            per transaksi serta batas total saldo akun <strong>{bgStatus.addonMaxCap} kuota</strong>.
          </p>

          {/* 3 Quick Discount Blocks */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  qty: 10,
                  label: '+10 Kuota',
                  price: pricing.bgAddonBlock10Idr ?? 7500,
                  normal: (pricing.bgAddonPricePerQuotaIdr ?? 1000) * 10,
                },
                {
                  qty: 50,
                  label: '+50 Kuota',
                  price: pricing.bgAddonBlock50Idr ?? 40000,
                  normal: (pricing.bgAddonPricePerQuotaIdr ?? 1000) * 50,
                },
                {
                  qty: 100,
                  label: '+100 Kuota',
                  price: pricing.bgAddonBlock100Idr ?? 85000,
                  normal: (pricing.bgAddonPricePerQuotaIdr ?? 1000) * 100,
                },
              ] as const
            ).map((blk) => {
              const exceedsCap = paidActive && blk.qty > bgStatus.maxPurchasableAddon;
              const isSelected = effectiveBgAddonQty === blk.qty && !exceedsCap;
              const saveIdr = Math.max(0, blk.normal - blk.price);
              return (
                <button
                  key={blk.qty}
                  type="button"
                  disabled={exceedsCap}
                  onClick={() => setBgAddonQty(blk.qty)}
                  className={`rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {blk.label}
                    </span>
                    {saveIdr > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Hemat {formatIdr(saveIdr)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                    {formatIdr(blk.price)}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Custom Quantity Slider + Input */}
          <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label
                htmlFor="bg-addon-qty-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Atau atur jumlah bebas (1 – {paidActive ? bgMaxSelectable : bgStatus.addonMaxCap}{' '}
                kuota):
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={paidActive ? bgMaxSelectable : bgStatus.addonMaxCap}
                  step={1}
                  disabled={paidActive && bgStatus.maxPurchasableAddon <= 0}
                  value={effectiveBgAddonQty}
                  onChange={(e) => {
                    const maxVal = paidActive ? bgMaxSelectable : bgStatus.addonMaxCap;
                    setBgAddonQty(Math.max(1, Math.min(maxVal, Number(e.target.value) || 1)));
                  }}
                  className="h-8 w-24 rounded-md border border-zinc-200 bg-white px-2 text-right font-mono text-xs font-semibold tabular-nums disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <span className="font-mono text-xs text-zinc-500">Kuota</span>
              </div>
            </div>
            <input
              id="bg-addon-qty-slider"
              type="range"
              min={1}
              max={paidActive ? bgMaxSelectable : bgStatus.addonMaxCap}
              step={1}
              disabled={paidActive && bgStatus.maxPurchasableAddon <= 0}
              value={effectiveBgAddonQty}
              onChange={(e) => setBgAddonQty(Number(e.target.value))}
              className="mt-2.5 w-full accent-indigo-600 disabled:opacity-45"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Estimasi harga sekali bayar:{' '}
                </span>
                <strong className="font-mono text-sm text-zinc-900 tabular-nums dark:text-zinc-100">
                  {formatIdr(bgAddonCalc.baseAmountIdr)}
                </strong>
                {bgAddonCalc.isBlockDiscount && (
                  <span className="ml-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    (Harga Blok Hemat)
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={!paidActive || bgStatus.maxPurchasableAddon <= 0}
                onClick={() => {
                  setManualRefBgAddon('');
                  setUseWalletBgAddon((wallet?.balanceIdr ?? 0) > 0);
                  setBgAddonUniqueCode(generateUniquePaymentCode());
                  setBgAddonModalOpen(true);
                }}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {!paidActive
                  ? 'Aktifkan Pro/Instansi Dulu'
                  : bgStatus.maxPurchasableAddon <= 0
                    ? `Saldo Penuh (${bgStatus.addonMaxCap}/${bgStatus.addonMaxCap})`
                    : `Beli +${bgAddonCalc.addonBgQuota} Kuota`}
              </button>
            </div>
          </div>
        </section>

        {/* Feature Comparison Table */}
        <section className="mt-10">
          <h2 className="text-lg font-bold tracking-tight">Perbandingan Lengkap Fitur</h2>
          <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
                  <th className="px-4 py-3 font-semibold text-zinc-700 dark:text-zinc-300">
                    Fitur
                  </th>
                  <th className="px-4 py-3 font-semibold text-zinc-700 dark:text-zinc-300">
                    Gratis
                  </th>
                  <th className="px-4 py-3 font-semibold text-indigo-600 dark:text-indigo-400">
                    Pro (Individu)
                  </th>
                  <th className="px-4 py-3 font-semibold text-zinc-900 dark:text-zinc-100">
                    Instansi / Percetakan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {comparisonRows.map((row) => (
                  <tr key={row.label}>
                    <td className="px-4 py-3 font-medium text-zinc-800 dark:text-zinc-200">
                      {row.label}
                    </td>
                    {[row.free, row.pro, row.inst].map((val, idx) => (
                      <td key={idx} className="px-4 py-3 text-zinc-600 dark:text-zinc-300">
                        {val === true ? (
                          <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        ) : val === false ? (
                          <X className="h-4 w-4 text-zinc-300 dark:text-zinc-700" />
                        ) : (
                          val
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Modal Checkout Langganan */}
      <Modal
        open={Boolean(checkoutTier && subBreakdown)}
        onClose={() => setCheckoutTier(null)}
        title={`Checkout Paket ${checkoutTier === 'institution' ? 'Instansi / Percetakan' : 'Pro (Individu)'}`}
        subtitle={`Siklus ${cycle === 'yearly' ? 'Tahunan (365 hari)' : 'Bulanan (30 hari)'} · Diskon perpanjangan & kupon promo dapat digabung hingga ${pricing.maxCombinedDiscountPct}%.`}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCheckoutTier(null)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submittingSub}
              onClick={handleConfirmSubOrder}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingSub && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {subBreakdown && subBreakdown.finalPayableIdr === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodSub === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : 'Buat Pesanan Manual'}
              </span>
            </button>
          </>
        }
      >
        {subBreakdown && (
          <div className="space-y-4 text-xs">
            {/* Coupon Input */}
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300">
                Kode Kupon Promo (Opsional)
              </label>
              <div className="mt-1.5 flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Masukkan kode promo..."
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-8 font-mono uppercase dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <button
                  type="button"
                  disabled={checkingCoupon || !couponInput.trim()}
                  onClick={handleCheckCoupon}
                  className="h-9 rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  {checkingCoupon ? '...' : 'Terapkan'}
                </button>
              </div>
              {appliedCoupon && (
                <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  Kupon <strong>{appliedCoupon.code}</strong> aktif.
                </p>
              )}
            </div>

            {/* Optional Referral Code Input for eligible first-time buyers */}
            {!isRenewal && !profile?.referredBy && !profile?.referralBonusClaimed && refDiscountPct > 0 && (
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300">
                  Kode Referral Teman (Opsional · Hemat {refDiscountPct}%)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
                    placeholder="Masukkan kode referral teman..."
                    className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono uppercase dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    disabled={applyingReferral || !referralInput.trim()}
                    onClick={handleApplyReferralInCheckout}
                    className="h-9 rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    {applyingReferral ? '...' : 'Pakai'}
                  </button>
                </div>
              </div>
            )}

            {/* Use Wallet Balance Toggle */}
            {(wallet?.balanceIdr ?? 0) > 0 && (
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                      Gunakan Saldo Akun ({formatIdr(wallet?.balanceIdr ?? 0)})
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Otomatis memotong tagihan atau membayar lunas secara instan.
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={useWalletSub}
                  onChange={(e) => setUseWalletSub(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
              </label>
            )}

            {/* Price Breakdown */}
            <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex justify-between">
                <span className="text-zinc-500">Harga Dasar Paket</span>
                <span className="font-mono tabular-nums">{formatIdr(subBreakdown.baseAmountIdr)}</span>
              </div>
              {subBreakdown.autoDiscountIdr > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>{subBreakdown.autoDiscountLabel}</span>
                  <span className="font-mono tabular-nums">
                    -{formatIdr(subBreakdown.autoDiscountIdr)}
                  </span>
                </div>
              )}
              {subBreakdown.couponDiscountIdr > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Kupon Promo ({subBreakdown.couponCode})</span>
                  <span className="font-mono tabular-nums">
                    -{formatIdr(subBreakdown.couponDiscountIdr)}
                  </span>
                </div>
              )}
              {subBreakdown.cappedByMaxPct && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Total gabungan diskon dibatasi maksimal {subBreakdown.maxCombinedDiscountPct}%.
                </p>
              )}
              {subBreakdown.walletUsedIdr > 0 && (
                <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                  <span>Potongan Saldo Akun</span>
                  <span className="font-mono tabular-nums">
                    -{formatIdr(subBreakdown.walletUsedIdr)}
                  </span>
                </div>
              )}
              {subBreakdown.uniqueCodeIdr > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>Kode Unik Pembayaran</span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(subBreakdown.uniqueCodeIdr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
                <span>Total Pembayaran</span>
                <span className="font-mono tabular-nums">
                  {formatIdr(subBreakdown.finalPayableIdr)}
                </span>
              </div>
              {subBreakdown.uniqueCodeIdr > 0 && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Nominal mencakup kode unik 3–4 digit agar transaksi lebih mudah diverifikasi.
                </p>
              )}
            </div>

            {/* Payment Method */}
            {subBreakdown.finalPayableIdr > 0 && (
              <div className="space-y-3">
                <span className="block font-medium text-zinc-700 dark:text-zinc-300">
                  Metode Pembayaran
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethodSub('midtrans')}
                    className={`flex items-center gap-2 rounded-lg border p-2.5 text-left ${
                      payMethodSub === 'midtrans'
                        ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <CreditCard className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <div className="font-semibold">Midtrans</div>
                      <div className="text-[10px] text-zinc-500">
                        {midtransReady ? 'QRIS, VA, E-Wallet' : 'Siap Konfigurasi'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethodSub('manual_transfer')}
                    className={`flex items-center gap-2 rounded-lg border p-2.5 text-left ${
                      payMethodSub === 'manual_transfer'
                        ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <div className="font-semibold">Transfer Manual</div>
                      <div className="text-[10px] text-zinc-500">Verifikasi Admin</div>
                    </div>
                  </button>
                </div>

                {payMethodSub === 'manual_transfer' && (
                  <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px] dark:border-zinc-800 dark:bg-zinc-950">
                    <div>
                      <strong>{pricing.manualBankName}</strong> ·{' '}
                      <span className="font-mono">{pricing.manualBankAccount}</span> (a.n.{' '}
                      {pricing.manualBankHolder})
                    </div>
                    <p className="text-zinc-500">{pricing.manualQrisNote}</p>
                    <input
                      type="text"
                      value={manualRefSub}
                      onChange={(e) => setManualRefSub(e.target.value)}
                      placeholder="Nama pengirim / nomor referensi transfer (opsional)"
                      className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal Checkout Add-On Kuota Cloud */}
      <Modal
        open={addonModalOpen}
        onClose={() => setAddonModalOpen(false)}
        title={`Beli Add-On Cloud +${formatMb(addonCalc.addonMb)}`}
        subtitle="Sekali bayar, berlaku permanen selama paket Pro atau Instansi Anda aktif."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddonModalOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submittingAddon}
              onClick={handleConfirmAddonOrder}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingAddon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {addonFinalPayable === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodAddon === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : 'Buat Pesanan Add-On'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {(wallet?.balanceIdr ?? 0) > 0 && (
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-semibold">
                    Potong dari Saldo Akun ({formatIdr(wallet?.balanceIdr ?? 0)})
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Jika saldo mencukupi, kuota langsung aktif instan.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={useWalletAddon}
                onChange={(e) => setUseWalletAddon(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>
          )}

          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex justify-between">
              <span className="text-zinc-500">Tambahan Kuota Permanen</span>
              <span className="font-mono font-semibold">+{addonCalc.addonMb} MB</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Harga Add-On</span>
              <span className="font-mono tabular-nums">{formatIdr(addonCalc.baseAmountIdr)}</span>
            </div>
            {addonWalletUsed > 0 && (
              <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                <span>Potongan Saldo Akun</span>
                <span className="font-mono tabular-nums">-{formatIdr(addonWalletUsed)}</span>
              </div>
            )}
            {addonCalc.uniqueCodeIdr > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Kode Unik Pembayaran</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(addonCalc.uniqueCodeIdr)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
              <span>Total Dibayar</span>
              <span className="font-mono tabular-nums">{formatIdr(addonFinalPayable)}</span>
            </div>
            {addonCalc.uniqueCodeIdr > 0 && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Nominal mencakup kode unik 3–4 digit agar transaksi lebih mudah diverifikasi.
              </p>
            )}
          </div>

          {addonFinalPayable > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMethodAddon('midtrans')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodAddon === 'midtrans'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  Midtrans (QRIS / VA)
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethodAddon('manual_transfer')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodAddon === 'manual_transfer'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  Transfer Manual
                </button>
              </div>
              {payMethodAddon === 'manual_transfer' && (
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px] dark:border-zinc-800 dark:bg-zinc-950">
                  <div>
                    <strong>{pricing.manualBankName}</strong> ·{' '}
                    <span className="font-mono">{pricing.manualBankAccount}</span> (a.n.{' '}
                    {pricing.manualBankHolder})
                  </div>
                  <input
                    type="text"
                    value={manualRefAddon}
                    onChange={(e) => setManualRefAddon(e.target.value)}
                    placeholder="Nama pengirim / referensi transfer (opsional)"
                    className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Checkout Add-On Kuota Hapus Background */}
      <Modal
        open={bgAddonModalOpen}
        onClose={() => setBgAddonModalOpen(false)}
        title={`Beli Add-On Hapus Background +${bgAddonCalc.addonBgQuota} Kuota`}
        subtitle="Permanen (tidak hangus ganti bulan), bebas batas harian, dan otomatis terpakai saat kuota paket habis."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBgAddonModalOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submittingBgAddon}
              onClick={handleConfirmBgAddonOrder}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingBgAddon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {bgAddonFinalPayable === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodBgAddon === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : 'Buat Pesanan Add-On'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {(wallet?.balanceIdr ?? 0) > 0 && (
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-semibold">
                    Potong dari Saldo Akun ({formatIdr(wallet?.balanceIdr ?? 0)})
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Jika saldo mencukupi, kuota langsung masuk permanen secara instan.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={useWalletBgAddon}
                onChange={(e) => setUseWalletBgAddon(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>
          )}

          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex justify-between">
              <span className="text-zinc-500">Tambahan Kuota Hapus BG</span>
              <span className="font-mono font-semibold">+{bgAddonCalc.addonBgQuota} Kuota</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Total Saldo Setelah Pembelian</span>
              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                {bgStatus.addonBalance + bgAddonCalc.addonBgQuota} / {bgStatus.addonMaxCap} Kuota
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">
                Harga Add-On{bgAddonCalc.isBlockDiscount ? ' (Blok Hemat)' : ''}
              </span>
              <span className="font-mono tabular-nums">{formatIdr(bgAddonCalc.baseAmountIdr)}</span>
            </div>
            {bgAddonWalletUsed > 0 && (
              <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                <span>Potongan Saldo Akun</span>
                <span className="font-mono tabular-nums">-{formatIdr(bgAddonWalletUsed)}</span>
              </div>
            )}
            {bgAddonCalc.uniqueCodeIdr > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Kode Unik Pembayaran</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(bgAddonCalc.uniqueCodeIdr)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
              <span>Total Dibayar</span>
              <span className="font-mono tabular-nums">{formatIdr(bgAddonFinalPayable)}</span>
            </div>
            {bgAddonCalc.uniqueCodeIdr > 0 && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Nominal mencakup kode unik 3–4 digit agar transaksi lebih mudah diverifikasi.
              </p>
            )}
          </div>

          {bgAddonFinalPayable > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMethodBgAddon('midtrans')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodBgAddon === 'midtrans'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  Midtrans (QRIS / VA)
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethodBgAddon('manual_transfer')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodBgAddon === 'manual_transfer'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  Transfer Manual
                </button>
              </div>
              {payMethodBgAddon === 'manual_transfer' && (
                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px] dark:border-zinc-800 dark:bg-zinc-950">
                  <div>
                    <strong>{pricing.manualBankName}</strong> ·{' '}
                    <span className="font-mono">{pricing.manualBankAccount}</span> (a.n.{' '}
                    {pricing.manualBankHolder})
                  </div>
                  <input
                    type="text"
                    value={manualRefBgAddon}
                    onChange={(e) => setManualRefBgAddon(e.target.value)}
                    placeholder="Nama pengirim / referensi transfer (opsional)"
                    className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {!user && (
        <div className="fixed right-4 bottom-4 z-20 sm:hidden">
          <button
            type="button"
            onClick={() => void ensureLoggedIn()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-lg"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Masuk</span>
          </button>
        </div>
      )}
    </div>
  );
}
