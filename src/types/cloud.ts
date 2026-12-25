export type SubscriptionTier = 'free' | 'pro' | 'institution';
export type BillingCycle = 'none' | 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'expired';

export type TransactionFeeType = 'fixed' | 'percent' | 'combined';

export interface ManualBankAccountConfig {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  feeType: TransactionFeeType;
  feeFixedIdr: number;
  feePercent: number;
  enabled: boolean;
}

export type ManualPaymentChannelSelection =
  | { type: 'bank'; bankId: string }
  | { type: 'qris' };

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
  manualBanks?: ManualBankAccountConfig[];
  manualQrisEnabled?: boolean;
  manualQrisLabel?: string;
  manualQrisImageDataUrl?: string;
  manualQrisFeeType?: TransactionFeeType;
  manualQrisFeeFixedIdr?: number;
  manualQrisFeePercent?: number;
  midtransEnabled: boolean;
  midtransFeeType?: TransactionFeeType;
  midtransFeeFixedIdr?: number;
  midtransFeePercent?: number;
  // Fase 2: Galeri Template Publik & Komisi Kreator
  freeTemplateCommissionIdr: number;
  freeTemplateMonthlyCapIdr: number;
  paidTemplateCreatorSharePct: number;
  paidTemplateMinPriceIdr: number;
  paidTemplateMaxPriceIdr: number;
  // Fase 3: Pencairan Komisi Kreator
  minCreatorPayoutIdr?: number;
  // Fitur Hapus Background Pas Foto (AI Lokal Browser) & Add-On Kuota Permanen
  proDailyBgQuota?: number;
  proMonthlyBgQuota?: number;
  instDailyBgQuota?: number;
  instMonthlyBgQuota?: number;
  bgAddonPricePerQuotaIdr?: number;
  bgAddonBlock10Idr?: number;
  bgAddonBlock50Idr?: number;
  bgAddonBlock100Idr?: number;
  bgAddonMaxPurchaseQuota?: number;
  // Fitur Analisis Dokumen AI Kalkulator Cetak & Add-On Kuota Permanen
  proDailyAiPrintQuota?: number;
  proMonthlyAiPrintQuota?: number;
  instDailyAiPrintQuota?: number;
  instMonthlyAiPrintQuota?: number;
  aiPrintAddonPricePerQuotaIdr?: number;
  aiPrintAddonBlock20Idr?: number;
  aiPrintAddonBlock50Idr?: number;
  aiPrintAddonBlock150Idr?: number;
  aiPrintAddonMaxPurchaseQuota?: number;
  aiPrintAddonProDiscountPct?: number;
  aiPrintAddonInstDiscountPct?: number;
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
  manualBankName: 'Bank BCA',
  manualBankAccount: 'Silakan atur di Panel Admin',
  manualBankHolder: 'Pengelola myCertiCraft',
  manualQrisNote: 'Sertakan kode referensi pesanan pada berita transfer agar verifikasi lebih cepat.',
  manualBanks: [
    {
      id: 'bank_default_1',
      bankName: 'Bank BCA',
      accountNumber: 'Silakan atur di Panel Admin',
      accountHolder: 'Pengelola myCertiCraft',
      feeType: 'fixed',
      feeFixedIdr: 0,
      feePercent: 0,
      enabled: true,
    },
  ],
  manualQrisEnabled: false,
  manualQrisLabel: 'QRIS Resmi myCertiCraft',
  manualQrisImageDataUrl: '',
  manualQrisFeeType: 'percent',
  manualQrisFeeFixedIdr: 0,
  manualQrisFeePercent: 0,
  midtransEnabled: true,
  midtransFeeType: 'fixed',
  midtransFeeFixedIdr: 0,
  midtransFeePercent: 0,
  freeTemplateCommissionIdr: 500,
  freeTemplateMonthlyCapIdr: 100000,
  paidTemplateCreatorSharePct: 80,
  paidTemplateMinPriceIdr: 5000,
  paidTemplateMaxPriceIdr: 100000,
  minCreatorPayoutIdr: 50000,
  proDailyBgQuota: 5,
  proMonthlyBgQuota: 100,
  instDailyBgQuota: 12,
  instMonthlyBgQuota: 250,
  bgAddonPricePerQuotaIdr: 1000,
  bgAddonBlock10Idr: 7500,
  bgAddonBlock50Idr: 40000,
  bgAddonBlock100Idr: 85000,
  bgAddonMaxPurchaseQuota: 150,
  proDailyAiPrintQuota: 10,
  proMonthlyAiPrintQuota: 150,
  instDailyAiPrintQuota: 30,
  instMonthlyAiPrintQuota: 500,
  aiPrintAddonPricePerQuotaIdr: 1045,
  aiPrintAddonBlock20Idr: 16500,
  aiPrintAddonBlock50Idr: 34375,
  aiPrintAddonBlock150Idr: 82500,
  aiPrintAddonMaxPurchaseQuota: 300,
  aiPrintAddonProDiscountPct: 5,
  aiPrintAddonInstDiscountPct: 10,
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
  effectiveDate: '23 Desember 2026',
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
  // Kuota Hapus Background Pas Foto (Pro / Instansi + Add-On Permanen maks 150)
  bgAddonQuotaRemaining?: number;
  bgDailyUsedCount?: number;
  bgDailyUsedDate?: string; // YYYY-MM-DD (WIB UTC+7)
  bgMonthlyUsedCount?: number;
  bgMonthlyUsedPeriod?: string; // YYYY-MM (WIB UTC+7)
  // Kuota Analisis Dokumen AI Kalkulator Cetak (Pro / Instansi + Add-On Permanen maks 300)
  aiPrintAddonQuotaRemaining?: number;
  aiPrintDailyUsedCount?: number;
  aiPrintDailyUsedDate?: string; // YYYY-MM-DD (WIB UTC+7)
  aiPrintMonthlyUsedCount?: number;
  aiPrintMonthlyUsedPeriod?: string; // YYYY-MM (WIB UTC+7)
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
  totalReturnedUniqueCodeIdr?: number;
  lastCommissionTemplateId?: string;
  totalTopupIdr: number;
  totalSpentIdr: number;
  updatedAt: string;
}

export type WalletTxType =
  | 'topup'
  | 'referral_commission'
  | 'creator_commission'
  | 'creator_payout'
  | 'creator_payout_refund'
  | 'unique_code_refund'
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
  | 'bg_quota_addon'
  | 'ai_print_quota_addon'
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
  addonBgQuota?: number;
  addonAiPrintQuota?: number;
  publicTemplateId?: string;
  publicTemplateTitle?: string;
  creatorUid?: string;
  baseAmountIdr: number;
  autoDiscountPct?: number;
  couponCode?: string;
  couponDiscountIdr?: number;
  totalDiscountIdr?: number;
  walletUsedIdr: number;
  transactionFeeIdr?: number;
  uniqueCodeIdr?: number;
  finalPayableIdr: number;
  method: 'midtrans' | 'manual_transfer' | 'wallet';
  manualChannelType?: 'bank' | 'qris';
  manualBankId?: string;
  manualBankLabel?: string;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
  paymentProofUploadedAt?: string;
  status: 'pending' | 'approved' | 'rejected';
  paymentReference?: string;
  adminNote?: string;
  midtransTransactionStatus?: string;
  midtransPaymentType?: string;
  midtransVerifiedAt?: string;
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
  requireAccessCode?: boolean;
  accessCodeHint?: string;
  defaultValidUntil?: string;
  customDomain?: string;
  totalIssued: number;
  revokedCount: number;
  totalScans?: number;
  totalDownloads?: number;
  totalDelivered?: number;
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
  requireAccessCode?: boolean;
  accessCodeHint?: string;
  defaultValidUntil?: string;
  customDomain?: string;
  templateSnapshot?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export type DeliveryStatus = 'unsent' | 'sent' | 'opened' | 'downloaded';
export type DeliveryChannel = 'whatsapp' | 'email' | 'portal';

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
  validUntil?: string;
  status: 'active' | 'revoked';
  revokedReason?: string;
  revokedAt?: string;
  allowPdfDownload: boolean;
  scanCount?: number;
  downloadCount?: number;
  lastScannedAt?: string;
  lastDownloadedAt?: string;
  deliveryStatus?: DeliveryStatus;
  deliveryChannel?: DeliveryChannel;
  recipientPhone?: string;
  recipientEmail?: string;
  lastDeliveredAt?: string;
  publicValues?: Record<string, string>;
  revisionCount?: number;
  lastRevisedAt?: string;
  revisionHistory?: CertificateRevisionEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CertificateRevisionEntry {
  at: string;
  byName: string;
  note: string;
  changes: string[];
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
  viewCount?: number;
  totalEarnedIdr: number;
  monthlyEarnedMap?: Record<string, number>;
  monthlyViewsMap?: Record<string, number>;
  monthlyUsageMap?: Record<string, number>;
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

// ============================================================================
// FASE 3: BRAND KIT, TIM INSTANSI, APPROVAL, CUSTOM DOMAIN, VERSI & PAYOUT
// ============================================================================

export type BrandKitAssetKind = 'logo' | 'stamp' | 'signature';

export interface BrandKitAsset {
  id: string;
  kind: BrandKitAssetKind;
  label: string;
  dataUrl: string;
  createdAt: string;
}

export interface BrandKitRecord {
  id: string;
  ownerUid: string;
  workspaceId?: string;
  orgName: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  headingFont: string;
  bodyFont: string;
  assets: BrandKitAsset[];
  updatedAt: string;
}

export type WorkspaceRole = 'owner' | 'admin' | 'designer' | 'operator' | 'approver';

export interface WorkspaceRecord {
  id: string;
  ownerUid: string;
  name: string;
  description?: string;
  memberEmails: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  ownerUid: string;
  uid?: string;
  email: string;
  displayName?: string;
  role: WorkspaceRole;
  status: 'invited' | 'active';
  invitedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type BatchApprovalStatus = 'pending_approval' | 'approved' | 'revision_requested';

export interface BatchApprovalRequestRecord {
  id: string;
  workspaceId: string;
  ownerUid: string;
  requesterUid: string;
  requesterName: string;
  templateId: string;
  templateName: string;
  eventTitle: string;
  issuerName: string;
  recipientCount: number;
  validUntil?: string;
  requireAccessCode?: boolean;
  status: BatchApprovalStatus;
  reviewerUid?: string;
  reviewerName?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomDomainRecord {
  id: string;
  ownerUid: string;
  workspaceId?: string;
  hostname: string;
  txtToken: string;
  dnsStatus: 'pending' | 'verified' | 'failed';
  lastCheckMessage?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateVersionRecord {
  id: string;
  templateId: string;
  ownerUid: string;
  label: string;
  note?: string;
  pageCount: number;
  elementCount: number;
  templateData: Record<string, unknown>;
  createdAt: string;
}

export type CreatorPayoutStatus = 'pending' | 'processing' | 'completed' | 'rejected';

export interface CreatorPayoutRecord {
  id: string;
  creatorUid: string;
  creatorName: string;
  creatorEmail: string;
  amountIdr: number;
  channel: 'bank' | 'ewallet';
  providerName: string;
  accountNumber: string;
  accountHolder: string;
  status: CreatorPayoutStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// BYOK WHATSAPP GATEWAY INTEGRATIONS (AES-256-GCM SERVER-ENCRYPTED)
// ============================================================================

export type WhatsappIntegrationScope = 'user' | 'workspace';

export type WhatsappGatewayProvider = 'fonnte' | 'wablas' | 'meta_cloud';

export interface EncryptedWhatsappProviderConfig {
  ciphertext: string;
  maskedHint: string;
  domain?: string;
  phoneNumberIdMasked?: string;
  configuredAt: string;
  lastTestedAt?: string;
  lastTestStatus?: 'ok' | 'failed';
  lastTestMessage?: string;
}

export interface WhatsappIntegrationRecord {
  id: string; // user_${uid} | ws_${workspaceId}
  scope: WhatsappIntegrationScope;
  ownerUid: string;
  workspaceId?: string;
  defaultProvider?: WhatsappGatewayProvider;
  providers: Partial<Record<WhatsappGatewayProvider, EncryptedWhatsappProviderConfig>>;
  updatedAt: string;
}

// ============================================================================
// BYOK EMAIL GATEWAY INTEGRATIONS (AES-256-GCM SERVER-ENCRYPTED)
// ============================================================================

export type EmailGatewayProvider = 'smtp' | 'resend' | 'brevo';

export interface EncryptedEmailProviderConfig {
  ciphertext: string;
  maskedHint: string;
  fromName: string;
  fromEmail: string;
  smtpHost?: string;
  smtpPort?: number;
  configuredAt: string;
  lastTestedAt?: string;
  lastTestStatus?: 'ok' | 'failed';
  lastTestMessage?: string;
}

export interface EmailIntegrationRecord {
  id: string; // user_${uid} | ws_${workspaceId}
  scope: WhatsappIntegrationScope;
  ownerUid: string;
  workspaceId?: string;
  defaultProvider?: EmailGatewayProvider;
  providers: Partial<Record<EmailGatewayProvider, EncryptedEmailProviderConfig>>;
  updatedAt: string;
}

// ============================================================================
// WORKSPACE AUDIT LOGS (APPEND-ONLY)
// ============================================================================

export type WorkspaceAuditAction =
  | 'gateway_updated'
  | 'gateway_deleted'
  | 'batch_approved'
  | 'batch_revision'
  | 'cert_revoked'
  | 'cert_restored'
  | 'cert_revised'
  | 'bulk_email_sent'
  | 'bulk_whatsapp_sent'
  | 'domain_verified';

export interface WorkspaceAuditLogRecord {
  id: string;
  workspaceId: string;
  ownerUid: string;
  actorUid: string;
  actorName: string;
  action: WorkspaceAuditAction;
  targetLabel: string;
  detail?: string;
  createdAt: string;
}

// ============================================================================
// CUSTOM CLOUD BACKGROUNDS (USER-SCOPED, QUOTA-TRACKED IN assetsBytes)
// ============================================================================

export type CustomBackgroundMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface CustomBackgroundRecord {
  id: string;
  ownerId: string;
  name: string;
  mimeType: CustomBackgroundMimeType;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  createdAt: string;
  updatedAt: string;
}
