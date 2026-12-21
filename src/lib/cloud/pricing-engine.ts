import type {
  CouponRecord,
  PricingConfig,
  SubscriptionRecord,
  SubscriptionTier,
} from '@/src/types/cloud';

export const FREE_DAILY_DOWNLOAD_LIMIT = 2;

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
  const finalPayableIdr = Math.max(0, subtotalAfterDiscountIdr - walletUsedIdr);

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
