import type {
  CouponRecord,
  PricingConfig,
  SubscriptionRecord,
  SubscriptionTier,
} from '@/src/types/cloud';

export const FREE_DAILY_DOWNLOAD_LIMIT = 2;
export const UNIQUE_CODE_MIN = 100;
export const UNIQUE_CODE_MAX = 9999;

export function generateUniquePaymentCode(): number {
  const span = UNIQUE_CODE_MAX - UNIQUE_CODE_MIN + 1;
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const limit = Math.floor(0x100000000 / span) * span;
    const buf = new Uint32Array(1);
    let value = 0;
    do {
      globalThis.crypto.getRandomValues(buf);
      value = buf[0] ?? 0;
    } while (value >= limit);
    return UNIQUE_CODE_MIN + (value % span);
  }
  return UNIQUE_CODE_MIN + Math.floor(Math.random() * span);
}

export function sanitizeUniquePaymentCode(value: number | undefined | null): number {
  const n = Math.floor(Number(value));
  if (Number.isFinite(n) && n >= UNIQUE_CODE_MIN && n <= UNIQUE_CODE_MAX) {
    return n;
  }
  return generateUniquePaymentCode();
}

export function formatIdr(amount: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export function formatMb(mb: number): string {
  if (mb >= 1024) {
    const gb = mb / 1024;
    return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(2)} GB`;
  }
  return `${Math.round(mb * 10) / 10} MB`;
}

export function getCurrentPeriodKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function isPaidSubscriptionActive(sub: SubscriptionRecord | null | undefined): boolean {
  if (!sub) return false;
  if (sub.tier === 'free') return false;
  if (sub.status !== 'active') return false;
  if (sub.expiresAt) {
    const exp = Date.parse(sub.expiresAt);
    if (Number.isFinite(exp) && exp < Date.now()) {
      return false;
    }
  }
  return true;
}

export function getEffectiveTier(sub: SubscriptionRecord | null | undefined): SubscriptionTier {
  if (!isPaidSubscriptionActive(sub)) return 'free';
  return sub!.tier;
}

export function getTierBaseCloudQuotaMb(tier: SubscriptionTier, pricing: PricingConfig): number {
  if (tier === 'institution') return pricing.instCloudStorageMb;
  if (tier === 'pro') return pricing.proCloudStorageMb;
  return pricing.freeCloudStorageMb;
}

export function getEffectiveCloudQuotaMb(
  sub: SubscriptionRecord | null | undefined,
  pricing: PricingConfig
): number {
  const tier = getEffectiveTier(sub);
  const base = getTierBaseCloudQuotaMb(tier, pricing);
  const paidAddon = isPaidSubscriptionActive(sub) ? sub?.permanentAddonMb ?? 0 : 0;
  const adminBonus = sub?.adminBonusMb ?? 0;
  return Math.max(0, base + paidAddon + adminBonus);
}

export function getMonthlyCertQuotaLimit(tier: SubscriptionTier, pricing: PricingConfig): number {
  if (tier === 'institution') return pricing.instMonthlyCertQuota;
  if (tier === 'pro') return pricing.proMonthlyCertQuota;
  return 0;
}

export function getRenewalDiscountPct(
  tier: 'pro' | 'institution',
  cycle: 'monthly' | 'yearly',
  pricing: PricingConfig
): number {
  if (tier === 'pro') {
    return cycle === 'yearly' ? pricing.proRenewalYearlyPct : pricing.proRenewalMonthlyPct;
  }
  return cycle === 'yearly' ? pricing.instRenewalYearlyPct : pricing.instRenewalMonthlyPct;
}

export function getBasePlanPrice(
  tier: 'pro' | 'institution',
  cycle: 'monthly' | 'yearly',
  pricing: PricingConfig
): number {
  if (tier === 'pro') {
    return cycle === 'yearly' ? pricing.proYearlyIdr : pricing.proMonthlyIdr;
  }
  return cycle === 'yearly' ? pricing.instYearlyIdr : pricing.instMonthlyIdr;
}

export function getOriginalPlanPrice(
  tier: 'pro' | 'institution',
  cycle: 'monthly' | 'yearly',
  pricing: PricingConfig
): number {
  if (tier === 'pro') {
    return cycle === 'yearly' ? pricing.proYearlyOriginalIdr : pricing.proMonthlyOriginalIdr;
  }
  return cycle === 'yearly' ? pricing.instYearlyOriginalIdr : pricing.instMonthlyOriginalIdr;
}

export interface CheckoutBreakdown {
  baseAmountIdr: number;
  autoDiscountLabel: string | null;
  autoDiscountPct: number;
  autoDiscountIdr: number;
  couponCode: string | null;
  couponDiscountIdr: number;
  cappedByMaxPct: boolean;
  maxCombinedDiscountPct: number;
  totalDiscountIdr: number;
  subtotalAfterDiscountIdr: number;
  walletUsedIdr: number;
  subtotalBeforeUniqueCodeIdr: number;
  uniqueCodeIdr: number;
  finalPayableIdr: number;
}

export function calculateSubscriptionCheckout(params: {
  tier: 'pro' | 'institution';
  cycle: 'monthly' | 'yearly';
  pricing: PricingConfig;
  isRenewal: boolean;
  hasReferralNewUserDiscount: boolean;
  coupon?: CouponRecord | null;
  walletBalanceIdr: number;
  useWallet: boolean;
  uniqueCodeIdr?: number;
}): CheckoutBreakdown {
  const {
    tier,
    cycle,
    pricing,
    isRenewal,
    hasReferralNewUserDiscount,
    coupon,
    walletBalanceIdr,
    useWallet,
    uniqueCodeIdr: rawUniqueCodeIdr = 0,
  } = params;

  const baseAmountIdr = getBasePlanPrice(tier, cycle, pricing);
  let autoDiscountPct = 0;
  let autoDiscountLabel: string | null = null;

  if (isRenewal) {
    autoDiscountPct = Math.max(0, Number(getRenewalDiscountPct(tier, cycle, pricing)) || 0);
    if (autoDiscountPct > 0) {
      autoDiscountLabel = `Diskon Perpanjangan (${autoDiscountPct}%)`;
    }
  } else {
    const refPct = Math.max(0, Math.min(50, Number(pricing.referralNewUserDiscountPct) || 0));
    if (hasReferralNewUserDiscount && refPct > 0) {
      autoDiscountPct = refPct;
      autoDiscountLabel = `Diskon Referral Pengguna Baru (${autoDiscountPct}%)`;
    }
  }

  const autoDiscountIdr = Math.round((baseAmountIdr * autoDiscountPct) / 100);

  let rawCouponDiscountIdr = 0;
  let validCouponCode: string | null = null;
  if (
    coupon &&
    coupon.active &&
    coupon.usedCount < coupon.maxUses &&
    (coupon.applicableTier === 'all' || coupon.applicableTier === tier) &&
    (!coupon.expiresAt || Date.parse(coupon.expiresAt) > Date.now())
  ) {
    validCouponCode = coupon.code;
    if (coupon.discountType === 'percent') {
      rawCouponDiscountIdr = Math.round(
        (baseAmountIdr * Math.min(100, Number(coupon.discountValue) || 0)) / 100
      );
    } else {
      rawCouponDiscountIdr = Math.round(Number(coupon.discountValue) || 0);
    }
  }

  const maxPct = Math.max(0, Math.min(90, Number(pricing.maxCombinedDiscountPct) || 40));
  const maxAllowedDiscountIdr = Math.round((baseAmountIdr * maxPct) / 100);
  const rawCombined = autoDiscountIdr + rawCouponDiscountIdr;
  const cappedByMaxPct = rawCombined > maxAllowedDiscountIdr;
  const totalDiscountIdr = Math.min(baseAmountIdr, Math.min(rawCombined, maxAllowedDiscountIdr));
  const couponDiscountIdr = Math.max(0, totalDiscountIdr - autoDiscountIdr);

  const subtotalAfterDiscountIdr = Math.max(0, baseAmountIdr - totalDiscountIdr);
  const walletUsedIdr = useWallet
    ? Math.min(subtotalAfterDiscountIdr, Math.max(0, Math.floor(walletBalanceIdr)))
    : 0;
  const subtotalBeforeUniqueCodeIdr = Math.max(0, subtotalAfterDiscountIdr - walletUsedIdr);
  const clampedUniqueCode =
    subtotalBeforeUniqueCodeIdr > 0
      ? Math.max(0, Math.min(UNIQUE_CODE_MAX, Math.floor(Number(rawUniqueCodeIdr) || 0)))
      : 0;
  const finalPayableIdr = subtotalBeforeUniqueCodeIdr + clampedUniqueCode;

  return {
    baseAmountIdr,
    autoDiscountLabel,
    autoDiscountPct,
    autoDiscountIdr,
    couponCode: validCouponCode,
    couponDiscountIdr,
    cappedByMaxPct,
    maxCombinedDiscountPct: pricing.maxCombinedDiscountPct,
    totalDiscountIdr,
    subtotalAfterDiscountIdr,
    walletUsedIdr,
    subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: clampedUniqueCode,
    finalPayableIdr,
  };
}

export function calculateStorageAddonPrice(addonMb: number, pricing: PricingConfig): {
  addonMb: number;
  baseAmountIdr: number;
  isBlockDiscount: boolean;
} {
  const cleanMb = Math.max(1, Math.min(10240, Math.floor(addonMb)));
  if (cleanMb === 100) {
    return { addonMb: 100, baseAmountIdr: pricing.addonBlock100MbIdr, isBlockDiscount: true };
  }
  if (cleanMb === 500) {
    return { addonMb: 500, baseAmountIdr: pricing.addonBlock500MbIdr, isBlockDiscount: true };
  }
  if (cleanMb === 1024) {
    return { addonMb: 1024, baseAmountIdr: pricing.addonBlock1024MbIdr, isBlockDiscount: true };
  }
  return {
    addonMb: cleanMb,
    baseAmountIdr: cleanMb * pricing.addonPricePerMbIdr,
    isBlockDiscount: false,
  };
}

export interface AddonCheckoutBreakdown {
  addonMb: number;
  baseAmountIdr: number;
  isBlockDiscount: boolean;
  walletUsedIdr: number;
  subtotalBeforeUniqueCodeIdr: number;
  uniqueCodeIdr: number;
  finalPayableIdr: number;
}

export function calculateAddonCheckout(params: {
  addonMb: number;
  pricing: PricingConfig;
  walletBalanceIdr: number;
  useWallet: boolean;
  uniqueCodeIdr?: number;
}): AddonCheckoutBreakdown {
  const base = calculateStorageAddonPrice(params.addonMb, params.pricing);
  const walletUsedIdr = params.useWallet
    ? Math.min(base.baseAmountIdr, Math.max(0, Math.floor(params.walletBalanceIdr)))
    : 0;
  const subtotalBeforeUniqueCodeIdr = Math.max(0, base.baseAmountIdr - walletUsedIdr);
  const clampedUniqueCode =
    subtotalBeforeUniqueCodeIdr > 0
      ? Math.max(0, Math.min(UNIQUE_CODE_MAX, Math.floor(Number(params.uniqueCodeIdr) || 0)))
      : 0;
  return {
    ...base,
    walletUsedIdr,
    subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: clampedUniqueCode,
    finalPayableIdr: subtotalBeforeUniqueCodeIdr + clampedUniqueCode,
  };
}

// ============================================================================
// KUOTA HAPUS BACKGROUND PAS FOTO (WIB UTC+7) & ADD-ON KUOTA PERMANEN
// ============================================================================

export const BG_ADDON_ABSOLUTE_MAX_QUOTA = 150;

export function getWibDateKey(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWibPeriodKey(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getBgAddonMaxCap(pricing: PricingConfig): number {
  const raw = Number(pricing.bgAddonMaxPurchaseQuota ?? BG_ADDON_ABSOLUTE_MAX_QUOTA);
  if (!Number.isFinite(raw)) return BG_ADDON_ABSOLUTE_MAX_QUOTA;
  return Math.max(1, Math.min(BG_ADDON_ABSOLUTE_MAX_QUOTA, Math.floor(raw)));
}

export function getBgQuotaLimits(
  tier: SubscriptionTier,
  pricing: PricingConfig
): { dailyLimit: number; monthlyLimit: number } {
  if (tier === 'institution') {
    return {
      dailyLimit: Math.max(0, Math.round(pricing.instDailyBgQuota ?? 12)),
      monthlyLimit: Math.max(0, Math.round(pricing.instMonthlyBgQuota ?? 250)),
    };
  }
  if (tier === 'pro') {
    return {
      dailyLimit: Math.max(0, Math.round(pricing.proDailyBgQuota ?? 5)),
      monthlyLimit: Math.max(0, Math.round(pricing.proMonthlyBgQuota ?? 100)),
    };
  }
  return { dailyLimit: 0, monthlyLimit: 0 };
}

export interface BgQuotaStatus {
  tier: SubscriptionTier;
  isEligible: boolean;
  dateKey: string;
  periodKey: string;
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  addonBalance: number;
  addonMaxCap: number;
  maxPurchasableAddon: number;
  canUseIncluded: boolean;
  canUseAddon: boolean;
  canUseNow: boolean;
  nextSource: 'included' | 'addon' | 'none';
}

export function getBgQuotaStatus(
  sub: SubscriptionRecord | null | undefined,
  pricing: PricingConfig,
  isAdmin = false,
  now: Date = new Date()
): BgQuotaStatus {
  const rawTier = getEffectiveTier(sub);
  const tier: SubscriptionTier = isAdmin && rawTier === 'free' ? 'institution' : rawTier;
  const isEligible = isAdmin || tier === 'pro' || tier === 'institution';
  const dateKey = getWibDateKey(now);
  const periodKey = getWibPeriodKey(now);
  const { dailyLimit, monthlyLimit } = getBgQuotaLimits(tier, pricing);
  const addonMaxCap = getBgAddonMaxCap(pricing);

  const dailyUsed =
    sub?.bgDailyUsedDate === dateKey ? Math.max(0, Math.floor(Number(sub?.bgDailyUsedCount ?? 0))) : 0;
  const monthlyUsed =
    sub?.bgMonthlyUsedPeriod === periodKey
      ? Math.max(0, Math.floor(Number(sub?.bgMonthlyUsedCount ?? 0)))
      : 0;
  const addonBalance = Math.max(
    0,
    Math.min(addonMaxCap, Math.floor(Number(sub?.bgAddonQuotaRemaining ?? 0)))
  );

  const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);
  const monthlyRemaining = Math.max(0, monthlyLimit - monthlyUsed);
  const canUseIncluded = isEligible && dailyRemaining > 0 && monthlyRemaining > 0;
  const canUseAddon = isEligible && addonBalance > 0;
  const canUseNow = isAdmin || canUseIncluded || canUseAddon;
  const nextSource: 'included' | 'addon' | 'none' = canUseIncluded
    ? 'included'
    : canUseAddon
    ? 'addon'
    : isAdmin
    ? 'included'
    : 'none';

  return {
    tier,
    isEligible,
    dateKey,
    periodKey,
    dailyLimit,
    dailyUsed,
    dailyRemaining,
    monthlyLimit,
    monthlyUsed,
    monthlyRemaining,
    addonBalance,
    addonMaxCap,
    maxPurchasableAddon: Math.max(0, addonMaxCap - addonBalance),
    canUseIncluded,
    canUseAddon,
    canUseNow,
    nextSource,
  };
}

export function calculateBgAddonPrice(
  addonBgQuota: number,
  pricing: PricingConfig
): {
  addonBgQuota: number;
  baseAmountIdr: number;
  normalAmountIdr: number;
  savingsIdr: number;
  isBlockDiscount: boolean;
} {
  const maxCap = getBgAddonMaxCap(pricing);
  const cleanQty = Math.max(1, Math.min(maxCap, Math.floor(Number(addonBgQuota) || 1)));
  const unitPrice = Math.max(100, Math.round(pricing.bgAddonPricePerQuotaIdr ?? 1000));
  const block10 = Math.max(1000, Math.round(pricing.bgAddonBlock10Idr ?? 7500));
  const block50 = Math.max(5000, Math.round(pricing.bgAddonBlock50Idr ?? 40000));
  const block100 = Math.max(10000, Math.round(pricing.bgAddonBlock100Idr ?? 85000));
  const normalAmountIdr = cleanQty * unitPrice;

  if (cleanQty === 10) {
    return {
      addonBgQuota: 10,
      baseAmountIdr: block10,
      normalAmountIdr,
      savingsIdr: Math.max(0, normalAmountIdr - block10),
      isBlockDiscount: block10 < normalAmountIdr,
    };
  }
  if (cleanQty === 50) {
    return {
      addonBgQuota: 50,
      baseAmountIdr: block50,
      normalAmountIdr,
      savingsIdr: Math.max(0, normalAmountIdr - block50),
      isBlockDiscount: block50 < normalAmountIdr,
    };
  }
  if (cleanQty === 100) {
    return {
      addonBgQuota: 100,
      baseAmountIdr: block100,
      normalAmountIdr,
      savingsIdr: Math.max(0, normalAmountIdr - block100),
      isBlockDiscount: block100 < normalAmountIdr,
    };
  }
  return {
    addonBgQuota: cleanQty,
    baseAmountIdr: normalAmountIdr,
    normalAmountIdr,
    savingsIdr: 0,
    isBlockDiscount: false,
  };
}

export interface BgAddonCheckoutBreakdown {
  addonBgQuota: number;
  baseAmountIdr: number;
  normalAmountIdr: number;
  savingsIdr: number;
  isBlockDiscount: boolean;
  walletUsedIdr: number;
  subtotalBeforeUniqueCodeIdr: number;
  uniqueCodeIdr: number;
  finalPayableIdr: number;
}

export function calculateBgAddonCheckout(params: {
  addonBgQuota: number;
  pricing: PricingConfig;
  walletBalanceIdr: number;
  useWallet: boolean;
  uniqueCodeIdr?: number;
}): BgAddonCheckoutBreakdown {
  const base = calculateBgAddonPrice(params.addonBgQuota, params.pricing);
  const walletUsedIdr = params.useWallet
    ? Math.min(base.baseAmountIdr, Math.max(0, Math.floor(params.walletBalanceIdr)))
    : 0;
  const subtotalBeforeUniqueCodeIdr = Math.max(0, base.baseAmountIdr - walletUsedIdr);
  const clampedUniqueCode =
    subtotalBeforeUniqueCodeIdr > 0
      ? Math.max(0, Math.min(UNIQUE_CODE_MAX, Math.floor(Number(params.uniqueCodeIdr) || 0)))
      : 0;
  return {
    ...base,
    walletUsedIdr,
    subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: clampedUniqueCode,
    finalPayableIdr: subtotalBeforeUniqueCodeIdr + clampedUniqueCode,
  };
}

