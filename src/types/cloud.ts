export type SubscriptionTier = 'free' | 'pro' | 'institution';
export type BillingCycle = 'none' | 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'expired';

export interface PricingConfig {
  proMonthlyIdr: number;
  proYearlyIdr: number;
  instMonthlyIdr: number;
  instYearlyIdr: number;
  proMonthlyOriginalIdr: number;
  proYearlyOriginalIdr: number;
  instMonthlyOriginalIdr: number;
  instYearlyOriginalIdr: number;
  freeCloudStorageMb: number;
  proCloudStorageMb: number;
  instCloudStorageMb: number;
  proMaxCloudTemplates: number;
  proMonthlyCertQuota: number;
  instMonthlyCertQuota: number;
  addonPricePerMbIdr: number;
  addonBlock100MbIdr: number;
  addonBlock500MbIdr: number;
  addonBlock1024MbIdr: number;
  proRenewalMonthlyPct: number;
  proRenewalYearlyPct: number;
  instRenewalMonthlyPct: number;
  instRenewalYearlyPct: number;
  maxCombinedDiscountPct: number;
  referralNewUserDiscountPct: number;
  referralCommissionPct: number;
  manualBankName: string;
  manualBankAccount: string;
  manualBankHolder: string;
  manualQrisNote: string;
  midtransEnabled: boolean;
  // Fase 2: Galeri Template Publik & Komisi Kreator
  freeTemplateCommissionIdr: number;
  freeTemplateMonthlyCapIdr: number;
  paidTemplateCreatorSharePct: number;
  paidTemplateMinPriceIdr: number;
  paidTemplateMaxPriceIdr: number;
  updatedAt: string;
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  proMonthlyIdr: 49000,
  proYearlyIdr: 470000,
  instMonthlyIdr: 149000,
  instYearlyIdr: 1430000,
  proMonthlyOriginalIdr: 55000,
  proYearlyOriginalIdr: 528000,
  instMonthlyOriginalIdr: 165000,
  instYearlyOriginalIdr: 1585000,
  freeCloudStorageMb: 5,
  proCloudStorageMb: 100,
  instCloudStorageMb: 1024,
  proMaxCloudTemplates: 50,
  proMonthlyCertQuota: 500,
  instMonthlyCertQuota: 5000,
  addonPricePerMbIdr: 500,
  addonBlock100MbIdr: 45000,
  addonBlock500MbIdr: 200000,
  addonBlock1024MbIdr: 380000,
  proRenewalMonthlyPct: 10,
  proRenewalYearlyPct: 15,
  instRenewalMonthlyPct: 15,
  instRenewalYearlyPct: 20,
  maxCombinedDiscountPct: 40,
  referralNewUserDiscountPct: 10,
  referralCommissionPct: 15,
  manualBankName: 'Bank BCA / QRIS Resmi',
  manualBankAccount: 'Silakan atur di Panel Admin',
  manualBankHolder: 'Pengelola myCertiCraft',
  manualQrisNote: 'Sertakan kode referensi pesanan pada berita transfer agar verifikasi lebih cepat.',
  midtransEnabled: true,
  freeTemplateCommissionIdr: 500,
  freeTemplateMonthlyCapIdr: 100000,
  paidTemplateCreatorSharePct: 80,
  paidTemplateMinPriceIdr: 5000,
  paidTemplateMaxPriceIdr: 100000,
  updatedAt: new Date().toISOString(),
};

export interface LegalConfig {
  brandName: string;
  operatorName: string;
  supportEmail: string;
  privacyEmail: string;
  whatsappSupport: string;
  businessAddress: string;
  effectiveDate: string;
  updatedAt: string;
}

export const DEFAULT_LEGAL_CONFIG: LegalConfig = {
  brandName: 'myCertiCraft',
  operatorName: 'Tim Pengelola myCertiCraft Indonesia',
  supportEmail: 'support@mycerticraft.id',
  privacyEmail: 'privacy@mycerticraft.id',
  whatsappSupport: '+62 812-0000-0000',
  businessAddress: 'Indonesia (dapat disesuaikan oleh Admin di Panel Admin)',
  effectiveDate: '19 Desember 2026',
  updatedAt: new Date().toISOString(),
};

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  referralCode: string;
  referredBy?: string | null;
  referralBonusClaimed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  uid: string;
  tier: SubscriptionTier;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  expiresAt?: string;
  hasSubscribedBefore: boolean;
  permanentAddonMb: number;
  adminBonusMb: number;
  monthlyIssuedCount: number;
  monthlyIssuedPeriod: string; // YYYY-MM
  activatedVia: 'free' | 'voucher' | 'wallet' | 'manual_admin' | 'midtrans';
  lastVoucherCode?: string;
  updatedAt: string;
}

export interface DailyQuotaRecord {
  uid: string;
  dateKey: string; // YYYY-MM-DD
  count: number;
  updatedAt: string;
}

export interface CloudUsageRecord {
  uid: string;
  templatesBytes: number;
  assetsBytes: number;
  batchesBytes: number;
  totalBytes: number;
  updatedAt: string;
}

export interface WalletRecord {
  uid: string;
  balanceIdr: number;
  totalEarnedReferralIdr: number;
  totalEarnedCreatorIdr?: number;
  lastCommissionTemplateId?: string;
  totalTopupIdr: number;
  totalSpentIdr: number;
  updatedAt: string;
}

export type WalletTxType =
  | 'topup'
  | 'referral_commission'
  | 'creator_commission'
  | 'template_purchase'
  | 'subscription_payment'
  | 'addon_payment'
  | 'admin_adjustment';

export interface WalletTransactionRecord {
  id: string;
  uid: string;
  type: WalletTxType;
  amountIdr: number;
  description: string;
  referenceId?: string;
  createdAt: string;
}

export interface VoucherRecord {
  code: string;
  tier: 'pro' | 'institution';
  billingCycle: 'monthly' | 'yearly';
  durationDays: number;
  status: 'active' | 'redeemed' | 'disabled';
  createdBy: string;
  redeemedBy?: string | null;
  redeemedAt?: string | null;
  note?: string;
  createdAt: string;
}

export interface CouponRecord {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  applicableTier: 'all' | 'pro' | 'institution';
  maxUses: number;
  usedCount: number;
  expiresAt?: string;
  active: boolean;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentOrderKind =
  | 'subscription'
  | 'storage_addon'
  | 'wallet_topup'
  | 'template_purchase';

export interface PaymentRequestRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName?: string;
  kind: PaymentOrderKind;
  targetTier?: 'none' | 'pro' | 'institution';
  billingCycle?: BillingCycle;
  addonMb?: number;
  publicTemplateId?: string;
  publicTemplateTitle?: string;
  creatorUid?: string;
  baseAmountIdr: number;
  autoDiscountPct?: number;
  couponCode?: string;
  couponDiscountIdr?: number;
  totalDiscountIdr?: number;
  walletUsedIdr: number;
  finalPayableIdr: number;
  method: 'midtrans' | 'manual_transfer' | 'wallet';
  status: 'pending' | 'approved' | 'rejected';
  paymentReference?: string;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralRecord {
  id: string;
  referrerUid: string;
  referredUid: string;
  referredName?: string;
  referralCode: string;
  status: 'registered' | 'converted';
  commissionIdr: number;
  orderId?: string;
  createdAt: string;
  convertedAt?: string;
}

export interface AccountDeletionRequestRecord {
  id: string;
  uid: string;
  userEmail: string;
  userName?: string;
  reason?: string;
  status: 'pending' | 'completed' | 'cancelled';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudTemplateRecord {
  id: string;
  ownerId: string;
  name: string;
  sizeBytes: number;
  templateData: Record<string, unknown>;
  updatedAt: string;
}

export interface IssuanceBatchRecord {
  id: string;
  ownerId: string;
  templateId: string;
  templateName?: string;
  eventTitle: string;
  issuerName: string;
  issuerLogoDataUrl?: string;
  portalSlug: string;
  allowPdfDownload: boolean;
  totalIssued: number;
  revokedCount: number;
  sizeBytes?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicPortalRecord {
  slug: string;
  batchId: string;
  ownerId: string;
  eventTitle: string;
  issuerName: string;
  issuerLogoDataUrl?: string;
  allowPdfDownload: boolean;
  templateSnapshot?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface IssuedCertificateRecord {
  code: string;
  batchId: string;
  portalSlug: string;
  ownerId: string;
  recipientName: string;
  serialNumber?: string;
  eventTitle: string;
  issuerName: string;
  issuerLogoDataUrl?: string;
  issueDate: string;
  status: 'active' | 'revoked';
  revokedReason?: string;
  allowPdfDownload: boolean;
  publicValues?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface PortalLookupRecord {
  hash: string;
  portalSlug: string;
  batchId: string;
  ownerId: string;
  certCode: string;
  createdAt: string;
}

// ============================================================================
// FASE 2: GALERI TEMPLATE PUBLIK & KOMISI KREATOR
// ============================================================================

export type PublicTemplateCategory =
  | 'seminar'
  | 'pelatihan'
  | 'lomba'
  | 'akademik'
  | 'korporat'
  | 'lainnya';

export type PublicTemplateStatus = 'pending_review' | 'approved' | 'rejected' | 'hidden';

export interface PublicTemplateRecord {
  id: string;
  creatorUid: string;
  creatorName: string;
  title: string;
  category: PublicTemplateCategory;
  description: string;
  thumbnailDataUrl: string;
  templatePayload: Record<string, unknown>;
  accessType: 'free' | 'paid';
  priceIdr: number;
  status: PublicTemplateStatus;
  rejectionReason?: string;
  usageCount: number;
  purchaseCount: number;
  totalEarnedIdr: number;
  monthlyEarnedMap?: Record<string, number>;
  paperLabel: string;
  pageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TemplatePurchaseRecord {
  id: string; // `${publicTemplateId}_${buyerUid}`
  publicTemplateId: string;
  buyerUid: string;
  creatorUid: string;
  priceIdr: number;
  creatorEarnedIdr: number;
  platformFeeIdr: number;
  method: 'wallet' | 'manual_transfer' | 'midtrans';
  createdAt: string;
}

export interface TemplateUsageClaimRecord {
  id: string; // `${publicTemplateId}_${userUid}`
  publicTemplateId: string;
  userUid: string;
  creatorUid: string;
  commissionIdr: number;
  periodKey: string; // YYYY-MM
  ipHash: string;
  createdAt: string;
}

export interface TemplateIpLockRecord {
  id: string; // `${publicTemplateId}_${ipHash}`
  publicTemplateId: string;
  ipHash: string;
  createdAt: string;
}
