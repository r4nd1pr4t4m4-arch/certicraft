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
import type { CouponRecord, ManualPaymentChannelSelection } from '@/src/types/cloud';
import {
  calculateAddonCheckout,
  calculateAiPrintAddonCheckout,
  calculateBgAddonCheckout,
  calculateSubscriptionCheckout,
  formatFeeRuleBadge,
  formatIdr,
  formatMb,
  generateUniquePaymentCode,
  getActiveManualBanks,
  getAiPrintAddonMemberDiscountPct,
  getAiPrintQuotaStatus,
  getBasePlanPrice,
  getBgQuotaStatus,
  getOriginalPlanPrice,
  getRenewalDiscountPct,
} from '@/src/lib/cloud/pricing-engine';
import {
  createAiPrintAddonOrder,
  fetchMidtransGatewayStatus,
  lookupCoupon,
  redeemActivationVoucher,
  submitBgAddonOrder,
  submitStorageAddonOrder,
  submitSubscriptionOrder,
} from '@/src/lib/cloud/cloud-service';
import {
  ManualPaymentPanel,
  ManualTransferExactConfirmModal,
} from '@/src/components/billing/ManualPaymentPanel';
import { resolvePrintCalculatorEntitlements } from '@/src/lib/print-calculator/entitlements';

type ComparisonCategoryId = 'all' | 'studio' | 'team_dist' | 'print_pos' | 'gallery_billing';

interface ComparisonRow {
  label: string;
  free: boolean | string;
  pro: boolean | string;
  inst: boolean | string;
}

interface ComparisonCategoryGroup {
  id: Exclude<ComparisonCategoryId, 'all'>;
  title: string;
  shortLabel: string;
  description: string;
  rows: ComparisonRow[];
}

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
  const [comparisonCategory, setComparisonCategory] = useState<ComparisonCategoryId>('all');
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
  const [manualChannelSub, setManualChannelSub] = useState<ManualPaymentChannelSelection | null>(null);
  const [manualRefSub, setManualRefSub] = useState('');
  const [subUniqueCode, setSubUniqueCode] = useState<number>(0);
  const [submittingSub, setSubmittingSub] = useState(false);

  // Cloud Storage Add-On state
  const [addonMb, setAddonMb] = useState<number>(100);
  const [addonModalOpen, setAddonModalOpen] = useState(false);
  const [useWalletAddon, setUseWalletAddon] = useState(true);
  const [payMethodAddon, setPayMethodAddon] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualChannelAddon, setManualChannelAddon] = useState<ManualPaymentChannelSelection | null>(null);
  const [manualRefAddon, setManualRefAddon] = useState('');
  const [addonUniqueCode, setAddonUniqueCode] = useState<number>(0);
  const [submittingAddon, setSubmittingAddon] = useState(false);

  // Permanent Photo Background Removal Quota Add-On state
  const [bgAddonQty, setBgAddonQty] = useState<number>(10);
  const [bgAddonModalOpen, setBgAddonModalOpen] = useState(false);
  const [useWalletBgAddon, setUseWalletBgAddon] = useState(true);
  const [payMethodBgAddon, setPayMethodBgAddon] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualChannelBgAddon, setManualChannelBgAddon] = useState<ManualPaymentChannelSelection | null>(null);
  const [manualRefBgAddon, setManualRefBgAddon] = useState('');
  const [bgAddonUniqueCode, setBgAddonUniqueCode] = useState<number>(0);
  const [submittingBgAddon, setSubmittingBgAddon] = useState(false);

  // Permanent Print Calculator AI Document Analysis Quota Add-On state
  const [aiPrintAddonQty, setAiPrintAddonQty] = useState<number>(20);
  const [aiPrintAddonModalOpen, setAiPrintAddonModalOpen] = useState(false);
  const [useWalletAiPrintAddon, setUseWalletAiPrintAddon] = useState(true);
  const [payMethodAiPrintAddon, setPayMethodAiPrintAddon] = useState<'midtrans' | 'manual_transfer'>('midtrans');
  const [manualChannelAiPrintAddon, setManualChannelAiPrintAddon] =
    useState<ManualPaymentChannelSelection | null>(null);
  const [manualRefAiPrintAddon, setManualRefAiPrintAddon] = useState('');
  const [aiPrintAddonUniqueCode, setAiPrintAddonUniqueCode] = useState<number>(0);
  const [submittingAiPrintAddon, setSubmittingAiPrintAddon] = useState(false);

  // Popup konfirmasi wajib transfer sama persis (muncul setelah klik Buat Pesanan)
  const [exactConfirmKind, setExactConfirmKind] = useState<
    'sub' | 'addon' | 'bg_addon' | 'ai_print_addon' | null
  >(null);

  const resolveManualChannelLabel = (sel: ManualPaymentChannelSelection | null): string => {
    if (!sel) return 'Transfer Manual';
    if (sel.type === 'qris') return pricing.manualQrisLabel?.trim() || 'QRIS Transfer Manual';
    const bank = getActiveManualBanks(pricing).find((b) => b.id === sel.bankId);
    return bank ? bank.bankName : 'Transfer Bank Manual';
  };

  const midtransFeeBadge = formatFeeRuleBadge(
    pricing.midtransFeeType ?? 'fixed',
    pricing.midtransFeeFixedIdr ?? 0,
    pricing.midtransFeePercent ?? 0
  );

  useEffect(() => {
    fetchMidtransGatewayStatus().then((s) => {
      setMidtransReady(Boolean(s.configured && pricing.midtransEnabled));
      if (!s.configured || !pricing.midtransEnabled) {
        setPayMethodSub('manual_transfer');
        setPayMethodAddon('manual_transfer');
        setPayMethodBgAddon('manual_transfer');
        setPayMethodAiPrintAddon('manual_transfer');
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
      paymentMethod: payMethodSub,
      manualChannel: manualChannelSub,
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
    payMethodSub,
    manualChannelSub,
  ]);

  const addonCalc = useMemo(
    () =>
      calculateAddonCheckout({
        addonMb,
        pricing,
        walletBalanceIdr: wallet?.balanceIdr ?? 0,
        useWallet: useWalletAddon,
        uniqueCodeIdr: addonUniqueCode,
        paymentMethod: payMethodAddon,
        manualChannel: manualChannelAddon,
      }),
    [
      addonMb,
      pricing,
      wallet?.balanceIdr,
      useWalletAddon,
      addonUniqueCode,
      payMethodAddon,
      manualChannelAddon,
    ]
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
        paymentMethod: payMethodBgAddon,
        manualChannel: manualChannelBgAddon,
      }),
    [
      effectiveBgAddonQty,
      pricing,
      wallet?.balanceIdr,
      useWalletBgAddon,
      bgAddonUniqueCode,
      payMethodBgAddon,
      manualChannelBgAddon,
    ]
  );

  const bgAddonWalletUsed = bgAddonCalc.walletUsedIdr;
  const bgAddonFinalPayable = bgAddonCalc.finalPayableIdr;

  const aiPrintStatus = useMemo(
    () => getAiPrintQuotaStatus(subscription, pricing, isAdmin),
    [subscription, pricing, isAdmin]
  );

  const aiPrintMemberDiscountPct = useMemo(
    () => getAiPrintAddonMemberDiscountPct(subscription, pricing).discountPct,
    [subscription, pricing]
  );

  const aiPrintMaxSelectable = Math.max(1, aiPrintStatus.maxPurchasableAddon);
  const effectiveAiPrintAddonQty = Math.max(
    1,
    Math.min(aiPrintMaxSelectable, Math.floor(aiPrintAddonQty || 1))
  );

  const aiPrintAddonCalc = useMemo(
    () =>
      calculateAiPrintAddonCheckout({
        addonAiPrintQuota: effectiveAiPrintAddonQty,
        pricing,
        subscription,
        walletBalanceIdr: wallet?.balanceIdr ?? 0,
        useWallet: useWalletAiPrintAddon,
        uniqueCodeIdr: aiPrintAddonUniqueCode,
        paymentMethod: payMethodAiPrintAddon,
        manualChannel: manualChannelAiPrintAddon,
      }),
    [
      effectiveAiPrintAddonQty,
      pricing,
      subscription,
      wallet?.balanceIdr,
      useWalletAiPrintAddon,
      aiPrintAddonUniqueCode,
      payMethodAiPrintAddon,
      manualChannelAiPrintAddon,
    ]
  );

  const aiPrintAddonWalletUsed = aiPrintAddonCalc.walletUsedIdr;
  const aiPrintAddonFinalPayable = aiPrintAddonCalc.finalPayableIdr;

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
    setManualChannelSub(null);
    setExactConfirmKind(null);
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
        manualChannel: manualChannelSub,
        manualReference: manualRefSub,
        uniqueCodeIdr: subUniqueCode,
      });

      setExactConfirmKind(null);
      setCheckoutTier(null);
      await refreshAccount();

      if (res.instantActivated) {
        toast('Pembayaran lunas dengan Saldo Akun! Paket Anda langsung aktif.', 'success');
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else if (res.order.method === 'manual_transfer') {
        toast(
          `Pesanan ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} dan unggah bukti di Riwayat.`,
          'success'
        );
        onNavigate(`/dompet?payOrder=${encodeURIComponent(res.order.id)}`);
      } else {
        toast(
          `Pesanan ${res.order.id} tercatat. Paket akan aktif segera setelah pembayaran terkonfirmasi.`,
          'success'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses pesanan.', 'error');
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleSubPrimaryClick = () => {
    if (subBreakdown && subBreakdown.finalPayableIdr > 0 && payMethodSub === 'manual_transfer') {
      if (!manualChannelSub) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setExactConfirmKind('sub');
      return;
    }
    void handleConfirmSubOrder();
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
        manualChannel: manualChannelAddon,
        manualReference: manualRefAddon,
        uniqueCodeIdr: addonUniqueCode,
      });

      setExactConfirmKind(null);
      setAddonModalOpen(false);
      await refreshAccount();

      if (res.instantActivated) {
        toast(
          `Add-On +${addonCalc.addonMb} MB berhasil ditambahkan permanen ke Penyimpanan Cloud Anda!`,
          'success'
        );
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else if (res.order.method === 'manual_transfer') {
        toast(
          `Pesanan Add-On ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} dan unggah bukti di Riwayat.`,
          'success'
        );
        onNavigate(`/dompet?payOrder=${encodeURIComponent(res.order.id)}`);
      } else {
        toast(
          `Pesanan Add-On ${res.order.id} tercatat. Kuota akan bertambah segera setelah konfirmasi.`,
          'success'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses Add-On.', 'error');
    } finally {
      setSubmittingAddon(false);
    }
  };

  const handleAddonPrimaryClick = () => {
    if (addonFinalPayable > 0 && payMethodAddon === 'manual_transfer') {
      if (!manualChannelAddon) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setExactConfirmKind('addon');
      return;
    }
    void handleConfirmAddonOrder();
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
        manualChannel: manualChannelBgAddon,
        manualReference: manualRefBgAddon,
        uniqueCodeIdr: bgAddonUniqueCode,
      });

      setExactConfirmKind(null);
      setBgAddonModalOpen(false);
      await refreshAccount();

      if (res.instantActivated) {
        toast(
          `Add-On +${bgAddonCalc.addonBgQuota} Kuota Hapus Background berhasil ditambahkan permanen ke akun Anda!`,
          'success'
        );
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else if (res.order.method === 'manual_transfer') {
        toast(
          `Pesanan Add-On Hapus Background ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} dan unggah bukti di Riwayat.`,
          'success'
        );
        onNavigate(`/dompet?payOrder=${encodeURIComponent(res.order.id)}`);
      } else {
        toast(
          `Pesanan Add-On Hapus Background ${res.order.id} tercatat. Kuota akan bertambah segera setelah konfirmasi.`,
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

  const handleBgAddonPrimaryClick = () => {
    if (bgAddonFinalPayable > 0 && payMethodBgAddon === 'manual_transfer') {
      if (!manualChannelBgAddon) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setExactConfirmKind('bg_addon');
      return;
    }
    void handleConfirmBgAddonOrder();
  };

  const handleConfirmAiPrintAddonOrder = async () => {
    if (!user || !subscription || !wallet) return;
    if (aiPrintStatus.maxPurchasableAddon <= 0) {
      toast(
        `Saldo Add-On Analisis AI Anda sudah mencapai batas maksimal (${aiPrintStatus.addonMaxCap} kuota).`,
        'info'
      );
      return;
    }
    setSubmittingAiPrintAddon(true);
    try {
      const res = await createAiPrintAddonOrder({
        uid: user.uid,
        userEmail: user.email || '',
        userName: profile?.displayName || user.displayName || 'Pengguna',
        addonAiPrintQuota: aiPrintAddonCalc.addonAiPrintQuota,
        pricing,
        currentSub: subscription,
        wallet,
        useWallet: useWalletAiPrintAddon,
        preferredGateway: payMethodAiPrintAddon,
        manualChannel: manualChannelAiPrintAddon,
        manualReference: manualRefAiPrintAddon,
        uniqueCodeIdr: aiPrintAddonUniqueCode,
      });

      setExactConfirmKind(null);
      setAiPrintAddonModalOpen(false);
      await refreshAccount();

      if (res.instantActivated) {
        toast(
          `Add-On +${aiPrintAddonCalc.addonAiPrintQuota} Kuota Analisis Dokumen AI berhasil ditambahkan permanen ke akun Anda!`,
          'success'
        );
      } else if (res.midtransNotice) {
        toast(res.midtransNotice, 'info');
      } else if (res.order.method === 'manual_transfer') {
        toast(
          `Pesanan Add-On Analisis AI ${res.order.id} dibuat! Silakan lakukan transfer tepat ${formatIdr(res.order.finalPayableIdr)} dan unggah bukti di Riwayat.`,
          'success'
        );
        onNavigate(`/dompet?payOrder=${encodeURIComponent(res.order.id)}`);
      } else {
        toast(
          `Pesanan Add-On Analisis AI ${res.order.id} tercatat. Kuota akan bertambah segera setelah konfirmasi.`,
          'success'
        );
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memproses Add-On Analisis Dokumen AI.',
        'error'
      );
    } finally {
      setSubmittingAiPrintAddon(false);
    }
  };

  const handleAiPrintAddonPrimaryClick = () => {
    if (aiPrintAddonFinalPayable > 0 && payMethodAiPrintAddon === 'manual_transfer') {
      if (!manualChannelAiPrintAddon) {
        toast('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.', 'info');
        return;
      }
      setExactConfirmKind('ai_print_addon');
      return;
    }
    void handleConfirmAiPrintAddonOrder();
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

  const freePrint = useMemo(() => resolvePrintCalculatorEntitlements('free'), []);
  const proPrint = useMemo(() => resolvePrintCalculatorEntitlements('pro'), []);

  const comparisonGroups: ComparisonCategoryGroup[] = useMemo(
    () => [
      {
        id: 'studio',
        title: 'Studio Sertifikat, Kalender, Pas Foto AI & Cloud',
        shortLabel: 'Sertifikat & Studio',
        description:
          'Desain sertifikat 300 DPI, generator kalender, layout pasfoto AI lokal, Brand Kit, dan penyimpanan Cloud.',
        rows: [
          {
            label: 'Resolusi Ekspor PDF & PNG',
            free: '300 DPI Penuh (Tanpa Watermark)',
            pro: '300 DPI Penuh (Tanpa Watermark)',
            inst: '300 DPI Penuh (Tanpa Watermark)',
          },
          {
            label: 'Unduhan Satuan & Mode PWA Offline',
            free: 'Maks. 2 unduhan / hari',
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
            label: 'Generator Kalender & Layout Pas Foto (Login Google)',
            free: true,
            pro: true,
            inst: true,
          },
          {
            label: 'AI Hapus Background & Ganti Warna Pas Foto (Lokal Browser)',
            free: false,
            pro: `${pricing.proDailyBgQuota ?? 5}/hari · ${pricing.proMonthlyBgQuota ?? 100}/bln (+Add-On)`,
            inst: `${pricing.instDailyBgQuota ?? 12}/hari · ${pricing.instMonthlyBgQuota ?? 250}/bln (+Add-On)`,
          },
          {
            label: 'Alat Percetakan Pro (Bleed 3 mm, Crop Marks, Imposisi N-up)',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Multi-Halaman per Template Sertifikat',
            free: 'Hingga 2 halaman',
            pro: 'Hingga 2 halaman',
            inst: 'Bebas hingga 12 halaman',
          },
          {
            label: 'Brand Kit, Latar Belakang Kustom & Riwayat Versi Cloud',
            free: false,
            pro: true,
            inst: true,
          },
          {
            label: 'Kuota Penyimpanan Cloud & Jumlah Template Cloud',
            free: `${formatMb(pricing.freeCloudStorageMb)} (sesuai kuota)`,
            pro: `${formatMb(pricing.proCloudStorageMb)} · maks. ${pricing.proMaxCloudTemplates} template (+Add-On)`,
            inst: `${formatMb(pricing.instCloudStorageMb)} · tanpa batas template (+Add-On)`,
          },
        ],
      },
      {
        id: 'team_dist',
        title: 'Verifikasi QR, Ruang Tim & Distribusi Massal',
        shortLabel: 'Verifikasi, Tim & Distribusi',
        description:
          'Penerbitan kode keaslian QR, portal peserta mandiri, kolaborasi tim instansi, serta integrasi pengiriman.',
        rows: [
          {
            label: 'Penerbitan QR Verifikasi & Portal Peserta Mandiri',
            free: false,
            pro: `${pricing.proMonthlyCertQuota.toLocaleString('id-ID')} sertifikat / bulan`,
            inst: `${pricing.instMonthlyCertQuota.toLocaleString('id-ID')} sertifikat / bulan`,
          },
          {
            label: 'Riwayat Terbit, Koreksi Data, Cetak Ulang & Cabut Sertifikat',
            free: false,
            pro: true,
            inst: true,
          },
          {
            label: 'Branding Instansi (Logo & Nama di Halaman Verifikasi & Portal)',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Custom Domain Verifikasi & Portal (DNS & HTTPS)',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Ruang Kerja Tim (RBAC 5 Peran, Persetujuan Batch & Log Audit)',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Integrasi Google Sheets (Impor) & Google Drive (Arsip PDF)',
            free: false,
            pro: true,
            inst: true,
          },
          {
            label: 'Kirim Massal PDF Sertifikat via Gmail',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Gateway BYOK WhatsApp & Email (Enkripsi AES-256-GCM)',
            free: false,
            pro: 'Gateway Akun Pribadi',
            inst: 'Akun Pribadi + Gateway Ruang Tim',
          },
        ],
      },
      {
        id: 'print_pos',
        title: 'Kalkulator Cetak & Kasir Percetakan (POS)',
        shortLabel: 'Kalkulator Cetak & POS',
        description:
          'Analisis warna PDF/gambar lokal, meja kasir percetakan, daftar pelanggan, laporan keuangan, dan mode UI adaptif.',
        rows: [
          {
            label: 'Mode Tampilan UI Adaptif (Meja Kasir & Tab)',
            free: 'Mode Sederhana',
            pro: 'Mode Sederhana & Mode Lengkap',
            inst: 'Sederhana, Lengkap & Mode Kustom (30+ fitur · Cloud & PIN)',
          },
          {
            label: 'Antrean Multi-File per Transaksi Keranjang',
            free: `Maks. ${freePrint.maxCartFiles ?? 2} file / transaksi`,
            pro: 'Tanpa Batas',
            inst: 'Tanpa Batas',
          },
          {
            label: 'Konversi Otomatis DOCX & PPTX ke PDF via Google Drive',
            free: `${freePrint.officeConversionDailyLimit ?? 2}/hari (maks. ${freePrint.officeConversionMonthlyLimit ?? 50}/bln)`,
            pro: 'Tanpa Batas',
            inst: 'Tanpa Batas',
          },
          {
            label: 'Smart Split PDF (Pisah BW vs Warna) & Preflight Kertas Campuran',
            free: false,
            pro: true,
            inst: true,
          },
          {
            label: 'Analisis & Optimasi Dokumen AI (Filter Warna, Preflight, Rekomendasi & SPK)',
            free: false,
            pro: `${pricing.proDailyAiPrintQuota ?? 10}/hr · ${pricing.proMonthlyAiPrintQuota ?? 150}/bln + Diskon Add-On ${pricing.aiPrintAddonProDiscountPct ?? 5}%`,
            inst: `${pricing.instDailyAiPrintQuota ?? 30}/hr · ${pricing.instMonthlyAiPrintQuota ?? 500}/bln + Diskon Add-On ${pricing.aiPrintAddonInstDiscountPct ?? 10}%`,
          },
          {
            label: 'Preset 1-Klik Kustom & Terapkan Pengaturan ke Semua File',
            free: 'Preset bawaan saja',
            pro: true,
            inst: true,
          },
          {
            label: 'Multi-Profil Daftar Harga (Umum, Mahasiswa, Reseller, Instansi)',
            free: `${freePrint.maxPriceProfiles ?? 1} profil harga`,
            pro: `Hingga ${proPrint.maxPriceProfiles ?? 3} profil harga`,
            inst: 'Tanpa Batas + Auto-Switch CRM',
          },
          {
            label: 'Branding Toko (Logo, QRIS, Rekening) & Struk Thermal 58/80mm',
            free: 'Nota A4 standar (footer aplikasi)',
            pro: true,
            inst: true,
          },
          {
            label: 'Pelacakan DP/Lunas, Metode Bayar & Biaya Express Otomatis',
            free: false,
            pro: true,
            inst: true,
          },
          {
            label: 'Arsip Riwayat Transaksi Cloud & Order Ulang 1-Klik',
            free: `Maks. ${freePrint.maxSavedQuotes ?? 15} transaksi (tanpa order ulang)`,
            pro: `Hingga ${proPrint.maxSavedQuotes ?? 300} transaksi + Order Ulang`,
            inst: 'Tanpa Batas + Order Ulang',
          },
          {
            label: 'Daftar Pelanggan (CRM), Autocomplete & Auto-Switch Tarif',
            free: false,
            pro: `Hingga ${proPrint.maxCustomers ?? 50} pelanggan (Autocomplete)`,
            inst: 'Tanpa Batas + Auto-Switch Profil Harga',
          },
          {
            label: 'SPK Operator (Tanpa Harga) & Pajak PPN 11% Otomatis',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Mode Pemilik Ber-PIN (SHA-256), Matriks HPP & Margin Live',
            free: false,
            pro: false,
            inst: true,
          },
          {
            label: 'Laporan Keuangan (Omzet, Piutang, Laba Bersih & Ekspor Excel/CSV)',
            free: false,
            pro: 'Ringkasan Omzet & Piutang saja',
            inst: 'Penuh (Omzet, HPP, Laba Bersih & Ekspor Excel/CSV)',
          },
        ],
      },
      {
        id: 'gallery_billing',
        title: 'Galeri Template Publik, Komisi Kreator & Diskon',
        shortLabel: 'Galeri, Komisi & Diskon',
        description:
          'Akses template komunitas, monetisasi karya kreator, pencairan komisi, dan keuntungan perpanjangan.',
        rows: [
          {
            label: 'Menggunakan Template Publik di /galeri',
            free: 'Template Gratis & Beli Premium',
            pro: 'Template Gratis & Beli Premium',
            inst: 'Template Gratis & Beli Premium',
          },
          {
            label: 'Publikasi Karya, Komisi Kreator & Pencairan ke Bank/E-Wallet',
            free: false,
            pro: `Bagi hasil ${pricing.paidTemplateCreatorSharePct}% + Insentif Gratis`,
            inst: `Bagi hasil ${pricing.paidTemplateCreatorSharePct}% + Insentif Gratis`,
          },
          {
            label: 'Program Referral (Komisi Saldo Akun)',
            free: `${pricing.referralCommissionPct}% per konversi`,
            pro: `${pricing.referralCommissionPct}% per konversi`,
            inst: `${pricing.referralCommissionPct}% per konversi`,
          },
          {
            label: 'Diskon Perpanjangan Otomatis (Bisa Digabung Kupon)',
            free: '—',
            pro: `${pricing.proRenewalMonthlyPct}% (Bln) / ${pricing.proRenewalYearlyPct}% (Thn)`,
            inst: `${pricing.instRenewalMonthlyPct}% (Bln) / ${pricing.instRenewalYearlyPct}% (Thn)`,
          },
        ],
      },
    ],
    [pricing, freePrint, proPrint]
  );

  const totalComparisonFeatures = useMemo(
    () => comparisonGroups.reduce((acc, grp) => acc + grp.rows.length, 0),
    [comparisonGroups]
  );

  const visibleComparisonGroups = useMemo(
    () =>
      comparisonCategory === 'all'
        ? comparisonGroups
        : comparisonGroups.filter((grp) => grp.id === comparisonCategory),
    [comparisonCategory, comparisonGroups]
  );

  return (
    <div className="studio-page min-h-screen">
      <AppHeader currentPath="/paket" onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        {/* Header + Cycle Toggle */}
        <section className="flex flex-col gap-6 border-b border-zinc-200/85 pb-8 lg:flex-row lg:items-end lg:justify-between dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Paket Langganan &amp; Add-On Cloud myCertiCraft
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Satu langganan untuk seluruh ekosistem myCertiCraft: Studio Sertifikat 300 DPI,
              Generator Kalender, Layout Pas Foto AI, serta Kalkulator Cetak &amp; Kasir Percetakan
              (POS) lengkap dengan QR Verifikasi, Ruang Tim, dan Cloud permanen.
            </p>
          </div>

          {/* Billing Cycle Segmented Control */}
          <div className="inline-flex h-11 max-w-full self-start items-center rounded-xl border border-zinc-200/85 bg-zinc-200/50 p-1 dark:border-zinc-800 dark:bg-zinc-900/90">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`h-9 rounded-lg px-4 text-[13px] font-semibold transition-all ${
                cycle === 'monthly'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              Bulanan
            </button>
            <button
              type="button"
              onClick={() => setCycle('yearly')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold transition-all ${
                cycle === 'yearly'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <span>Tahunan</span>
              <span
                className={`text-[11px] font-bold ${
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
          <section className="studio-surface mt-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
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

            <div className="flex items-center gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">
                Saldo Akun:{' '}
                <strong className="font-mono text-zinc-900 tabular-nums dark:text-zinc-100">
                  {formatIdr(wallet?.balanceIdr ?? 0)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('/dompet')}
                className="font-semibold text-indigo-600 transition-colors hover:text-indigo-700 hover:underline dark:text-indigo-400"
              >
                Top-Up / Referral →
              </button>
            </div>
          </section>
        )}

        {/* 3 Tier Cards */}
        <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Gratis */}
          <div className="studio-surface flex flex-col justify-between rounded-2xl p-6 sm:p-7">
            <div>
              <div className="text-base font-bold text-zinc-900 dark:text-zinc-50">Gratis</div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Ideal untuk mencoba desain 300 DPI, Kalender, Pas Foto, dan Kalkulator Cetak ringkas.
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
                  <span>Ekspor PDF &amp; PNG 300 DPI penuh tanpa watermark (maks. 2 unduhan/hari)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Akses <strong>Generator Kalender</strong> &amp; <strong>Layout Pas Foto</strong>{' '}
                    (login Google) + pakai template publik <code>/galeri</code>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Kalkulator Cetak (Mode Sederhana)</strong>: maks.{' '}
                    {freePrint.maxCartFiles ?? 2} file/transaksi, {freePrint.maxPriceProfiles ?? 1}{' '}
                    profil harga &amp; {freePrint.maxSavedQuotes ?? 15} arsip Cloud
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Konversi DOCX/PPTX via Google Drive{' '}
                    <strong>
                      {freePrint.officeConversionDailyLimit ?? 2}/hari (maks.{' '}
                      {freePrint.officeConversionMonthlyLimit ?? 50}/bln)
                    </strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Penyimpanan Cloud {formatMb(pricing.freeCloudStorageMb)} + penyimpanan lokal
                    browser &amp; mode PWA offline
                  </span>
                </li>
                <li className="flex items-start gap-2 text-zinc-400 dark:text-zinc-500">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Ekspor massal Excel, QR Verifikasi, Portal &amp; AI Hapus BG terkunci</span>
                </li>
                <li className="flex items-start gap-2 text-zinc-400 dark:text-zinc-500">
                  <X className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Mode Lengkap, Branding Toko, Struk Thermal, CRM &amp; Laporan Keuangan terkunci
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/studio')}
              className="mt-7 h-10 w-full rounded-xl border border-zinc-200/90 bg-zinc-50 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              {effectiveTier === 'free' ? 'Paket Aktif Saat Ini' : 'Kembali ke Studio'}
            </button>
          </div>

          {/* Pro (Individu) */}
          <div className="relative flex flex-col justify-between rounded-2xl border-2 border-indigo-600 bg-white p-6 shadow-[0_14px_34px_-16px_rgba(79,70,229,0.22)] sm:p-7 dark:border-indigo-500 dark:bg-[#131720] dark:shadow-[0_14px_34px_-16px_rgba(79,70,229,0.35)]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-zinc-50">
                  <Crown className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Pro (Individu)</span>
                </div>
                <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  Paling Populer
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Untuk panitia acara, guru, desainer lepas, &amp; usaha fotokopi/cetak harian.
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
                  <span>
                    Unduhan satuan &amp; <strong>ekspor massal Excel tanpa batas</strong> (300 DPI)
                    + Brand Kit &amp; Riwayat Versi
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Cloud <strong>{formatMb(pricing.proCloudStorageMb)}</strong> (hingga{' '}
                    {pricing.proMaxCloudTemplates} template) + Add-On Cloud &amp; Hapus BG Permanen
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>QR Verifikasi &amp; Portal Peserta</strong> (
                    {pricing.proMonthlyCertQuota.toLocaleString('id-ID')} sertifikat/bln) + koreksi
                    &amp; cetak ulang
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>AI Hapus Background Pas Foto</strong> ({pricing.proDailyBgQuota ?? 5}
                    /hari · {pricing.proMonthlyBgQuota ?? 100}/bln) + ganti warna latar instan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Kalkulator Cetak Mode Lengkap + Analisis Dokumen AI</strong> (
                    {pricing.proDailyAiPrintQuota ?? 10}/hari · {pricing.proMonthlyAiPrintQuota ?? 150}
                    /bln, diskon Add-On {pricing.aiPrintAddonProDiscountPct ?? 5}%) &amp; Smart Split PDF
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>{proPrint.maxPriceProfiles ?? 3} Profil Harga</strong>,{' '}
                    <strong>Branding Toko (Logo &amp; QRIS)</strong>, Struk Thermal 58/80mm,
                    DP/Lunas &amp; Biaya Express
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>{proPrint.maxSavedQuotes ?? 300} Arsip Transaksi</strong>, Order Ulang,{' '}
                    <strong>CRM {proPrint.maxCustomers ?? 50} Pelanggan</strong> &amp; Laporan
                    Ringkasan Omzet
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Google Sheets, Drive</strong>, <strong>Gateway BYOK WA/Email</strong>{' '}
                    &amp; publikasi karya Galeri Publik
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleOpenCheckout('pro')}
              className="mt-7 h-10 w-full rounded-xl bg-indigo-600 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              {effectiveTier === 'pro' ? 'Perpanjang Paket Pro' : 'Pilih Paket Pro'}
            </button>
          </div>

          {/* Instansi / Percetakan */}
          <div className="studio-surface flex flex-col justify-between rounded-2xl p-6 sm:p-7">
            <div>
              <div className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-zinc-50">
                <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Instansi / Percetakan</span>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Untuk kampus, sekolah, lembaga pelatihan, perusahaan, &amp; percetakan skala usaha.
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
                  <span>
                    Semua fitur Pro + <strong>Cloud {formatMb(pricing.instCloudStorageMb)}</strong>{' '}
                    &amp; template Cloud tanpa batas
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>{pricing.instMonthlyCertQuota.toLocaleString('id-ID')} QR/bln</strong>,
                    Branding Logo Instansi &amp; <strong>Custom Domain Verifikasi</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Alat Percetakan Pro</strong> (Bleed 3 mm, Crop Marks, N-up) &amp;
                    multi-halaman hingga 12 halaman
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Ruang Tim (RBAC 5 Peran)</strong>, Persetujuan Batch, Log Audit,
                    Gateway Tim &amp; <strong>Gmail Massal</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>AI Hapus Background Pas Foto</strong> ({pricing.instDailyBgQuota ?? 12}
                    /hari · {pricing.instMonthlyBgQuota ?? 250}/bln) + Add-On Permanen
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>POS Percetakan Tanpa Batas + Analisis Dokumen AI</strong> (
                    {pricing.instDailyAiPrintQuota ?? 30}/hari · {pricing.instMonthlyAiPrintQuota ?? 500}
                    /bln, diskon Add-On {pricing.aiPrintAddonInstDiscountPct ?? 10}%) &amp; CRM Auto-Switch
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>SPK Operator</strong>, <strong>Pajak PPN 11%</strong>,{' '}
                    <strong>PIN Pemilik (SHA-256)</strong>, HPP/Laba &amp; Ekspor Excel/CSV
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    <strong>Mode Tampilan Kustom</strong> (pilih 30+ tombol/fitur sendiri, sinkron
                    Cloud &amp; opsi kunci PIN)
                  </span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => handleOpenCheckout('institution')}
              className="mt-7 h-10 w-full rounded-xl bg-zinc-900 text-[13px] font-semibold text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {effectiveTier === 'institution'
                ? 'Perpanjang Paket Instansi'
                : 'Pilih Paket Instansi'}
            </button>
          </div>
        </section>

        {/* Activation Voucher + Permanent Cloud Storage Add-On */}
        <section className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Voucher Aktivasi */}
          <div className="studio-surface rounded-2xl p-6 sm:p-7 lg:col-span-5">
            <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
              <Ticket className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Punya Kode Voucher Aktivasi?</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              Masukkan kode voucher dari Admin atau mitra resmi untuk langsung mengaktifkan paket
              Pro atau Instansi secara instan.
            </p>
            <form onSubmit={handleRedeemVoucher} className="mt-5 flex gap-2.5">
              <input
                type="text"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                placeholder="Contoh: PRO-8X2K9M"
                className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200/90 bg-white px-3.5 font-mono text-xs uppercase transition-colors focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
              />
              <button
                type="submit"
                disabled={redeemingVoucher || !voucherCode.trim()}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
              >
                {redeemingVoucher ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Tukar'}
              </button>
            </form>
          </div>

          {/* Add-On Kuota Penyimpanan Cloud Permanen (Pro & Instansi) */}
          <div className="studio-surface rounded-2xl p-6 sm:p-7 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                <HardDrive className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Add-On Kuota Penyimpanan Cloud Permanen</span>
              </div>
              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                Khusus Pro &amp; Instansi
              </span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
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
                    setManualChannelAddon(null);
                    setExactConfirmKind(null);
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
        <section className="studio-surface mt-6 rounded-2xl p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
              <Eraser className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Add-On Kuota Hapus Background Pas Foto (Permanen)</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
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
          <p className="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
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
                  setManualChannelBgAddon(null);
                  setExactConfirmKind(null);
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

        {/* Add-On Kuota Analisis Dokumen AI — Kalkulator Cetak (Permanen) */}
        <section className="studio-surface mt-6 rounded-2xl p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Add-On Kuota Analisis Dokumen AI — Kalkulator Cetak (Permanen)</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {paidActive && (
                <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                  Saldo Add-On: {aiPrintStatus.addonBalance} / {aiPrintStatus.addonMaxCap} Kuota
                  {aiPrintStatus.maxPurchasableAddon > 0
                    ? ` (bisa tambah maks. +${aiPrintStatus.maxPurchasableAddon})`
                    : ' (Penuh)'}
                </span>
              )}
              {aiPrintMemberDiscountPct > 0 ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Diskon Member Aktif {aiPrintMemberDiscountPct}% ({effectiveTier === 'institution' ? 'Instansi' : 'Pro'})
                </span>
              ) : (
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  Diskon Pro {pricing.aiPrintAddonProDiscountPct ?? 5}% · Instansi {pricing.aiPrintAddonInstDiscountPct ?? 10}%
                </span>
              )}
            </div>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Otomatis terpakai saat kuota Analisis AI harian/bulanan Kalkulator Cetak habis. Saldo Add-On{' '}
            <strong>permanen (tidak hangus ganti bulan)</strong> dan bebas batas harian. Tarif dasar satuan{' '}
            <strong className="font-mono">
              {formatIdr(pricing.aiPrintAddonPricePerQuotaIdr ?? 1045)}/analisis
            </strong>{' '}
            atau pilih paket hemat. Pelanggan aktif{' '}
            <strong>Pro hemat {pricing.aiPrintAddonProDiscountPct ?? 5}%</strong> dan{' '}
            <strong>Instansi hemat {pricing.aiPrintAddonInstDiscountPct ?? 10}%</strong> untuk paket hemat maupun satuan
            (batas total saldo akun <strong>{aiPrintStatus.addonMaxCap} kuota</strong>).
          </p>

          {/* 3 Quick Discount Blocks */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  qty: 20,
                  label: '+20 Analisis AI',
                  basePrice: pricing.aiPrintAddonBlock20Idr ?? 16500,
                  normal: (pricing.aiPrintAddonPricePerQuotaIdr ?? 1045) * 20,
                },
                {
                  qty: 50,
                  label: '+50 Analisis AI',
                  basePrice: pricing.aiPrintAddonBlock50Idr ?? 34375,
                  normal: (pricing.aiPrintAddonPricePerQuotaIdr ?? 1045) * 50,
                },
                {
                  qty: 150,
                  label: '+150 Analisis AI',
                  basePrice: pricing.aiPrintAddonBlock150Idr ?? 82500,
                  normal: (pricing.aiPrintAddonPricePerQuotaIdr ?? 1045) * 150,
                },
              ] as const
            ).map((blk) => {
              const exceedsCap = paidActive && blk.qty > aiPrintStatus.maxPurchasableAddon;
              const isSelected = effectiveAiPrintAddonQty === blk.qty && !exceedsCap;
              const memberDiscIdr = Math.round((blk.basePrice * aiPrintMemberDiscountPct) / 100);
              const finalBlkPrice = Math.max(0, blk.basePrice - memberDiscIdr);
              const totalSaveVsUnit = Math.max(0, blk.normal - finalBlkPrice);
              return (
                <button
                  key={blk.qty}
                  type="button"
                  disabled={exceedsCap}
                  onClick={() => setAiPrintAddonQty(blk.qty)}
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
                    {totalSaveVsUnit > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Hemat {formatIdr(totalSaveVsUnit)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                    {aiPrintMemberDiscountPct > 0 && (
                      <span className="text-[11px] text-zinc-400 line-through">
                        {formatIdr(blk.basePrice)}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      {formatIdr(finalBlkPrice)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Custom Quantity Slider + Input */}
          <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label
                htmlFor="ai-print-addon-qty-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Atau atur jumlah satuan bebas (1 – {paidActive ? aiPrintMaxSelectable : aiPrintStatus.addonMaxCap}{' '}
                analisis):
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={paidActive ? aiPrintMaxSelectable : aiPrintStatus.addonMaxCap}
                  step={1}
                  disabled={paidActive && aiPrintStatus.maxPurchasableAddon <= 0}
                  value={effectiveAiPrintAddonQty}
                  onChange={(e) => {
                    const maxVal = paidActive ? aiPrintMaxSelectable : aiPrintStatus.addonMaxCap;
                    setAiPrintAddonQty(Math.max(1, Math.min(maxVal, Number(e.target.value) || 1)));
                  }}
                  className="h-8 w-24 rounded-md border border-zinc-200 bg-white px-2 text-right font-mono text-xs font-semibold tabular-nums disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <span className="font-mono text-xs text-zinc-500">Analisis</span>
              </div>
            </div>
            <input
              id="ai-print-addon-qty-slider"
              type="range"
              min={1}
              max={paidActive ? aiPrintMaxSelectable : aiPrintStatus.addonMaxCap}
              step={1}
              disabled={paidActive && aiPrintStatus.maxPurchasableAddon <= 0}
              value={effectiveAiPrintAddonQty}
              onChange={(e) => setAiPrintAddonQty(Number(e.target.value))}
              className="mt-2.5 w-full accent-indigo-600 disabled:opacity-45"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Estimasi harga sekali bayar:
                </span>
                {aiPrintAddonCalc.memberDiscountIdr > 0 && (
                  <span className="font-mono text-xs text-zinc-400 line-through tabular-nums">
                    {formatIdr(aiPrintAddonCalc.baseAmountIdr)}
                  </span>
                )}
                <strong className="font-mono text-sm text-zinc-900 tabular-nums dark:text-zinc-100">
                  {formatIdr(aiPrintAddonCalc.afterMemberDiscountIdr)}
                </strong>
                {aiPrintAddonCalc.isBlockDiscount && (
                  <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                    (Paket Hemat)
                  </span>
                )}
                {aiPrintAddonCalc.memberDiscountPct > 0 && (
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    · Diskon {aiPrintAddonCalc.memberDiscountPct}% (-
                    {formatIdr(aiPrintAddonCalc.memberDiscountIdr)})
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={!paidActive || aiPrintStatus.maxPurchasableAddon <= 0}
                onClick={() => {
                  setManualRefAiPrintAddon('');
                  setManualChannelAiPrintAddon(null);
                  setExactConfirmKind(null);
                  setUseWalletAiPrintAddon((wallet?.balanceIdr ?? 0) > 0);
                  setAiPrintAddonUniqueCode(generateUniquePaymentCode());
                  setAiPrintAddonModalOpen(true);
                }}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {!paidActive
                  ? 'Aktifkan Pro/Instansi Dulu'
                  : aiPrintStatus.maxPurchasableAddon <= 0
                    ? `Saldo Penuh (${aiPrintStatus.addonMaxCap}/${aiPrintStatus.addonMaxCap})`
                    : `Beli +${aiPrintAddonCalc.addonAiPrintQuota} Analisis AI`}
              </button>
            </div>
          </div>
        </section>

        {/* Feature Comparison Table (Categorized + Filter Tabs) */}
        <section className="mt-12">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-bold tracking-[-0.02em] text-zinc-900 dark:text-zinc-50">
                Perbandingan Lengkap Fitur
              </h2>
              <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                Rincian hak akses dan kuota terbaru di seluruh modul myCertiCraft (
                {totalComparisonFeatures} fitur tersinkronisasi).
              </p>
            </div>
          </div>

          {/* Module Category Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter kategori perbandingan fitur"
            className="mt-5 flex flex-wrap gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={comparisonCategory === 'all'}
              onClick={() => setComparisonCategory('all')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold transition-colors ${
                comparisonCategory === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <span>Semua Fitur</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  comparisonCategory === 'all'
                    ? 'text-indigo-100'
                    : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                ({totalComparisonFeatures})
              </span>
            </button>
            {comparisonGroups.map((grp) => {
              const active = comparisonCategory === grp.id;
              return (
                <button
                  key={grp.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setComparisonCategory(grp.id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span>{grp.shortLabel}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-indigo-100' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    ({grp.rows.length})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="studio-surface mt-5 overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-zinc-200/85 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <th className="w-[38%] px-5 py-3.5 font-semibold text-zinc-700 dark:text-zinc-300">
                    Fitur
                  </th>
                  <th className="w-[20%] px-5 py-3.5 font-semibold text-zinc-700 dark:text-zinc-300">
                    Gratis
                  </th>
                  <th className="w-[21%] px-5 py-3.5 font-semibold text-indigo-600 dark:text-indigo-400">
                    Pro (Individu)
                  </th>
                  <th className="w-[21%] px-5 py-3.5 font-semibold text-zinc-900 dark:text-zinc-100">
                    Instansi / Percetakan
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800/85">
                {visibleComparisonGroups.map((grp) => (
                  <React.Fragment key={grp.id}>
                    <tr className="bg-zinc-50/90 dark:bg-zinc-900/40">
                      <td colSpan={4} className="px-5 py-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-[11px] font-bold tracking-wider text-indigo-700 uppercase dark:text-indigo-300">
                            {grp.title}
                          </span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {grp.description}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {grp.rows.map((row) => (
                      <tr
                        key={`${grp.id}-${row.label}`}
                        className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="px-5 py-3.5 font-medium text-zinc-800 dark:text-zinc-200">
                          {row.label}
                        </td>
                        {[row.free, row.pro, row.inst].map((val, idx) => (
                          <td key={idx} className="px-5 py-3.5 text-zinc-600 dark:text-zinc-300">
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
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Modal Checkout Langganan */}
      <Modal
        open={Boolean(checkoutTier && subBreakdown && exactConfirmKind !== 'sub')}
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
              disabled={
                submittingSub ||
                Boolean(
                  subBreakdown &&
                    subBreakdown.finalPayableIdr > 0 &&
                    payMethodSub === 'manual_transfer' &&
                    !manualChannelSub
                )
              }
              onClick={handleSubPrimaryClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingSub && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {subBreakdown && subBreakdown.finalPayableIdr === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodSub === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : !manualChannelSub
                      ? 'Pilih Tujuan Transfer Dulu'
                      : 'Buat Pesanan'}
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
              {subBreakdown.transactionFeeIdr > 0 && (
                <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                  <span>
                    Biaya Transaksi ({subBreakdown.transactionFeeRuleLabel})
                  </span>
                  <span className="font-mono tabular-nums">
                    +{formatIdr(subBreakdown.transactionFeeIdr)}
                  </span>
                </div>
              )}
              {subBreakdown.qrisWaivedUnderThreshold && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Biaya Transaksi QRIS</span>
                  <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
                </div>
              )}
              {subBreakdown.uniqueCodeIdr > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-400">
                  <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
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
                  Kode unik (Rp 100 – Rp 1.999) otomatis kembali ke Saldo Akun Anda (kredit non-tunai) setelah pembayaran disetujui.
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
                    <CreditCard className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div className="min-w-0">
                      <div className="font-semibold">Midtrans</div>
                      <div className="text-[10px] text-zinc-500 truncate">
                        {midtransReady ? 'QRIS, VA, E-Wallet' : 'Siap Konfigurasi'}
                        {midtransFeeBadge !== 'Gratis' ? ` · ${midtransFeeBadge}` : ''}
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
                    <Sparkles className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div className="min-w-0">
                      <div className="font-semibold">Transfer Manual</div>
                      <div className="text-[10px] text-zinc-500 truncate">Bank / QRIS</div>
                    </div>
                  </button>
                </div>

                {payMethodSub === 'manual_transfer' && (
                  <ManualPaymentPanel
                    pricing={pricing}
                    selectedChannel={manualChannelSub}
                    onSelectChannel={setManualChannelSub}
                    finalPayableIdr={subBreakdown.finalPayableIdr}
                    transactionFeeIdr={subBreakdown.transactionFeeIdr}
                    transactionFeeRuleLabel={subBreakdown.transactionFeeRuleLabel}
                    qrisWaivedUnderThreshold={subBreakdown.qrisWaivedUnderThreshold}
                    manualReference={manualRefSub}
                    onManualReferenceChange={setManualRefSub}
                    referencePlaceholder="Nama pengirim / nomor referensi transfer (opsional)"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal Checkout Add-On Kuota Cloud */}
      <Modal
        open={addonModalOpen && exactConfirmKind !== 'addon'}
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
              disabled={
                submittingAddon ||
                (addonFinalPayable > 0 && payMethodAddon === 'manual_transfer' && !manualChannelAddon)
              }
              onClick={handleAddonPrimaryClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingAddon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {addonFinalPayable === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodAddon === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : !manualChannelAddon
                      ? 'Pilih Tujuan Transfer Dulu'
                      : 'Buat Pesanan'}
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
            {addonCalc.transactionFeeIdr > 0 && (
              <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                <span>Biaya Transaksi ({addonCalc.transactionFeeRuleLabel})</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(addonCalc.transactionFeeIdr)}
                </span>
              </div>
            )}
            {addonCalc.qrisWaivedUnderThreshold && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Biaya Transaksi QRIS</span>
                <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
              </div>
            )}
            {addonCalc.uniqueCodeIdr > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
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
                Kode unik (Rp 100 – Rp 1.999) otomatis kembali ke Saldo Akun Anda (kredit non-tunai) setelah pembayaran disetujui.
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
                  <div>Midtrans (QRIS / VA)</div>
                  {midtransFeeBadge !== 'Gratis' && (
                    <div className="text-[10px] font-normal text-zinc-500">
                      Biaya: {midtransFeeBadge}
                    </div>
                  )}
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
                  <div>Transfer Manual</div>
                  <div className="text-[10px] font-normal text-zinc-500">Bank / QRIS</div>
                </button>
              </div>
              {payMethodAddon === 'manual_transfer' && (
                <ManualPaymentPanel
                  pricing={pricing}
                  selectedChannel={manualChannelAddon}
                  onSelectChannel={setManualChannelAddon}
                  finalPayableIdr={addonFinalPayable}
                  transactionFeeIdr={addonCalc.transactionFeeIdr}
                  transactionFeeRuleLabel={addonCalc.transactionFeeRuleLabel}
                  qrisWaivedUnderThreshold={addonCalc.qrisWaivedUnderThreshold}
                  manualReference={manualRefAddon}
                  onManualReferenceChange={setManualRefAddon}
                  referencePlaceholder="Nama pengirim / referensi transfer (opsional)"
                />
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Checkout Add-On Kuota Hapus Background */}
      <Modal
        open={bgAddonModalOpen && exactConfirmKind !== 'bg_addon'}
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
              disabled={
                submittingBgAddon ||
                (bgAddonFinalPayable > 0 && payMethodBgAddon === 'manual_transfer' && !manualChannelBgAddon)
              }
              onClick={handleBgAddonPrimaryClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingBgAddon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {bgAddonFinalPayable === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodBgAddon === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : !manualChannelBgAddon
                      ? 'Pilih Tujuan Transfer Dulu'
                      : 'Buat Pesanan'}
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
            {bgAddonCalc.transactionFeeIdr > 0 && (
              <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                <span>Biaya Transaksi ({bgAddonCalc.transactionFeeRuleLabel})</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(bgAddonCalc.transactionFeeIdr)}
                </span>
              </div>
            )}
            {bgAddonCalc.qrisWaivedUnderThreshold && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Biaya Transaksi QRIS</span>
                <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
              </div>
            )}
            {bgAddonCalc.uniqueCodeIdr > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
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
                Kode unik (Rp 100 – Rp 1.999) otomatis kembali ke Saldo Akun Anda (kredit non-tunai) setelah pembayaran disetujui.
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
                  <div>Midtrans (QRIS / VA)</div>
                  {midtransFeeBadge !== 'Gratis' && (
                    <div className="text-[10px] font-normal text-zinc-500">
                      Biaya: {midtransFeeBadge}
                    </div>
                  )}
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
                  <div>Transfer Manual</div>
                  <div className="text-[10px] font-normal text-zinc-500">Bank / QRIS</div>
                </button>
              </div>
              {payMethodBgAddon === 'manual_transfer' && (
                <ManualPaymentPanel
                  pricing={pricing}
                  selectedChannel={manualChannelBgAddon}
                  onSelectChannel={setManualChannelBgAddon}
                  finalPayableIdr={bgAddonFinalPayable}
                  transactionFeeIdr={bgAddonCalc.transactionFeeIdr}
                  transactionFeeRuleLabel={bgAddonCalc.transactionFeeRuleLabel}
                  qrisWaivedUnderThreshold={bgAddonCalc.qrisWaivedUnderThreshold}
                  manualReference={manualRefBgAddon}
                  onManualReferenceChange={setManualRefBgAddon}
                  referencePlaceholder="Nama pengirim / referensi transfer (opsional)"
                />
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Checkout Add-On Kuota Analisis Dokumen AI */}
      <Modal
        open={aiPrintAddonModalOpen && exactConfirmKind !== 'ai_print_addon'}
        onClose={() => setAiPrintAddonModalOpen(false)}
        title={`Beli Add-On Analisis AI +${aiPrintAddonCalc.addonAiPrintQuota} Kuota`}
        subtitle="Permanen (tidak hangus ganti bulan), bebas batas harian, dan otomatis terpakai saat kuota paket habis."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAiPrintAddonModalOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={
                submittingAiPrintAddon ||
                (aiPrintAddonFinalPayable > 0 &&
                  payMethodAiPrintAddon === 'manual_transfer' &&
                  !manualChannelAiPrintAddon)
              }
              onClick={handleAiPrintAddonPrimaryClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submittingAiPrintAddon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {aiPrintAddonFinalPayable === 0
                  ? 'Bayar Lunas dengan Saldo'
                  : payMethodAiPrintAddon === 'midtrans'
                    ? 'Bayar via Midtrans'
                    : !manualChannelAiPrintAddon
                      ? 'Pilih Tujuan Transfer Dulu'
                      : 'Buat Pesanan'}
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
                checked={useWalletAiPrintAddon}
                onChange={(e) => setUseWalletAiPrintAddon(e.target.checked)}
                className="h-4 w-4 accent-indigo-600"
              />
            </label>
          )}

          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex justify-between">
              <span className="text-zinc-500">Tambahan Kuota Analisis AI</span>
              <span className="font-mono font-semibold">
                +{aiPrintAddonCalc.addonAiPrintQuota} Analisis
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Total Saldo Setelah Pembelian</span>
              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                {aiPrintStatus.addonBalance + aiPrintAddonCalc.addonAiPrintQuota} /{' '}
                {aiPrintStatus.addonMaxCap} Kuota
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">
                Harga Dasar Add-On{aiPrintAddonCalc.isBlockDiscount ? ' (Paket Hemat)' : ' (Satuan)'}
              </span>
              <span className="font-mono tabular-nums">
                {formatIdr(aiPrintAddonCalc.baseAmountIdr)}
              </span>
            </div>
            {aiPrintAddonCalc.memberDiscountIdr > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>
                  Diskon Member Aktif {effectiveTier === 'institution' ? 'Instansi' : 'Pro'} (
                  {aiPrintAddonCalc.memberDiscountPct}%)
                </span>
                <span className="font-mono tabular-nums">
                  -{formatIdr(aiPrintAddonCalc.memberDiscountIdr)}
                </span>
              </div>
            )}
            {aiPrintAddonWalletUsed > 0 && (
              <div className="flex justify-between text-indigo-600 dark:text-indigo-400">
                <span>Potongan Saldo Akun</span>
                <span className="font-mono tabular-nums">-{formatIdr(aiPrintAddonWalletUsed)}</span>
              </div>
            )}
            {aiPrintAddonCalc.transactionFeeIdr > 0 && (
              <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                <span>Biaya Transaksi ({aiPrintAddonCalc.transactionFeeRuleLabel})</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(aiPrintAddonCalc.transactionFeeIdr)}
                </span>
              </div>
            )}
            {aiPrintAddonCalc.qrisWaivedUnderThreshold && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Biaya Transaksi QRIS</span>
                <span className="font-semibold">Gratis (≤ Rp 499.999)</span>
              </div>
            )}
            {aiPrintAddonCalc.uniqueCodeIdr > 0 && (
              <div className="flex justify-between text-amber-700 dark:text-amber-400">
                <span>Kode Unik Pembayaran (Kembali ke Saldo)</span>
                <span className="font-mono tabular-nums">
                  +{formatIdr(aiPrintAddonCalc.uniqueCodeIdr)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold dark:border-zinc-800">
              <span>Total Dibayar</span>
              <span className="font-mono tabular-nums">{formatIdr(aiPrintAddonFinalPayable)}</span>
            </div>
            {aiPrintAddonCalc.uniqueCodeIdr > 0 && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Kode unik (Rp 100 – Rp 1.999) otomatis kembali ke Saldo Akun Anda (kredit non-tunai) setelah pembayaran disetujui.
              </p>
            )}
          </div>

          {aiPrintAddonFinalPayable > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayMethodAiPrintAddon('midtrans')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodAiPrintAddon === 'midtrans'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div>Midtrans (QRIS / VA)</div>
                  {midtransFeeBadge !== 'Gratis' && (
                    <div className="text-[10px] font-normal text-zinc-500">
                      Biaya: {midtransFeeBadge}
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethodAiPrintAddon('manual_transfer')}
                  className={`rounded-lg border p-2.5 text-left font-semibold ${
                    payMethodAiPrintAddon === 'manual_transfer'
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div>Transfer Manual</div>
                  <div className="text-[10px] font-normal text-zinc-500">Bank / QRIS</div>
                </button>
              </div>
              {payMethodAiPrintAddon === 'manual_transfer' && (
                <ManualPaymentPanel
                  pricing={pricing}
                  selectedChannel={manualChannelAiPrintAddon}
                  onSelectChannel={setManualChannelAiPrintAddon}
                  finalPayableIdr={aiPrintAddonFinalPayable}
                  transactionFeeIdr={aiPrintAddonCalc.transactionFeeIdr}
                  transactionFeeRuleLabel={aiPrintAddonCalc.transactionFeeRuleLabel}
                  qrisWaivedUnderThreshold={aiPrintAddonCalc.qrisWaivedUnderThreshold}
                  manualReference={manualRefAiPrintAddon}
                  onManualReferenceChange={setManualRefAiPrintAddon}
                  referencePlaceholder="Nama pengirim / referensi transfer (opsional)"
                />
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Popup Konfirmasi Profesional: Wajib Transfer Sama Persis Hingga Digit Terakhir */}
      <ManualTransferExactConfirmModal
        open={
          (exactConfirmKind === 'sub' && Boolean(checkoutTier && subBreakdown)) ||
          (exactConfirmKind === 'addon' && addonModalOpen) ||
          (exactConfirmKind === 'bg_addon' && bgAddonModalOpen) ||
          (exactConfirmKind === 'ai_print_addon' && aiPrintAddonModalOpen)
        }
        itemLabel={
          exactConfirmKind === 'sub'
            ? `Paket ${checkoutTier === 'institution' ? 'Instansi / Percetakan' : 'Pro'} (${cycle === 'yearly' ? 'Tahunan' : 'Bulanan'})`
            : exactConfirmKind === 'addon'
              ? `Add-On Cloud +${formatMb(addonCalc.addonMb)}`
              : exactConfirmKind === 'bg_addon'
                ? `Add-On Hapus Background +${bgAddonCalc.addonBgQuota} Kuota`
                : `Add-On Analisis Dokumen AI +${aiPrintAddonCalc.addonAiPrintQuota} Kuota`
        }
        channelLabel={
          exactConfirmKind === 'sub'
            ? resolveManualChannelLabel(manualChannelSub)
            : exactConfirmKind === 'addon'
              ? resolveManualChannelLabel(manualChannelAddon)
              : exactConfirmKind === 'bg_addon'
                ? resolveManualChannelLabel(manualChannelBgAddon)
                : resolveManualChannelLabel(manualChannelAiPrintAddon)
        }
        finalPayableIdr={
          exactConfirmKind === 'sub'
            ? (subBreakdown?.finalPayableIdr ?? 0)
            : exactConfirmKind === 'addon'
              ? addonFinalPayable
              : exactConfirmKind === 'bg_addon'
                ? bgAddonFinalPayable
                : aiPrintAddonFinalPayable
        }
        transactionFeeIdr={
          exactConfirmKind === 'sub'
            ? (subBreakdown?.transactionFeeIdr ?? 0)
            : exactConfirmKind === 'addon'
              ? addonCalc.transactionFeeIdr
              : exactConfirmKind === 'bg_addon'
                ? bgAddonCalc.transactionFeeIdr
                : aiPrintAddonCalc.transactionFeeIdr
        }
        uniqueCodeIdr={
          exactConfirmKind === 'sub'
            ? (subBreakdown?.uniqueCodeIdr ?? 0)
            : exactConfirmKind === 'addon'
              ? addonCalc.uniqueCodeIdr
              : exactConfirmKind === 'bg_addon'
                ? bgAddonCalc.uniqueCodeIdr
                : aiPrintAddonCalc.uniqueCodeIdr
        }
        submitting={
          submittingSub || submittingAddon || submittingBgAddon || submittingAiPrintAddon
        }
        onCancel={() => setExactConfirmKind(null)}
        onConfirm={() => {
          if (exactConfirmKind === 'sub') void handleConfirmSubOrder();
          else if (exactConfirmKind === 'addon') void handleConfirmAddonOrder();
          else if (exactConfirmKind === 'bg_addon') void handleConfirmBgAddonOrder();
          else if (exactConfirmKind === 'ai_print_addon') void handleConfirmAiPrintAddonOrder();
        }}
      />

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
