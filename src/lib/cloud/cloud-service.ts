import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/firebase';
import type {
  AccountDeletionRequestRecord,
  CloudTemplateRecord,
  CloudUsageRecord,
  CouponRecord,
  CustomBackgroundRecord,
  IssuanceBatchRecord,
  IssuedCertificateRecord,
  LegalConfig,
  ManualBankAccountConfig,
  ManualPaymentChannelSelection,
  PaymentRequestRecord,
  PortalLookupRecord,
  PricingConfig,
  PublicPortalRecord,
  ReferralRecord,
  SubscriptionRecord,
  UserProfileRecord,
  VoucherRecord,
  WalletRecord,
} from '@/src/types/cloud';
import { DEFAULT_PRICING_CONFIG } from '@/src/types/cloud';
import type { AssetRecord, TemplateRecord } from '@/src/types/template';
import {
  AI_PRINT_ADDON_ABSOLUTE_MAX_QUOTA,
  BG_ADDON_ABSOLUTE_MAX_QUOTA,
  calculateAddonCheckout,
  calculateAiPrintAddonCheckout,
  calculateBgAddonCheckout,
  calculateDirectExternalCheckout,
  calculateSubscriptionCheckout,
  getAiPrintAddonMaxCap,
  getBgAddonMaxCap,
  getCurrentPeriodKey,
  getEffectiveCloudQuotaMb,
  getEffectiveTier,
  getMonthlyCertQuotaLimit,
  isPaidSubscriptionActive,
  MAX_MANUAL_BANKS,
  resolveCheckoutTransactionFee,
  sanitizeFeeType,
  sanitizeUniquePaymentCode,
} from '@/src/lib/cloud/pricing-engine';
import {
  buildVerifyUrl,
  computePortalLookupHash,
  generateVerificationCode,
  slugifyPortalName,
} from '@/src/lib/cloud/crypto-hash';
import { storageRepo } from '@/src/lib/storage';
import { createId } from '@/src/lib/utils/id';

function stripUndefined<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

function safeId(prefix: string): string {
  return `${prefix}_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 60);
}

function estimateJsonBytes(data: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(data)).length;
  } catch {
    return 0;
  }
}

function computeExtendedExpiry(
  currentExpiresAt: string | undefined,
  durationDays: number
): string {
  const nowMs = Date.now();
  const currentMs = currentExpiresAt ? Date.parse(currentExpiresAt) : 0;
  const baseMs = Number.isFinite(currentMs) && currentMs > nowMs ? currentMs : nowMs;
  return new Date(baseMs + durationDays * 86400 * 1000).toISOString();
}

async function blobToCompressedDataUrl(
  blob: Blob,
  maxEdge = 1200,
  quality = 0.72,
  preserveAlpha = false
): Promise<string> {
  if (typeof window === 'undefined') return '';
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const isPng = preserveAlpha || (blob.type === 'image/png' && blob.size < 120000);
        const dataUrl = isPng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      } catch {
        resolve('');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    img.src = url;
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return await res.blob();
}

async function compressDataUrlIfRaster(
  dataUrl: string,
  maxEdge: number,
  quality: number,
  preserveAlpha = false
): Promise<string> {
  if (!dataUrl || dataUrl.startsWith('data:image/svg+xml')) return dataUrl;
  try {
    const blob = await dataUrlToBlob(dataUrl);
    const compressed = await blobToCompressedDataUrl(blob, maxEdge, quality, preserveAlpha);
    return compressed || dataUrl;
  } catch {
    return dataUrl;
  }
}

/**
 * Membangun payload ringan template + inlineAssets terkompresi (<= 800 KB) agar cocok disimpan di Firestore.
 * Mendukung template Sertifikat, Kalender, dan Tata Letak Foto.
 */
export async function buildCloudTemplatePayload(template: TemplateRecord): Promise<{
  payload: Record<string, unknown>;
  sizeBytes: number;
}> {
  if (template.kind === 'calendar') {
    const baseCloned = JSON.parse(JSON.stringify(template)) as TemplateRecord;
    let bestPayload: Record<string, unknown> = {
      template: baseCloned,
      inlineAssets: {},
    };
    let bestSize = estimateJsonBytes(bestPayload);

    const origMedia = template.calendarProject?.config?.media;
    const hasPageSets = Boolean(
      origMedia?.pageImageSets &&
        Object.values(origMedia.pageImageSets).some(
          (list) => Array.isArray(list) && list.some((img) => Boolean(img?.srcDataUrl))
        )
    );
    const hasMediaImages = Boolean(
      origMedia &&
        ((origMedia.sharedImages && origMedia.sharedImages.some((i) => Boolean(i?.srcDataUrl))) ||
          origMedia.sharedImage?.srcDataUrl ||
          origMedia.logo?.srcDataUrl ||
          origMedia.secondaryLogo?.srcDataUrl ||
          hasPageSets ||
          (origMedia.pageImages && Object.keys(origMedia.pageImages).length > 0))
    );

    if (bestSize > 820000 && hasMediaImages) {
      const compressionPasses = [
        { maxEdge: 1100, quality: 0.72 },
        { maxEdge: 820, quality: 0.62 },
        { maxEdge: 600, quality: 0.52 },
        { maxEdge: 440, quality: 0.44 },
        { maxEdge: 320, quality: 0.38 },
        { maxEdge: 240, quality: 0.32 },
      ];

      for (const pass of compressionPasses) {
        const nextTemplate = JSON.parse(JSON.stringify(template)) as TemplateRecord;
        const nextMedia = nextTemplate.calendarProject?.config?.media;
        if (nextMedia) {
          if (Array.isArray(nextMedia.sharedImages) && Array.isArray(origMedia?.sharedImages)) {
            for (let i = 0; i < nextMedia.sharedImages.length; i++) {
              const origImg = origMedia.sharedImages[i];
              if (origImg?.srcDataUrl && nextMedia.sharedImages[i]) {
                nextMedia.sharedImages[i].srcDataUrl = await compressDataUrlIfRaster(
                  origImg.srcDataUrl,
                  pass.maxEdge,
                  pass.quality,
                  false
                );
              }
            }
            nextMedia.sharedImage = null;
          } else if (nextMedia.sharedImage?.srcDataUrl && origMedia?.sharedImage?.srcDataUrl) {
            nextMedia.sharedImage.srcDataUrl = await compressDataUrlIfRaster(
              origMedia.sharedImage.srcDataUrl,
              pass.maxEdge,
              pass.quality,
              false
            );
          }

          if (nextMedia.pageImageSets && origMedia?.pageImageSets) {
            for (const key of Object.keys(nextMedia.pageImageSets)) {
              const idx = Number(key);
              const nextList = nextMedia.pageImageSets[idx];
              const origList = origMedia.pageImageSets[idx];
              if (Array.isArray(nextList) && Array.isArray(origList)) {
                for (let i = 0; i < nextList.length; i++) {
                  const origImg = origList[i];
                  if (origImg?.srcDataUrl && nextList[i]) {
                    nextList[i].srcDataUrl = await compressDataUrlIfRaster(
                      origImg.srcDataUrl,
                      pass.maxEdge,
                      pass.quality,
                      false
                    );
                  }
                }
              }
            }
            nextMedia.pageImages = {};
          } else if (nextMedia.pageImages && origMedia?.pageImages) {
            for (const key of Object.keys(nextMedia.pageImages)) {
              const idx = Number(key);
              const origImg = origMedia.pageImages[idx];
              if (origImg?.srcDataUrl && nextMedia.pageImages[idx]) {
                nextMedia.pageImages[idx].srcDataUrl = await compressDataUrlIfRaster(
                  origImg.srcDataUrl,
                  pass.maxEdge,
                  pass.quality,
                  false
                );
              }
            }
          }

          if (nextMedia.logo?.srcDataUrl && origMedia?.logo?.srcDataUrl) {
            nextMedia.logo.srcDataUrl = await compressDataUrlIfRaster(
              origMedia.logo.srcDataUrl,
              Math.min(pass.maxEdge, 512),
              pass.quality,
              true
            );
          }
          if (nextMedia.secondaryLogo?.srcDataUrl && origMedia?.secondaryLogo?.srcDataUrl) {
            nextMedia.secondaryLogo.srcDataUrl = await compressDataUrlIfRaster(
              origMedia.secondaryLogo.srcDataUrl,
              Math.min(pass.maxEdge, 512),
              pass.quality,
              true
            );
          }
        }
        const candidatePayload: Record<string, unknown> = {
          template: nextTemplate,
          inlineAssets: {},
        };
        const candidateSize = estimateJsonBytes(candidatePayload);
        bestPayload = candidatePayload;
        bestSize = candidateSize;
        if (candidateSize <= 840000) break;
      }
    }

    return { payload: bestPayload, sizeBytes: bestSize };
  }

  if (template.kind === 'photo_layout' && template.photoLayoutProject) {
    const baseCloned = JSON.parse(JSON.stringify(template)) as TemplateRecord;
    const items = baseCloned.photoLayoutProject?.items ?? [];

    // Coba beberapa tingkat kompresi agar seluruh proyek muat dalam 1 dokumen Firestore (< 900 KB)
    const compressionPasses = [
      { maxEdge: 960, quality: 0.72 },
      { maxEdge: 720, quality: 0.6 },
      { maxEdge: 520, quality: 0.5 },
      { maxEdge: 380, quality: 0.42 },
    ];

    let bestPayload: Record<string, unknown> = { template: baseCloned, inlineAssets: {} };
    let bestSize = estimateJsonBytes(bestPayload);

    if (bestSize > 820000 && items.length > 0) {
      for (const pass of compressionPasses) {
        const nextTemplate = JSON.parse(JSON.stringify(template)) as TemplateRecord;
        const nextItems = nextTemplate.photoLayoutProject?.items ?? [];
        for (let i = 0; i < nextItems.length; i++) {
          const origItem = items[i];
          const orig = origItem?.srcDataUrl || '';
          const keepAlpha = Boolean(origItem?.bgRemoved);
          nextItems[i].srcDataUrl = await compressDataUrlIfRaster(
            orig,
            keepAlpha ? Math.min(pass.maxEdge, 640) : pass.maxEdge,
            pass.quality,
            keepAlpha
          );
          if (nextItems[i].originalSrcDataUrl) {
            if (pass.maxEdge <= 520) {
              delete nextItems[i].originalSrcDataUrl;
            } else {
              nextItems[i].originalSrcDataUrl = await compressDataUrlIfRaster(
                origItem?.originalSrcDataUrl || '',
                Math.min(pass.maxEdge, 640),
                0.55,
                false
              );
            }
          }
          const origVariants = origItem?.variants ?? [];
          const nextVariants = nextItems[i].variants ?? [];
          for (let v = 0; v < nextVariants.length; v++) {
            const vOrig = origVariants[v]?.srcDataUrl || '';
            const vKeepAlpha = Boolean(origVariants[v]?.bgRemoved);
            if (vOrig) {
              nextVariants[v].srcDataUrl = await compressDataUrlIfRaster(
                vOrig,
                vKeepAlpha ? Math.min(pass.maxEdge, 640) : pass.maxEdge,
                pass.quality,
                vKeepAlpha
              );
            }
            if (nextVariants[v].originalSrcDataUrl) {
              if (pass.maxEdge <= 520) {
                delete nextVariants[v].originalSrcDataUrl;
              } else {
                nextVariants[v].originalSrcDataUrl = await compressDataUrlIfRaster(
                  origVariants[v]?.originalSrcDataUrl || '',
                  Math.min(pass.maxEdge, 640),
                  0.55,
                  false
                );
              }
            }
          }
        }
        const candidatePayload: Record<string, unknown> = {
          template: nextTemplate,
          inlineAssets: {},
        };
        const candidateSize = estimateJsonBytes(candidatePayload);
        bestPayload = candidatePayload;
        bestSize = candidateSize;
        if (candidateSize <= 840000) break;
      }
    }

    return { payload: bestPayload, sizeBytes: bestSize };
  }

  const assets = await storageRepo.getAssetsByTemplate(template.id);
  const usedAssetIds = new Set<string>();
  for (const page of template.pages) {
    if (page.background.type === 'asset' && page.background.assetId) {
      usedAssetIds.add(page.background.assetId);
    }
    for (const el of page.elements) {
      if (el.type === 'image' && el.mode === 'static' && el.assetId) {
        usedAssetIds.add(el.assetId);
      }
    }
  }

  const inlineAssets: Record<string, { dataUrl: string; mimeType: string; width: number; height: number; kind: AssetRecord['kind'] }> = {};
  let runningBytes = estimateJsonBytes(template);

  for (const asset of assets) {
    if (!usedAssetIds.has(asset.id)) continue;
    const dataUrl = await blobToCompressedDataUrl(asset.blob, 1100, 0.72);
    if (!dataUrl) continue;
    if (runningBytes + dataUrl.length > 780000) {
      // Coba kompresi lebih ringan jika mendekati batas 1 MB dokumen Firestore
      const smaller = await blobToCompressedDataUrl(asset.blob, 800, 0.58);
      if (smaller && runningBytes + smaller.length <= 820000) {
        inlineAssets[asset.id] = {
          dataUrl: smaller,
          mimeType: smaller.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          width: asset.width,
          height: asset.height,
          kind: asset.kind,
        };
        runningBytes += smaller.length;
      }
    } else {
      inlineAssets[asset.id] = {
        dataUrl,
        mimeType: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
        width: asset.width,
        height: asset.height,
        kind: asset.kind,
      };
      runningBytes += dataUrl.length;
    }
  }

  const payload: Record<string, unknown> = {
    template: JSON.parse(JSON.stringify(template)),
    inlineAssets,
  };
  const sizeBytes = estimateJsonBytes(payload);
  return { payload, sizeBytes };
}

// ============================================================================
// 1. APP CONFIG (Pricing & Legal)
// ============================================================================

export async function savePricingConfig(config: PricingConfig): Promise<void> {
  const sanitizedBanks: ManualBankAccountConfig[] = Array.isArray(config.manualBanks)
    ? config.manualBanks.slice(0, MAX_MANUAL_BANKS).map((b, idx) => ({
        id:
          (typeof b.id === 'string' && b.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)) ||
          `bank_${idx + 1}`,
        bankName: String(b.bankName ?? '').trim().slice(0, 80) || `Bank ${idx + 1}`,
        accountNumber: String(b.accountNumber ?? '').trim().slice(0, 60),
        accountHolder: String(b.accountHolder ?? '').trim().slice(0, 120),
        feeType: sanitizeFeeType(b.feeType),
        feeFixedIdr: Math.max(0, Math.min(1000000, Math.round(Number(b.feeFixedIdr) || 0))),
        feePercent: Math.max(0, Math.min(50, Math.round((Number(b.feePercent) || 0) * 100) / 100)),
        enabled: b.enabled !== false,
      }))
    : [];

  const primaryBank = sanitizedBanks.find((b) => b.enabled) ?? sanitizedBanks[0];
  const rawQrisUrl = typeof config.manualQrisImageDataUrl === 'string'
    ? config.manualQrisImageDataUrl.trim()
    : '';
  const cleanQrisUrl =
    rawQrisUrl.startsWith('data:image/') && rawQrisUrl.length <= 450000 ? rawQrisUrl : '';

  const clean: PricingConfig = stripUndefined({
    proMonthlyIdr: Math.max(0, Math.round(config.proMonthlyIdr)),
    proYearlyIdr: Math.max(0, Math.round(config.proYearlyIdr)),
    instMonthlyIdr: Math.max(0, Math.round(config.instMonthlyIdr)),
    instYearlyIdr: Math.max(0, Math.round(config.instYearlyIdr)),
    proMonthlyOriginalIdr: Math.max(0, Math.round(config.proMonthlyOriginalIdr ?? 0)),
    proYearlyOriginalIdr: Math.max(0, Math.round(config.proYearlyOriginalIdr ?? 0)),
    instMonthlyOriginalIdr: Math.max(0, Math.round(config.instMonthlyOriginalIdr ?? 0)),
    instYearlyOriginalIdr: Math.max(0, Math.round(config.instYearlyOriginalIdr ?? 0)),
    freeCloudStorageMb: Math.max(0, Number(config.freeCloudStorageMb)),
    proCloudStorageMb: Math.max(0, Number(config.proCloudStorageMb)),
    instCloudStorageMb: Math.max(0, Number(config.instCloudStorageMb)),
    proMaxCloudTemplates: Math.max(1, Math.round(config.proMaxCloudTemplates)),
    proMonthlyCertQuota: Math.max(0, Math.round(config.proMonthlyCertQuota)),
    instMonthlyCertQuota: Math.max(0, Math.round(config.instMonthlyCertQuota)),
    addonPricePerMbIdr: Math.max(100, Math.round(config.addonPricePerMbIdr)),
    addonBlock100MbIdr: Math.max(10000, Math.round(config.addonBlock100MbIdr)),
    addonBlock500MbIdr: Math.max(50000, Math.round(config.addonBlock500MbIdr)),
    addonBlock1024MbIdr: Math.max(102400, Math.round(config.addonBlock1024MbIdr)),
    proRenewalMonthlyPct: Math.max(0, Math.min(80, Number(config.proRenewalMonthlyPct))),
    proRenewalYearlyPct: Math.max(0, Math.min(80, Number(config.proRenewalYearlyPct))),
    instRenewalMonthlyPct: Math.max(0, Math.min(80, Number(config.instRenewalMonthlyPct))),
    instRenewalYearlyPct: Math.max(0, Math.min(80, Number(config.instRenewalYearlyPct))),
    maxCombinedDiscountPct: Math.max(0, Math.min(90, Number(config.maxCombinedDiscountPct))),
    referralNewUserDiscountPct: Math.max(0, Math.min(50, Number(config.referralNewUserDiscountPct))),
    referralCommissionPct: Math.max(0, Math.min(50, Number(config.referralCommissionPct))),
    manualBankName: (primaryBank?.bankName ?? config.manualBankName ?? '').trim().slice(0, 120),
    manualBankAccount: (primaryBank?.accountNumber ?? config.manualBankAccount ?? '').trim().slice(0, 80),
    manualBankHolder: (primaryBank?.accountHolder ?? config.manualBankHolder ?? '').trim().slice(0, 120),
    manualQrisNote: (config.manualQrisNote ?? '').trim().slice(0, 300),
    manualBanks: sanitizedBanks,
    manualQrisEnabled: Boolean(config.manualQrisEnabled),
    manualQrisLabel: (config.manualQrisLabel ?? 'QRIS Resmi myCertiCraft').trim().slice(0, 120),
    manualQrisImageDataUrl: cleanQrisUrl,
    manualQrisFeeType: sanitizeFeeType(config.manualQrisFeeType),
    manualQrisFeeFixedIdr: Math.max(
      0,
      Math.min(1000000, Math.round(Number(config.manualQrisFeeFixedIdr) || 0))
    ),
    manualQrisFeePercent: Math.max(
      0,
      Math.min(50, Math.round((Number(config.manualQrisFeePercent) || 0) * 100) / 100)
    ),
    midtransEnabled: Boolean(config.midtransEnabled),
    midtransFeeType: sanitizeFeeType(config.midtransFeeType),
    midtransFeeFixedIdr: Math.max(
      0,
      Math.min(1000000, Math.round(Number(config.midtransFeeFixedIdr) || 0))
    ),
    midtransFeePercent: Math.max(
      0,
      Math.min(50, Math.round((Number(config.midtransFeePercent) || 0) * 100) / 100)
    ),
    freeTemplateCommissionIdr: Math.max(0, Math.min(50000, Math.round(config.freeTemplateCommissionIdr ?? 500))),
    freeTemplateMonthlyCapIdr: Math.max(0, Math.min(50000000, Math.round(config.freeTemplateMonthlyCapIdr ?? 100000))),
    paidTemplateCreatorSharePct: Math.max(10, Math.min(95, Math.round(config.paidTemplateCreatorSharePct ?? 80))),
    paidTemplateMinPriceIdr: Math.max(1000, Math.round(config.paidTemplateMinPriceIdr ?? 5000)),
    paidTemplateMaxPriceIdr: Math.max(
      Math.max(1000, Math.round(config.paidTemplateMinPriceIdr ?? 5000)),
      Math.round(config.paidTemplateMaxPriceIdr ?? 100000)
    ),
    minCreatorPayoutIdr: Math.max(10000, Math.round(config.minCreatorPayoutIdr ?? 50000)),
    proDailyBgQuota: Math.max(0, Math.min(1000, Math.round(config.proDailyBgQuota ?? 5))),
    proMonthlyBgQuota: Math.max(0, Math.min(10000, Math.round(config.proMonthlyBgQuota ?? 100))),
    instDailyBgQuota: Math.max(0, Math.min(1000, Math.round(config.instDailyBgQuota ?? 12))),
    instMonthlyBgQuota: Math.max(0, Math.min(20000, Math.round(config.instMonthlyBgQuota ?? 250))),
    bgAddonPricePerQuotaIdr: Math.max(
      100,
      Math.min(100000, Math.round(config.bgAddonPricePerQuotaIdr ?? 1000))
    ),
    bgAddonBlock10Idr: Math.max(
      1000,
      Math.min(1000000, Math.round(config.bgAddonBlock10Idr ?? 7500))
    ),
    bgAddonBlock50Idr: Math.max(
      5000,
      Math.min(5000000, Math.round(config.bgAddonBlock50Idr ?? 40000))
    ),
    bgAddonBlock100Idr: Math.max(
      10000,
      Math.min(10000000, Math.round(config.bgAddonBlock100Idr ?? 85000))
    ),
    bgAddonMaxPurchaseQuota: Math.max(
      1,
      Math.min(
        BG_ADDON_ABSOLUTE_MAX_QUOTA,
        Math.round(config.bgAddonMaxPurchaseQuota ?? BG_ADDON_ABSOLUTE_MAX_QUOTA)
      )
    ),
    proDailyAiPrintQuota: Math.max(0, Math.min(1000, Math.round(config.proDailyAiPrintQuota ?? 10))),
    proMonthlyAiPrintQuota: Math.max(
      0,
      Math.min(10000, Math.round(config.proMonthlyAiPrintQuota ?? 150))
    ),
    instDailyAiPrintQuota: Math.max(
      0,
      Math.min(1000, Math.round(config.instDailyAiPrintQuota ?? 30))
    ),
    instMonthlyAiPrintQuota: Math.max(
      0,
      Math.min(20000, Math.round(config.instMonthlyAiPrintQuota ?? 500))
    ),
    aiPrintAddonPricePerQuotaIdr: Math.max(
      100,
      Math.min(100000, Math.round(config.aiPrintAddonPricePerQuotaIdr ?? 1045))
    ),
    aiPrintAddonBlock20Idr: Math.max(
      1000,
      Math.min(2000000, Math.round(config.aiPrintAddonBlock20Idr ?? 16500))
    ),
    aiPrintAddonBlock50Idr: Math.max(
      2000,
      Math.min(5000000, Math.round(config.aiPrintAddonBlock50Idr ?? 34375))
    ),
    aiPrintAddonBlock150Idr: Math.max(
      5000,
      Math.min(10000000, Math.round(config.aiPrintAddonBlock150Idr ?? 82500))
    ),
    aiPrintAddonMaxPurchaseQuota: Math.max(
      1,
      Math.min(
        AI_PRINT_ADDON_ABSOLUTE_MAX_QUOTA,
        Math.round(config.aiPrintAddonMaxPurchaseQuota ?? AI_PRINT_ADDON_ABSOLUTE_MAX_QUOTA)
      )
    ),
    aiPrintAddonProDiscountPct: Math.max(
      0,
      Math.min(80, Math.round((Number(config.aiPrintAddonProDiscountPct ?? 5)) * 100) / 100)
    ),
    aiPrintAddonInstDiscountPct: Math.max(
      0,
      Math.min(80, Math.round((Number(config.aiPrintAddonInstDiscountPct ?? 10)) * 100) / 100)
    ),
    updatedAt: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'appConfig', 'pricing'), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appConfig/pricing');
  }
}

export async function saveLegalConfig(config: LegalConfig): Promise<void> {
  const clean: LegalConfig = {
    brandName: (config.brandName.trim() || 'myCertiCraft').slice(0, 100),
    operatorName: (config.operatorName.trim() || 'Pengelola myCertiCraft').slice(0, 150),
    supportEmail: (config.supportEmail.trim() || 'support@mycerticraft.id').slice(0, 150),
    privacyEmail: (config.privacyEmail.trim() || 'privacy@mycerticraft.id').slice(0, 150),
    whatsappSupport: config.whatsappSupport.trim().slice(0, 40),
    businessAddress: config.businessAddress.trim().slice(0, 300),
    effectiveDate: (config.effectiveDate.trim() || '19 Desember 2026').slice(0, 40),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'appConfig', 'legal'), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appConfig/legal');
  }
}

// ============================================================================
// 2. MIDTRANS PROXY & SNAP HELPER
// ============================================================================

export async function fetchMidtransGatewayStatus(): Promise<{
  configured: boolean;
  isProduction: boolean;
  clientKey: string;
  apiReachable: boolean;
  diagnostic?: string;
}> {
  try {
    const res = await fetch('/api/midtrans/status', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        configured: false,
        isProduction: false,
        clientKey: '',
        apiReachable: false,
        diagnostic: `HTTP ${res.status}${contentType ? ` (${contentType.split(';')[0]})` : ''}`,
      };
    }
    const payload = (await res.json()) as {
      configured?: boolean;
      isProduction?: boolean;
      clientKey?: string | null;
    };
    return {
      configured: Boolean(payload.configured && payload.clientKey),
      isProduction: Boolean(payload.isProduction),
      clientKey: payload.clientKey || '',
      apiReachable: true,
    };
  } catch (err) {
    return {
      configured: false,
      isProduction: false,
      clientKey: '',
      apiReachable: false,
      diagnostic: err instanceof Error ? err.message : 'network error',
    };
  }
}

async function loadMidtransSnapScript(isProduction: boolean, clientKey: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const win = window as unknown as {
    snap?: { pay: (token: string, opts: Record<string, unknown>) => void };
  };
  const desiredSrc = isProduction
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js';

  const existing = document.getElementById('midtrans-snap-script') as HTMLScriptElement | null;
  if (existing) {
    if (
      win.snap &&
      existing.src === desiredSrc &&
      existing.getAttribute('data-client-key') === clientKey
    ) {
      return;
    }
    existing.remove();
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.id = 'midtrans-snap-script';
    script.src = desiredSrc;
    script.setAttribute('data-client-key', clientKey);
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('Gagal memuat skrip pembayaran Midtrans Snap.'));
    };
    document.body.appendChild(script);
  });
}

export async function startMidtransSnapPayment(params: {
  orderId: string;
  grossAmount: number;
  customerName: string;
  customerEmail: string;
  itemName: string;
}): Promise<{ opened: boolean; fallbackReason?: string }> {
  const status = await fetchMidtransGatewayStatus();
  if (!status.apiReachable) {
    const detail = status.diagnostic ? ` [${status.diagnostic}]` : '';
    return {
      opened: false,
      fallbackReason: `Endpoint API Midtrans (/api/midtrans/status) tidak merespons${detail}. Pastikan perubahan terbaru sudah di-deploy ulang ke Vercel dan Vercel Functions aktif. Pesanan tetap tercatat di antrean konfirmasi Admin.`,
    };
  }
  if (!status.configured || !status.clientKey) {
    return {
      opened: false,
      fallbackReason:
        'MIDTRANS_SERVER_KEY dan MIDTRANS_CLIENT_KEY belum diatur pada Environment Variables server hosting. Pesanan tetap tercatat di antrean konfirmasi Admin.',
    };
  }

  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    return {
      opened: false,
      fallbackReason:
        'Sesi login Anda tidak ditemukan. Silakan masuk ulang untuk membayar via Midtrans.',
    };
  }

  const res = await fetch('/api/midtrans/create-snap', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  let data: { token?: string; error?: string } = {};
  try {
    data = (await res.json()) as { token?: string; error?: string };
  } catch {
    data = {};
  }
  if (!res.ok || !data?.token) {
    return {
      opened: false,
      fallbackReason: data?.error || 'Midtrans tidak mengembalikan token Snap.',
    };
  }

  const snapToken = data.token;

  await loadMidtransSnapScript(status.isProduction, status.clientKey);
  const win = window as unknown as {
    snap?: {
      pay: (
        token: string,
        opts: {
          onSuccess?: () => void;
          onPending?: () => void;
          onError?: () => void;
          onClose?: () => void;
        }
      ) => void;
    };
  };

  if (!win.snap) {
    return { opened: false, fallbackReason: 'Midtrans Snap belum tersedia di browser.' };
  }

  const navigatePaymentResult = (path: string) => {
    if (typeof window === 'undefined') return;
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return await new Promise((resolve) => {
    win.snap!.pay(snapToken, {
      onSuccess: () => {
        navigatePaymentResult(
          `/payment/success?order_id=${encodeURIComponent(params.orderId)}&status_code=200&transaction_status=settlement`
        );
        resolve({ opened: true });
      },
      onPending: () => {
        navigatePaymentResult(
          `/payment/success?order_id=${encodeURIComponent(params.orderId)}&status_code=201&transaction_status=pending`
        );
        resolve({ opened: true });
      },
      onError: () => {
        navigatePaymentResult(
          `/payment/failed?order_id=${encodeURIComponent(params.orderId)}&status_code=400&transaction_status=failure`
        );
        resolve({ opened: true });
      },
      onClose: () => resolve({ opened: true }),
    });
  });
}

// ============================================================================
// 3. VOUCHER, COUPON, SUBSCRIPTION, ADD-ON & TOP-UP CHECKOUT
// ============================================================================

export async function lookupCoupon(rawCode: string): Promise<CouponRecord | null> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) return null;
  try {
    const snap = await getDoc(doc(db, 'coupons', code));
    if (!snap.exists()) return null;
    return snap.data() as CouponRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `coupons/${code}`);
  }
}

export async function redeemActivationVoucher(
  uid: string,
  rawCode: string,
  currentSub: SubscriptionRecord
): Promise<VoucherRecord> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) {
    throw new Error('Masukkan kode voucher aktivasi terlebih dahulu.');
  }

  const voucherRef = doc(db, 'vouchers', code);
  let voucher: VoucherRecord;
  try {
    const snap = await getDoc(voucherRef);
    if (!snap.exists()) {
      throw new Error('Kode voucher tidak ditemukan.');
    }
    voucher = snap.data() as VoucherRecord;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Kode voucher')) throw err;
    handleFirestoreError(err, OperationType.GET, `vouchers/${code}`);
  }

  if (voucher.status !== 'active') {
    throw new Error(
      voucher.status === 'redeemed'
        ? 'Kode voucher ini sudah pernah digunakan.'
        : 'Kode voucher ini sudah dinonaktifkan.'
    );
  }

  const now = new Date().toISOString();
  const nextExpiry = computeExtendedExpiry(
    currentSub.tier === voucher.tier ? currentSub.expiresAt : undefined,
    voucher.durationDays
  );

  const batch = writeBatch(db);
  batch.update(voucherRef, {
    status: 'redeemed',
    redeemedBy: uid,
    redeemedAt: now,
  });
  batch.update(doc(db, 'subscriptions', uid), {
    tier: voucher.tier,
    billingCycle: voucher.billingCycle,
    status: 'active',
    expiresAt: nextExpiry,
    hasSubscribedBefore: true,
    activatedVia: 'voucher',
    lastVoucherCode: voucher.code,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `vouchers/${code}`);
  }

  return voucher;
}

export async function submitSubscriptionOrder(params: {
  uid: string;
  userEmail: string;
  userName: string;
  tier: 'pro' | 'institution';
  cycle: 'monthly' | 'yearly';
  pricing: PricingConfig;
  currentSub: SubscriptionRecord;
  profile: UserProfileRecord;
  wallet: WalletRecord;
  coupon: CouponRecord | null;
  useWallet: boolean;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; instantActivated: boolean; midtransNotice?: string }> {
  const {
    uid,
    userEmail,
    userName,
    tier,
    cycle,
    pricing,
    currentSub,
    profile,
    wallet,
    coupon,
    useWallet,
    preferredGateway,
    manualChannel,
    manualReference,
    uniqueCodeIdr: requestedUniqueCode,
    paymentProofDataUrl,
    paymentProofFileName,
  } = params;

  // Baca ulang profil & catatan referral langsung dari Firestore agar state React yang lama
  // tidak pernah menghilangkan diskon referral pengguna baru pada pembelian pertama.
  let freshProfile = profile;
  let hasActiveReferralLink = Boolean(profile.referredBy && profile.referredBy !== uid);
  let bonusClaimed = Boolean(profile.referralBonusClaimed);
  if (!currentSub.hasSubscribedBefore && (!hasActiveReferralLink || !bonusClaimed)) {
    try {
      const [freshProfileSnap, refSnap] = await Promise.all([
        getDoc(doc(db, 'userProfiles', uid)),
        hasActiveReferralLink ? Promise.resolve(null) : getDoc(doc(db, 'referrals', `ref_${uid}`)),
      ]);
      if (freshProfileSnap.exists()) {
        freshProfile = freshProfileSnap.data() as UserProfileRecord;
        bonusClaimed = Boolean(freshProfile.referralBonusClaimed);
        if (freshProfile.referredBy && freshProfile.referredBy !== uid) {
          hasActiveReferralLink = true;
        }
      }
      if (!hasActiveReferralLink && refSnap && refSnap.exists()) {
        const refData = refSnap.data() as ReferralRecord;
        if (refData.referrerUid && refData.referrerUid !== uid && refData.status === 'registered') {
          hasActiveReferralLink = true;
        }
      }
    } catch {
      // Gunakan data lokal sebagai fallback jika koneksi Firestore terganggu sementara
    }
  }

  const effectiveUniqueCode = sanitizeUniquePaymentCode(requestedUniqueCode);
  const breakdown = calculateSubscriptionCheckout({
    tier,
    cycle,
    pricing,
    isRenewal: Boolean(currentSub.hasSubscribedBefore),
    hasReferralNewUserDiscount: Boolean(hasActiveReferralLink && !bonusClaimed),
    coupon,
    walletBalanceIdr: wallet.balanceIdr,
    useWallet,
    uniqueCodeIdr: effectiveUniqueCode,
    paymentMethod: preferredGateway,
    manualChannel,
  });

  const now = new Date().toISOString();
  const orderId = safeId('ord');
  const durationDays = cycle === 'yearly' ? 365 : 30;

  // Full atomic wallet activation (allowed by firestore.rules when walletUsedIdr >= 10000 and finalPayableIdr === 0)
  if (breakdown.finalPayableIdr === 0 && breakdown.walletUsedIdr >= 10000 && wallet.balanceIdr >= breakdown.walletUsedIdr) {
    const nextExpiry = computeExtendedExpiry(
      currentSub.tier === tier ? currentSub.expiresAt : undefined,
      durationDays
    );
    const txId = safeId('wtx');
    const order: PaymentRequestRecord = stripUndefined({
      id: orderId,
      uid,
      userEmail: userEmail.slice(0, 160),
      userName: userName.slice(0, 120),
      kind: 'subscription',
      targetTier: tier,
      billingCycle: cycle,
      baseAmountIdr: breakdown.baseAmountIdr,
      autoDiscountPct: breakdown.autoDiscountPct,
      couponCode: breakdown.couponCode ?? undefined,
      couponDiscountIdr: breakdown.couponDiscountIdr,
      totalDiscountIdr: breakdown.totalDiscountIdr,
      walletUsedIdr: breakdown.walletUsedIdr,
      transactionFeeIdr: 0,
      uniqueCodeIdr: 0,
      finalPayableIdr: 0,
      method: 'wallet',
      status: 'approved',
      paymentReference: 'LUNAS_SALDO_AKUN',
      createdAt: now,
      updatedAt: now,
    });

    const batch = writeBatch(db);
    batch.update(doc(db, 'wallets', uid), {
      balanceIdr: wallet.balanceIdr - breakdown.walletUsedIdr,
      totalSpentIdr: wallet.totalSpentIdr + breakdown.walletUsedIdr,
      updatedAt: now,
    });
    batch.set(doc(db, 'wallets', uid, 'transactions', txId), {
      id: txId,
      uid,
      type: 'subscription_payment',
      amountIdr: -breakdown.walletUsedIdr,
      description: `Langganan ${tier === 'pro' ? 'Pro' : 'Instansi/Percetakan'} (${cycle === 'yearly' ? 'Tahunan' : 'Bulanan'})`,
      referenceId: orderId,
      createdAt: now,
    });
    batch.update(doc(db, 'subscriptions', uid), {
      tier,
      billingCycle: cycle,
      status: 'active',
      expiresAt: nextExpiry,
      hasSubscribedBefore: true,
      activatedVia: 'wallet',
      updatedAt: now,
    });
    batch.set(doc(db, 'paymentRequests', orderId), order);

    if (breakdown.couponCode && coupon) {
      batch.update(doc(db, 'coupons', breakdown.couponCode), {
        usedCount: coupon.usedCount + 1,
        updatedAt: now,
      });
    }

    try {
      await batch.commit();
      return { order, instantActivated: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
    }
  }

  const cleanProofUrl = paymentProofDataUrl?.trim() || undefined;
  if (preferredGateway === 'manual_transfer' && breakdown.finalPayableIdr > 0) {
    if (!manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const resolvedChannel = resolveCheckoutTransactionFee({
    method: preferredGateway,
    manualChannel,
    baseAmountIdr: breakdown.baseAmountIdr,
    afterWalletIdr: breakdown.subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: breakdown.uniqueCodeIdr,
    pricing,
  });

  // Pending order (Midtrans or Manual Transfer, optionally with partial Wallet deduction)
  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid,
    userEmail: userEmail.slice(0, 160),
    userName: userName.slice(0, 120),
    kind: 'subscription',
    targetTier: tier,
    billingCycle: cycle,
    baseAmountIdr: breakdown.baseAmountIdr,
    autoDiscountPct: breakdown.autoDiscountPct,
    couponCode: breakdown.couponCode ?? undefined,
    couponDiscountIdr: breakdown.couponDiscountIdr,
    totalDiscountIdr: breakdown.totalDiscountIdr,
    walletUsedIdr: breakdown.walletUsedIdr,
    transactionFeeIdr: breakdown.transactionFeeIdr,
    uniqueCodeIdr: breakdown.uniqueCodeIdr,
    finalPayableIdr: breakdown.finalPayableIdr,
    method: preferredGateway,
    manualChannelType:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedChannelType : undefined,
    manualBankId:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedBankId : undefined,
    manualBankLabel:
      preferredGateway === 'manual_transfer'
        ? resolvedChannel.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'paymentRequests', orderId), order);
  if (breakdown.couponCode && coupon) {
    batch.update(doc(db, 'coupons', breakdown.couponCode), {
      usedCount: coupon.usedCount + 1,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (preferredGateway === 'midtrans' && breakdown.finalPayableIdr > 0) {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: breakdown.finalPayableIdr,
      customerName: userName,
      customerEmail: userEmail,
      itemName: `myCertiCraft ${tier === 'pro' ? 'Pro' : 'Instansi'} (${cycle === 'yearly' ? 'Tahunan' : 'Bulanan'})`,
    });
    if (!snap.opened && snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, instantActivated: false, midtransNotice };
}

export async function submitStorageAddonOrder(params: {
  uid: string;
  userEmail: string;
  userName: string;
  addonMb: number;
  pricing: PricingConfig;
  currentSub: SubscriptionRecord;
  wallet: WalletRecord;
  useWallet: boolean;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; instantActivated: boolean; midtransNotice?: string }> {
  const {
    uid,
    userEmail,
    userName,
    addonMb,
    pricing,
    currentSub,
    wallet,
    useWallet,
    preferredGateway,
    manualChannel,
    manualReference,
    uniqueCodeIdr: requestedUniqueCode,
    paymentProofDataUrl,
    paymentProofFileName,
  } = params;

  if (!isPaidSubscriptionActive(currentSub)) {
    throw new Error('Add-On Kuota Penyimpanan Cloud hanya tersedia untuk pelanggan Pro dan Instansi/Percetakan yang aktif.');
  }

  const calc = calculateAddonCheckout({
    addonMb,
    pricing,
    walletBalanceIdr: wallet.balanceIdr,
    useWallet,
    uniqueCodeIdr: sanitizeUniquePaymentCode(requestedUniqueCode),
    paymentMethod: preferredGateway,
    manualChannel,
  });
  const walletUsedIdr = calc.walletUsedIdr;
  const finalPayableIdr = calc.finalPayableIdr;
  const now = new Date().toISOString();
  const orderId = safeId('add');

  // Instant atomic wallet purchase (rule requires walletDebitAmount >= addonMb * 100)
  if (
    finalPayableIdr === 0 &&
    walletUsedIdr >= calc.addonMb * 100 &&
    wallet.balanceIdr >= walletUsedIdr
  ) {
    const txId = safeId('wtx');
    const order: PaymentRequestRecord = stripUndefined({
      id: orderId,
      uid,
      userEmail: userEmail.slice(0, 160),
      userName: userName.slice(0, 120),
      kind: 'storage_addon',
      targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
      billingCycle: 'none',
      addonMb: calc.addonMb,
      baseAmountIdr: calc.baseAmountIdr,
      walletUsedIdr,
      transactionFeeIdr: 0,
      uniqueCodeIdr: 0,
      finalPayableIdr: 0,
      method: 'wallet',
      status: 'approved',
      paymentReference: 'LUNAS_SALDO_AKUN',
      createdAt: now,
      updatedAt: now,
    });

    const batch = writeBatch(db);
    batch.update(doc(db, 'wallets', uid), {
      balanceIdr: wallet.balanceIdr - walletUsedIdr,
      totalSpentIdr: wallet.totalSpentIdr + walletUsedIdr,
      updatedAt: now,
    });
    batch.set(doc(db, 'wallets', uid, 'transactions', txId), {
      id: txId,
      uid,
      type: 'addon_payment',
      amountIdr: -walletUsedIdr,
      description: `Add-On Kuota Cloud Permanen +${calc.addonMb} MB`,
      referenceId: orderId,
      createdAt: now,
    });
    batch.update(doc(db, 'subscriptions', uid), {
      permanentAddonMb: (currentSub.permanentAddonMb ?? 0) + calc.addonMb,
      updatedAt: now,
    });
    batch.set(doc(db, 'paymentRequests', orderId), order);

    try {
      await batch.commit();
      return { order, instantActivated: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
    }
  }

  const cleanProofUrl = paymentProofDataUrl?.trim() || undefined;
  if (preferredGateway === 'manual_transfer' && finalPayableIdr > 0) {
    if (!manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const resolvedChannel = resolveCheckoutTransactionFee({
    method: preferredGateway,
    manualChannel,
    baseAmountIdr: calc.baseAmountIdr,
    afterWalletIdr: calc.subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    pricing,
  });

  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid,
    userEmail: userEmail.slice(0, 160),
    userName: userName.slice(0, 120),
    kind: 'storage_addon',
    targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
    billingCycle: 'none',
    addonMb: calc.addonMb,
    baseAmountIdr: calc.baseAmountIdr,
    walletUsedIdr,
    transactionFeeIdr: calc.transactionFeeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    finalPayableIdr,
    method: preferredGateway,
    manualChannelType:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedChannelType : undefined,
    manualBankId:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedBankId : undefined,
    manualBankLabel:
      preferredGateway === 'manual_transfer'
        ? resolvedChannel.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'paymentRequests', orderId), order);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (preferredGateway === 'midtrans' && finalPayableIdr > 0) {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: finalPayableIdr,
      customerName: userName,
      customerEmail: userEmail,
      itemName: `Add-On Cloud myCertiCraft +${calc.addonMb} MB`,
    });
    if (!snap.opened && snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, instantActivated: false, midtransNotice };
}

export async function submitBgAddonOrder(params: {
  uid: string;
  userEmail: string;
  userName: string;
  addonBgQuota: number;
  pricing: PricingConfig;
  currentSub: SubscriptionRecord;
  wallet: WalletRecord;
  useWallet: boolean;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; instantActivated: boolean; midtransNotice?: string }> {
  const {
    uid,
    userEmail,
    userName,
    addonBgQuota,
    pricing,
    currentSub,
    wallet,
    useWallet,
    preferredGateway,
    manualChannel,
    manualReference,
    uniqueCodeIdr: requestedUniqueCode,
    paymentProofDataUrl,
    paymentProofFileName,
  } = params;

  if (!isPaidSubscriptionActive(currentSub)) {
    throw new Error(
      'Add-On Kuota Hapus Background hanya tersedia untuk pelanggan Pro dan Instansi/Percetakan yang aktif.'
    );
  }

  const maxCap = getBgAddonMaxCap(pricing);
  const currentBgAddon = Math.max(0, Math.floor(Number(currentSub.bgAddonQuotaRemaining ?? 0)));
  const remainingCap = Math.max(0, maxCap - currentBgAddon);
  const requestedQty = Math.floor(Number(addonBgQuota) || 0);

  if (requestedQty < 1 || requestedQty > maxCap) {
    throw new Error(`Jumlah Add-On per pembelian harus antara 1 hingga ${maxCap} kuota.`);
  }
  if (remainingCap <= 0) {
    throw new Error(
      `Saldo Add-On Hapus Background Anda sudah mencapai batas maksimal (${maxCap} kuota). Gunakan sebagian saldo terlebih dahulu sebelum membeli lagi.`
    );
  }
  if (requestedQty > remainingCap) {
    throw new Error(
      `Maksimal total saldo Add-On di akun adalah ${maxCap} kuota. Saat ini Anda dapat membeli hingga +${remainingCap} kuota lagi.`
    );
  }

  const calc = calculateBgAddonCheckout({
    addonBgQuota: requestedQty,
    pricing,
    walletBalanceIdr: wallet.balanceIdr,
    useWallet,
    uniqueCodeIdr: sanitizeUniquePaymentCode(requestedUniqueCode),
    paymentMethod: preferredGateway,
    manualChannel,
  });
  const walletUsedIdr = calc.walletUsedIdr;
  const finalPayableIdr = calc.finalPayableIdr;
  const now = new Date().toISOString();
  const orderId = safeId('bga');

  // Instant atomic wallet purchase (rule verifies walletDebitAmount >= expectedBgAddonPriceIdr(delta) & balance <= 150)
  if (
    finalPayableIdr === 0 &&
    walletUsedIdr >= calc.baseAmountIdr &&
    wallet.balanceIdr >= walletUsedIdr
  ) {
    const txId = safeId('wtx');
    const order: PaymentRequestRecord = stripUndefined({
      id: orderId,
      uid,
      userEmail: userEmail.slice(0, 160),
      userName: userName.slice(0, 120),
      kind: 'bg_quota_addon',
      targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
      billingCycle: 'none',
      addonBgQuota: calc.addonBgQuota,
      baseAmountIdr: calc.baseAmountIdr,
      walletUsedIdr,
      transactionFeeIdr: 0,
      uniqueCodeIdr: 0,
      finalPayableIdr: 0,
      method: 'wallet',
      status: 'approved',
      paymentReference: 'LUNAS_SALDO_AKUN',
      createdAt: now,
      updatedAt: now,
    });

    const batch = writeBatch(db);
    batch.update(doc(db, 'wallets', uid), {
      balanceIdr: wallet.balanceIdr - walletUsedIdr,
      totalSpentIdr: wallet.totalSpentIdr + walletUsedIdr,
      updatedAt: now,
    });
    batch.set(doc(db, 'wallets', uid, 'transactions', txId), {
      id: txId,
      uid,
      type: 'addon_payment',
      amountIdr: -walletUsedIdr,
      description: `Add-On Kuota Hapus Background +${calc.addonBgQuota} Kuota (Permanen)`,
      referenceId: orderId,
      createdAt: now,
    });
    batch.update(doc(db, 'subscriptions', uid), {
      bgAddonQuotaRemaining: Math.min(maxCap, currentBgAddon + calc.addonBgQuota),
      updatedAt: now,
    });
    batch.set(doc(db, 'paymentRequests', orderId), order);

    try {
      await batch.commit();
      return { order, instantActivated: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
    }
  }

  const cleanProofUrl = paymentProofDataUrl?.trim() || undefined;
  if (preferredGateway === 'manual_transfer' && finalPayableIdr > 0) {
    if (!manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const resolvedChannel = resolveCheckoutTransactionFee({
    method: preferredGateway,
    manualChannel,
    baseAmountIdr: calc.baseAmountIdr,
    afterWalletIdr: calc.subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    pricing,
  });

  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid,
    userEmail: userEmail.slice(0, 160),
    userName: userName.slice(0, 120),
    kind: 'bg_quota_addon',
    targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
    billingCycle: 'none',
    addonBgQuota: calc.addonBgQuota,
    baseAmountIdr: calc.baseAmountIdr,
    walletUsedIdr,
    transactionFeeIdr: calc.transactionFeeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    finalPayableIdr,
    method: preferredGateway,
    manualChannelType:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedChannelType : undefined,
    manualBankId:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedBankId : undefined,
    manualBankLabel:
      preferredGateway === 'manual_transfer'
        ? resolvedChannel.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'paymentRequests', orderId), order);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (preferredGateway === 'midtrans' && finalPayableIdr > 0) {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: finalPayableIdr,
      customerName: userName,
      customerEmail: userEmail,
      itemName: `Add-On Hapus Background myCertiCraft +${calc.addonBgQuota} Kuota`,
    });
    if (!snap.opened && snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, instantActivated: false, midtransNotice };
}

export async function createAiPrintAddonOrder(params: {
  uid: string;
  userEmail: string;
  userName: string;
  addonAiPrintQuota: number;
  pricing: PricingConfig;
  currentSub: SubscriptionRecord;
  wallet: WalletRecord;
  useWallet: boolean;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; instantActivated: boolean; midtransNotice?: string }> {
  const {
    uid,
    userEmail,
    userName,
    addonAiPrintQuota,
    pricing,
    currentSub,
    wallet,
    useWallet,
    preferredGateway,
    manualChannel,
    manualReference,
    uniqueCodeIdr: requestedUniqueCode,
    paymentProofDataUrl,
    paymentProofFileName,
  } = params;

  if (!isPaidSubscriptionActive(currentSub)) {
    throw new Error(
      'Add-On Kuota Analisis Dokumen AI hanya tersedia untuk pelanggan aktif paket Pro dan Instansi/Percetakan.'
    );
  }

  const maxCap = getAiPrintAddonMaxCap(pricing);
  const currentAiAddon = Math.max(
    0,
    Math.floor(Number(currentSub.aiPrintAddonQuotaRemaining ?? 0))
  );
  const remainingCap = Math.max(0, maxCap - currentAiAddon);
  const requestedQty = Math.floor(Number(addonAiPrintQuota) || 0);

  if (requestedQty < 1 || requestedQty > maxCap) {
    throw new Error(`Jumlah Add-On per pembelian harus antara 1 hingga ${maxCap} analisis.`);
  }
  if (remainingCap <= 0) {
    throw new Error(
      `Saldo Add-On Analisis AI Anda sudah mencapai batas maksimal (${maxCap} kuota). Gunakan sebagian saldo terlebih dahulu sebelum membeli lagi.`
    );
  }
  if (requestedQty > remainingCap) {
    throw new Error(
      `Maksimal total saldo Add-On di akun adalah ${maxCap} kuota. Saat ini Anda dapat membeli hingga +${remainingCap} kuota lagi.`
    );
  }

  const calc = calculateAiPrintAddonCheckout({
    addonAiPrintQuota: requestedQty,
    pricing,
    subscription: currentSub,
    walletBalanceIdr: wallet.balanceIdr,
    useWallet,
    uniqueCodeIdr: sanitizeUniquePaymentCode(requestedUniqueCode),
    paymentMethod: preferredGateway,
    manualChannel,
  });
  const walletUsedIdr = calc.walletUsedIdr;
  const finalPayableIdr = calc.finalPayableIdr;
  const now = new Date().toISOString();
  const orderId = safeId('aia');

  // Instant atomic wallet purchase (rule validates Pro 5% / Instansi 10% active discount & max 300 cap)
  if (
    finalPayableIdr === 0 &&
    walletUsedIdr >= calc.afterMemberDiscountIdr &&
    wallet.balanceIdr >= walletUsedIdr
  ) {
    const txId = safeId('wtx');
    const order: PaymentRequestRecord = stripUndefined({
      id: orderId,
      uid,
      userEmail: userEmail.slice(0, 160),
      userName: userName.slice(0, 120),
      kind: 'ai_print_quota_addon',
      targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
      billingCycle: 'none',
      addonAiPrintQuota: calc.addonAiPrintQuota,
      baseAmountIdr: calc.baseAmountIdr,
      autoDiscountPct: calc.memberDiscountPct > 0 ? calc.memberDiscountPct : undefined,
      totalDiscountIdr: calc.memberDiscountIdr > 0 ? calc.memberDiscountIdr : undefined,
      walletUsedIdr,
      transactionFeeIdr: 0,
      uniqueCodeIdr: 0,
      finalPayableIdr: 0,
      method: 'wallet',
      status: 'approved',
      paymentReference: 'LUNAS_SALDO_AKUN',
      createdAt: now,
      updatedAt: now,
    });

    const batch = writeBatch(db);
    batch.update(doc(db, 'wallets', uid), {
      balanceIdr: wallet.balanceIdr - walletUsedIdr,
      totalSpentIdr: wallet.totalSpentIdr + walletUsedIdr,
      updatedAt: now,
    });
    batch.set(doc(db, 'wallets', uid, 'transactions', txId), {
      id: txId,
      uid,
      type: 'addon_payment',
      amountIdr: -walletUsedIdr,
      description: `Add-On Kuota Analisis AI +${calc.addonAiPrintQuota} Analisis${
        calc.memberDiscountPct > 0 ? ` (Diskon Member ${calc.memberDiscountPct}%)` : ''
      }`,
      referenceId: orderId,
      createdAt: now,
    });
    batch.update(doc(db, 'subscriptions', uid), {
      aiPrintAddonQuotaRemaining: Math.min(maxCap, currentAiAddon + calc.addonAiPrintQuota),
      updatedAt: now,
    });
    batch.set(doc(db, 'paymentRequests', orderId), order);

    try {
      await batch.commit();
      return { order, instantActivated: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
    }
  }

  const cleanProofUrl = paymentProofDataUrl?.trim() || undefined;
  if (preferredGateway === 'manual_transfer' && finalPayableIdr > 0) {
    if (!manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const resolvedChannel = resolveCheckoutTransactionFee({
    method: preferredGateway,
    manualChannel,
    baseAmountIdr: calc.afterMemberDiscountIdr,
    afterWalletIdr: calc.subtotalBeforeUniqueCodeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    pricing,
  });

  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid,
    userEmail: userEmail.slice(0, 160),
    userName: userName.slice(0, 120),
    kind: 'ai_print_quota_addon',
    targetTier: currentSub.tier === 'institution' ? 'institution' : 'pro',
    billingCycle: 'none',
    addonAiPrintQuota: calc.addonAiPrintQuota,
    baseAmountIdr: calc.baseAmountIdr,
    autoDiscountPct: calc.memberDiscountPct > 0 ? calc.memberDiscountPct : undefined,
    totalDiscountIdr: calc.memberDiscountIdr > 0 ? calc.memberDiscountIdr : undefined,
    walletUsedIdr,
    transactionFeeIdr: calc.transactionFeeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    finalPayableIdr,
    method: preferredGateway,
    manualChannelType:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedChannelType : undefined,
    manualBankId:
      preferredGateway === 'manual_transfer' ? resolvedChannel.resolvedBankId : undefined,
    manualBankLabel:
      preferredGateway === 'manual_transfer'
        ? resolvedChannel.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'paymentRequests', orderId), order);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (preferredGateway === 'midtrans' && finalPayableIdr > 0) {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: finalPayableIdr,
      customerName: userName,
      customerEmail: userEmail,
      itemName: `Add-On Analisis Dokumen AI +${calc.addonAiPrintQuota} Kuota`,
    });
    if (!snap.opened && snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, instantActivated: false, midtransNotice };
}

export async function submitWalletTopupOrder(params: {
  uid: string;
  userEmail: string;
  userName: string;
  amountIdr: number;
  pricing?: PricingConfig;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; midtransNotice?: string }> {
  const cleanAmount = Math.max(10000, Math.round(params.amountIdr));
  const cleanProofUrl = params.paymentProofDataUrl?.trim() || undefined;
  if (params.preferredGateway === 'manual_transfer') {
    if (!params.manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const effectivePricing = params.pricing ?? DEFAULT_PRICING_CONFIG;
  const calc = calculateDirectExternalCheckout({
    baseAmountIdr: cleanAmount,
    pricing: effectivePricing,
    paymentMethod: params.preferredGateway,
    manualChannel: params.manualChannel,
    uniqueCodeIdr: sanitizeUniquePaymentCode(params.uniqueCodeIdr),
  });
  const now = new Date().toISOString();
  const orderId = safeId('top');

  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid: params.uid,
    userEmail: params.userEmail.slice(0, 160),
    userName: params.userName.slice(0, 120),
    kind: 'wallet_topup',
    targetTier: 'none',
    billingCycle: 'none',
    baseAmountIdr: calc.baseAmountIdr,
    walletUsedIdr: 0,
    transactionFeeIdr: calc.transactionFeeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    finalPayableIdr: calc.finalPayableIdr,
    method: params.preferredGateway,
    manualChannelType:
      params.preferredGateway === 'manual_transfer' ? calc.resolvedChannelType : undefined,
    manualBankId:
      params.preferredGateway === 'manual_transfer' ? calc.resolvedBankId : undefined,
    manualBankLabel:
      params.preferredGateway === 'manual_transfer'
        ? calc.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      params.preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      params.preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (params.paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      params.preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: params.manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'paymentRequests', orderId), order);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (params.preferredGateway === 'midtrans') {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: calc.finalPayableIdr,
      customerName: params.userName,
      customerEmail: params.userEmail,
      itemName: `Top-Up Saldo Akun myCertiCraft Rp ${cleanAmount.toLocaleString('id-ID')}`,
    });
    if (!snap.opened && snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, midtransNotice };
}

export async function updatePendingPaymentProof(params: {
  orderId: string;
  paymentProofDataUrl: string;
  paymentProofFileName?: string;
  paymentReference?: string;
}): Promise<void> {
  const cleanUrl = params.paymentProofDataUrl.trim();
  if (!cleanUrl.startsWith('data:image/') || cleanUrl.length < 24 || cleanUrl.length > 550000) {
    throw new Error('Gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
  }
  const now = new Date().toISOString();
  const payload = stripUndefined({
    paymentProofDataUrl: cleanUrl,
    paymentProofFileName: params.paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg',
    paymentProofUploadedAt: now,
    paymentReference:
      params.paymentReference !== undefined
        ? params.paymentReference.trim().slice(0, 200)
        : undefined,
    updatedAt: now,
  });
  try {
    await updateDoc(doc(db, 'paymentRequests', params.orderId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `paymentRequests/${params.orderId}`);
  }
}

// ============================================================================
// 4. USER HISTORY, REFERRALS & UU PDP ACCOUNT DELETION
// ============================================================================

export async function fetchUserPaymentRequests(uid: string): Promise<PaymentRequestRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'paymentRequests'),
        where('uid', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(30)
      )
    );
    return snap.docs.map((d) => d.data() as PaymentRequestRecord);
  } catch {
    // Fallback without orderBy index if composite index isn't ready
    try {
      const snap = await getDocs(query(collection(db, 'paymentRequests'), where('uid', '==', uid)));
      return snap.docs
        .map((d) => d.data() as PaymentRequestRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
    }
  }
}

export async function fetchUserReferrals(uid: string): Promise<ReferralRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'referrals'), where('referrerUid', '==', uid))
    );
    return snap.docs
      .map((d) => d.data() as ReferralRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'referrals');
  }
}

export async function fetchUserDeletionRequests(uid: string): Promise<AccountDeletionRequestRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'accountDeletionRequests'), where('uid', '==', uid))
    );
    return snap.docs
      .map((d) => d.data() as AccountDeletionRequestRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'accountDeletionRequests');
  }
}

export async function submitAccountDeletionRequest(params: {
  uid: string;
  userEmail: string;
  userName: string;
  reason?: string;
}): Promise<AccountDeletionRequestRecord> {
  const now = new Date().toISOString();
  const id = safeId('del');
  const record: AccountDeletionRequestRecord = stripUndefined({
    id,
    uid: params.uid,
    userEmail: params.userEmail.slice(0, 160),
    userName: params.userName.slice(0, 120),
    reason: params.reason?.trim().slice(0, 500) || undefined,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'accountDeletionRequests', id), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `accountDeletionRequests/${id}`);
  }
}

export async function cancelAccountDeletionRequest(reqId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'accountDeletionRequests', reqId), {
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `accountDeletionRequests/${reqId}`);
  }
}

// ============================================================================
// 5. CLOUD TEMPLATE SYNC & CLOUD STORAGE USAGE METER
// ============================================================================

export async function listCloudTemplates(uid: string): Promise<CloudTemplateRecord[]> {
  if (!uid || !auth.currentUser) {
    throw new Error('Sesi login tidak aktif. Silakan masuk kembali dengan Google.');
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'templates'), limit(200))
    );
    return snap.docs
      .map((d) => d.data() as CloudTemplateRecord)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/templates`);
  }
}

export async function recalculateCloudUsage(uid: string): Promise<CloudUsageRecord> {
  const [tplSnap, batchSnap, bgSnap] = await Promise.all([
    getDocs(query(collection(db, 'users', uid, 'templates'), limit(200))),
    getDocs(query(collection(db, 'issuanceBatches'), where('ownerId', '==', uid), limit(200))),
    getDocs(query(collection(db, 'users', uid, 'customBackgrounds'), limit(200))),
  ]);

  let templatesBytes = 0;
  tplSnap.forEach((d) => {
    templatesBytes += Number((d.data() as CloudTemplateRecord).sizeBytes || 0);
  });

  let batchesBytes = 0;
  batchSnap.forEach((d) => {
    batchesBytes += Number((d.data() as IssuanceBatchRecord).sizeBytes || 0);
  });

  let assetsBytes = 0;
  bgSnap.forEach((d) => {
    assetsBytes += Number((d.data() as CustomBackgroundRecord).sizeBytes || 0);
  });

  const record: CloudUsageRecord = {
    uid,
    templatesBytes,
    assetsBytes,
    batchesBytes,
    totalBytes: templatesBytes + assetsBytes + batchesBytes,
    updatedAt: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'cloudUsage', uid), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cloudUsage/${uid}`);
  }
}

export async function syncTemplateToCloud(params: {
  uid: string;
  template: TemplateRecord;
  subscription: SubscriptionRecord | null;
  pricing: PricingConfig;
  currentUsageBytes: number;
}): Promise<{ record: CloudTemplateRecord; usage: CloudUsageRecord }> {
  const { uid, template, subscription, pricing, currentUsageBytes } = params;

  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sesi login tidak valid atau telah berakhir. Silakan masuk kembali dengan Google.');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error('Email akun Google Anda belum terverifikasi untuk menyimpan data ke Cloud.');
  }

  const isExpiredPaid =
    Boolean(subscription && subscription.tier !== 'free' && !isPaidSubscriptionActive(subscription));
  if (isExpiredPaid) {
    throw new Error(
      'Langganan berbayar Anda telah kedaluwarsa. Penyimpanan Cloud saat ini dalam mode baca-saja — perpanjang paket untuk menyinkronkan perubahan baru.'
    );
  }

  const effectiveTier = getEffectiveTier(subscription);
  const existingTemplates = await listCloudTemplates(uid);
  const cleanId = template.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) {
    throw new Error('ID template tidak valid untuk disinkronkan ke Cloud.');
  }
  const existingItem = existingTemplates.find((t) => t.id === cleanId);

  if (
    effectiveTier === 'pro' &&
    !existingItem &&
    existingTemplates.length >= pricing.proMaxCloudTemplates
  ) {
    throw new Error(
      `Batas ${pricing.proMaxCloudTemplates} template Cloud untuk paket Pro tercapai. Hapus template Cloud lama atau tingkatkan ke Instansi/Percetakan.`
    );
  }

  const { payload, sizeBytes } = await buildCloudTemplatePayload(template);
  if (sizeBytes > 940000) {
    throw new Error(
      template.kind === 'photo_layout'
        ? 'Ukuran proyek + foto terlalu besar untuk 1 dokumen Cloud (>940 KB). Kurangi jumlah foto berbeda atau simpan secara lokal di browser.'
        : 'Ukuran template + gambar terlalu besar untuk 1 dokumen Cloud (>940 KB). Kompres gambar latar belakang atau gunakan bingkai vektor.'
    );
  }

  const quotaBytes = getEffectiveCloudQuotaMb(subscription, pricing) * 1024 * 1024;
  const projectedTotal = Math.max(0, currentUsageBytes - (existingItem?.sizeBytes ?? 0)) + sizeBytes;
  if (projectedTotal > quotaBytes) {
    throw new Error(
      `Kuota Penyimpanan Cloud penuh (${(projectedTotal / (1024 * 1024)).toFixed(2)} MB melebihi batas ${(quotaBytes / (1024 * 1024)).toFixed(1)} MB). Hapus data Cloud lama atau tambah Add-On Kuota.`
    );
  }

  const record: CloudTemplateRecord = {
    id: cleanId,
    ownerId: uid,
    name: (template.name || 'Template Tanpa Judul').slice(0, 160),
    sizeBytes,
    templateData: payload,
    updatedAt: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'templates', cleanId), record);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/templates/${cleanId}`);
  }

  const usage = await recalculateCloudUsage(uid);
  return { record, usage };
}

export async function downloadCloudTemplateToLocal(cloudTpl: CloudTemplateRecord): Promise<TemplateRecord> {
  const raw = (cloudTpl.templateData ?? {}) as {
    template?: TemplateRecord;
    inlineAssets?: Record<
      string,
      { dataUrl: string; mimeType: string; width: number; height: number; kind: AssetRecord['kind'] }
    >;
  };

  const tpl = raw.template;
  if (!tpl || typeof tpl.id !== 'string' || !tpl.id.trim()) {
    throw new Error('Struktur template Cloud tidak valid.');
  }

  if (raw.inlineAssets && typeof raw.inlineAssets === 'object') {
    for (const [assetId, info] of Object.entries(raw.inlineAssets)) {
      if (
        !info?.dataUrl ||
        typeof info.dataUrl !== 'string' ||
        !/^data:image\/(png|jpe?g|webp|gif|svg\+xml);/i.test(info.dataUrl.trim())
      ) {
        continue;
      }
      const blob = await dataUrlToBlob(info.dataUrl);
      await storageRepo.saveAsset({
        id: assetId,
        templateId: tpl.id,
        kind: info.kind || 'image',
        mimeType: info.mimeType || blob.type || 'image/jpeg',
        width: Number.isFinite(info.width) && info.width > 0 ? info.width : 800,
        height: Number.isFinite(info.height) && info.height > 0 ? info.height : 600,
        blob,
        sizeBytes: blob.size,
        createdAt: new Date().toISOString(),
      });
    }
  }

  const saved: TemplateRecord = {
    ...tpl,
    updatedAt: new Date().toISOString(),
  };
  await storageRepo.saveTemplate(saved);
  return saved;
}

export async function deleteCloudTemplate(uid: string, templateId: string): Promise<CloudUsageRecord> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sesi login tidak valid atau telah berakhir. Silakan masuk kembali dengan Google.');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error('Email akun Google Anda belum terverifikasi untuk menghapus data Cloud.');
  }
  const cleanId = templateId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) {
    throw new Error('ID template Cloud tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'users', uid, 'templates', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/templates/${cleanId}`);
  }
  return await recalculateCloudUsage(uid);
}

// ============================================================================
// 6. ISSUANCE, QR VERIFICATION & PUBLIC PARTICIPANT PORTAL
// ============================================================================

export interface PublishRecipientInput {
  recipientName: string;
  email?: string;
  nim?: string;
  phone?: string;
  serialNumber?: string;
  resolvedValues: Record<string, string>;
}

export async function publishCertificateBatch(params: {
  uid: string;
  isAdmin?: boolean;
  template: TemplateRecord;
  subscription: SubscriptionRecord;
  pricing: PricingConfig;
  currentUsageBytes: number;
  eventTitle: string;
  issuerName: string;
  issuerLogoDataUrl?: string;
  customPortalSlug?: string;
  allowPdfDownload: boolean;
  requireAccessCode?: boolean;
  accessCode?: string;
  accessCodeHint?: string;
  validUntil?: string;
  customDomain?: string;
  recipients: PublishRecipientInput[];
  onProgress?: (done: number, total: number) => void;
}): Promise<{
  batch: IssuanceBatchRecord;
  portal: PublicPortalRecord;
  certificates: IssuedCertificateRecord[];
}> {
  const {
    uid,
    isAdmin = false,
    template,
    subscription,
    pricing,
    currentUsageBytes,
    eventTitle,
    issuerName,
    issuerLogoDataUrl,
    customPortalSlug,
    allowPdfDownload,
    requireAccessCode,
    accessCode,
    accessCodeHint,
    validUntil,
    customDomain,
    recipients,
    onProgress,
  } = params;

  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) {
    throw new Error('Sesi akun tidak cocok atau telah berakhir. Silakan masuk kembali.');
  }
  if (!currentUser.emailVerified) {
    throw new Error(
      'Verifikasi email akun Google Anda terlebih dahulu sebelum menerbitkan sertifikat Cloud.'
    );
  }

  const cleanEventTitle = eventTitle.trim().slice(0, 200);
  const cleanIssuerName = issuerName.trim().slice(0, 160);
  if (!cleanEventTitle || !cleanIssuerName) {
    throw new Error('Judul Acara dan Nama Penyelenggara wajib diisi sebelum menerbitkan.');
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new Error('Minimal 1 peserta diperlukan untuk menerbitkan batch sertifikat.');
  }

  const tier = getEffectiveTier(subscription);
  if (tier === 'free' && !isAdmin) {
    throw new Error(
      'Penerbitan Sertifikat Cloud, QR Verifikasi, dan Portal Peserta hanya tersedia untuk paket Pro dan Instansi/Percetakan.'
    );
  }
  const hasInstansiAccess = tier === 'institution' || isAdmin;

  const useAccessCode = Boolean(requireAccessCode && accessCode?.trim());
  if (requireAccessCode && (!accessCode || accessCode.trim().length < 3)) {
    throw new Error(
      'Kode Akses Acara wajib diisi minimal 3 karakter jika fitur Kode Akses diaktifkan.'
    );
  }

  const period = getCurrentPeriodKey();
  const currentMonthlyCount =
    subscription.monthlyIssuedPeriod === period ? subscription.monthlyIssuedCount : 0;
  const effectiveQuotaTier = isAdmin && tier === 'free' ? 'institution' : tier;
  const monthlyLimit = getMonthlyCertQuotaLimit(effectiveQuotaTier, pricing);
  if (!isAdmin && currentMonthlyCount + recipients.length > monthlyLimit) {
    throw new Error(
      `Kuota terbit sertifikat QR bulan ini tersisa ${Math.max(0, monthlyLimit - currentMonthlyCount)} dari ${monthlyLimit}.`
    );
  }

  const { payload: snapshotPayload, sizeBytes: snapshotBytes } = allowPdfDownload
    ? await buildCloudTemplatePayload(template)
    : { payload: undefined, sizeBytes: 0 };

  const estimatedBatchBytes = snapshotBytes + recipients.length * 1600;
  const quotaBytes = getEffectiveCloudQuotaMb(subscription, pricing) * 1024 * 1024;
  if (!isAdmin && currentUsageBytes + estimatedBatchBytes > quotaBytes) {
    throw new Error(
      `Kuota Penyimpanan Cloud tidak mencukupi untuk menerbitkan batch ini (~${(estimatedBatchBytes / (1024 * 1024)).toFixed(2)} MB). Tambah Add-On Kuota atau hapus template/batch lama.`
    );
  }

  const now = new Date().toISOString();
  const issueDate = now.slice(0, 10);
  const cleanValidUntil = validUntil?.trim().slice(0, 40) || undefined;
  const cleanCustomDomain = hasInstansiAccess
    ? customDomain?.trim().toLowerCase().slice(0, 120) || undefined
    : undefined;
  const batchId = safeId('bat');
  const portalSlug =
    (customPortalSlug?.trim()
      ? customPortalSlug
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 64)
      : slugifyPortalName(cleanEventTitle)) || slugifyPortalName('acara');

  // Cegah penimpaan portal yang sudah ada sebelumnya
  const existingPortalSnap = await getDoc(doc(db, 'portals', portalSlug));
  if (existingPortalSnap.exists()) {
    throw new Error(
      `URL Portal "${portalSlug}" sudah digunakan. Gunakan slug custom lain atau kosongkan agar dibuat otomatis.`
    );
  }

  // Strip logo if not institution/admin, invalid raster data URI, or exceeds rule size limit
  const safeLogo =
    hasInstansiAccess &&
    issuerLogoDataUrl &&
    issuerLogoDataUrl.length <= 115000 &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(issuerLogoDataUrl)
      ? issuerLogoDataUrl
      : undefined;

  const portal: PublicPortalRecord = stripUndefined({
    slug: portalSlug,
    batchId,
    ownerId: uid,
    eventTitle: cleanEventTitle,
    issuerName: cleanIssuerName,
    issuerLogoDataUrl: safeLogo,
    allowPdfDownload,
    requireAccessCode: useAccessCode,
    accessCodeHint: useAccessCode ? accessCodeHint?.trim().slice(0, 160) || undefined : undefined,
    defaultValidUntil: cleanValidUntil,
    customDomain: cleanCustomDomain,
    templateSnapshot: snapshotPayload && snapshotBytes <= 900000 ? snapshotPayload : undefined,
    createdAt: now,
    updatedAt: now,
  });

  const batchDoc: IssuanceBatchRecord = stripUndefined({
    id: batchId,
    ownerId: uid,
    templateId: template.id.replace(/[^a-zA-Z0-9_-]/g, ''),
    templateName: template.name.slice(0, 160),
    eventTitle: eventTitle.trim().slice(0, 200),
    issuerName: issuerName.trim().slice(0, 160),
    issuerLogoDataUrl: safeLogo,
    portalSlug,
    allowPdfDownload,
    requireAccessCode: useAccessCode,
    accessCodeHint: useAccessCode ? accessCodeHint?.trim().slice(0, 160) || undefined : undefined,
    defaultValidUntil: cleanValidUntil,
    customDomain: cleanCustomDomain,
    totalIssued: recipients.length,
    revokedCount: 0,
    totalScans: 0,
    totalDownloads: 0,
    totalDelivered: 0,
    sizeBytes: estimatedBatchBytes,
    createdAt: now,
    updatedAt: now,
  });

  const certificates: IssuedCertificateRecord[] = [];
  const lookups: PortalLookupRecord[] = [];

  for (let i = 0; i < recipients.length; i++) {
    const rec = recipients[i];
    const code = generateVerificationCode();
    const verifyUrl = buildVerifyUrl(code, cleanCustomDomain);
    const enrichedValues: Record<string, string> = {
      ...rec.resolvedValues,
      kode_verifikasi: code,
      url_verifikasi: verifyUrl,
    };

    const cert: IssuedCertificateRecord = stripUndefined({
      code,
      batchId,
      portalSlug,
      ownerId: uid,
      recipientName: (rec.recipientName || `Peserta ${i + 1}`).trim().slice(0, 180),
      serialNumber: rec.serialNumber?.trim().slice(0, 120) || undefined,
      eventTitle: eventTitle.trim().slice(0, 200),
      issuerName: issuerName.trim().slice(0, 160),
      issuerLogoDataUrl: safeLogo,
      issueDate,
      validUntil: cleanValidUntil,
      status: 'active',
      allowPdfDownload,
      scanCount: 0,
      downloadCount: 0,
      deliveryStatus: 'unsent',
      recipientPhone: rec.phone?.trim().slice(0, 32) || undefined,
      recipientEmail: rec.email?.trim().slice(0, 160) || undefined,
      publicValues: enrichedValues,
      createdAt: now,
      updatedAt: now,
    });
    certificates.push(cert);

    // Index SHA-256 lookups for private search (name, email, NIM/NIS, serialNumber, code)
    const keysToHash = [
      cert.recipientName,
      rec.email || '',
      rec.nim || '',
      rec.serialNumber || '',
      code,
    ]
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    const uniqueKeys = Array.from(new Set(keysToHash.map((k) => k.toLowerCase())));
    for (const key of uniqueKeys) {
      const hash = await computePortalLookupHash(
        portalSlug,
        key,
        useAccessCode ? accessCode : undefined
      );
      lookups.push({
        hash,
        portalSlug,
        batchId,
        ownerId: uid,
        certCode: code,
        createdAt: now,
      });
    }
  }

  // Commit in chunks of <= 400 writes per Firestore batch limit (500)
  try {
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'portals', portalSlug), portal);
    firstBatch.set(doc(db, 'issuanceBatches', batchId), batchDoc);
    firstBatch.update(doc(db, 'subscriptions', uid), {
      monthlyIssuedCount: currentMonthlyCount + recipients.length,
      monthlyIssuedPeriod: period,
      updatedAt: now,
    });
    await firstBatch.commit();

    const ops: Array<{ col: 'certificates' | 'portalLookups'; id: string; data: Record<string, unknown> }> = [
      ...certificates.map((c) => ({ col: 'certificates' as const, id: c.code, data: c as unknown as Record<string, unknown> })),
      ...lookups.map((l) => ({ col: 'portalLookups' as const, id: l.hash, data: l as unknown as Record<string, unknown> })),
    ];

    const chunkSize = 350;
    let committed = 0;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const chunk = ops.slice(i, i + chunkSize);
      const wb = writeBatch(db);
      for (const op of chunk) {
        wb.set(doc(db, op.col, op.id), op.data);
      }
      await wb.commit();
      committed += chunk.length;
      onProgress?.(Math.min(recipients.length, Math.round((committed / ops.length) * recipients.length)), recipients.length);
    }

    await recalculateCloudUsage(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `issuanceBatches/${batchId}`);
  }

  return { batch: batchDoc, portal, certificates };
}

export async function listUserBatches(uid: string): Promise<IssuanceBatchRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'issuanceBatches'), where('ownerId', '==', uid)));
    return snap.docs
      .map((d) => d.data() as IssuanceBatchRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'issuanceBatches');
  }
}

export async function listBatchCertificates(uid: string, batchId: string): Promise<IssuedCertificateRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'certificates'),
        where('ownerId', '==', uid),
        where('batchId', '==', batchId)
      )
    );
    return snap.docs
      .map((d) => d.data() as IssuedCertificateRecord)
      .sort((a, b) => a.recipientName.localeCompare(b.recipientName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'certificates');
  }
}

export async function updateIssuedCertificate(params: {
  cert: IssuedCertificateRecord;
  newRecipientName: string;
  newSerialNumber?: string;
}): Promise<IssuedCertificateRecord> {
  const { cert, newRecipientName, newSerialNumber } = params;
  const now = new Date().toISOString();
  const cleanName = newRecipientName.trim().slice(0, 180);
  const cleanSerial = newSerialNumber?.trim().slice(0, 120) || undefined;

  const updatedValues: Record<string, string> = { ...(cert.publicValues ?? {}) };
  for (const k of Object.keys(updatedValues)) {
    if (k.includes('nama')) {
      updatedValues[k] = cleanName;
    }
    if (cleanSerial && (k.includes('nomor') || k.includes('serial') || k.includes('no_'))) {
      updatedValues[k] = cleanSerial;
    }
  }

  const nextCert: IssuedCertificateRecord = stripUndefined({
    ...cert,
    recipientName: cleanName,
    serialNumber: cleanSerial,
    publicValues: updatedValues,
    updatedAt: now,
  });

  const wb = writeBatch(db);
  wb.set(doc(db, 'certificates', cert.code), nextCert);

  // Tambah lookup hash baru untuk nama & serial baru agar peserta langsung bisa mencari
  const nameHash = await computePortalLookupHash(cert.portalSlug, cleanName);
  wb.set(doc(db, 'portalLookups', nameHash), {
    hash: nameHash,
    portalSlug: cert.portalSlug,
    batchId: cert.batchId,
    ownerId: cert.ownerId,
    certCode: cert.code,
    createdAt: now,
  });
  if (cleanSerial) {
    const serialHash = await computePortalLookupHash(cert.portalSlug, cleanSerial);
    wb.set(doc(db, 'portalLookups', serialHash), {
      hash: serialHash,
      portalSlug: cert.portalSlug,
      batchId: cert.batchId,
      ownerId: cert.ownerId,
      certCode: cert.code,
      createdAt: now,
    });
  }

  try {
    await wb.commit();
    return nextCert;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `certificates/${cert.code}`);
  }
}

export async function toggleRevokeCertificate(params: {
  cert: IssuedCertificateRecord;
  batch: IssuanceBatchRecord;
  revoke: boolean;
  reason?: string;
}): Promise<IssuedCertificateRecord> {
  const { cert, batch, revoke, reason } = params;
  const now = new Date().toISOString();
  const nextCert: IssuedCertificateRecord = stripUndefined({
    ...cert,
    status: revoke ? 'revoked' : 'active',
    revokedReason: revoke ? (reason?.trim().slice(0, 240) || 'Dicabut oleh penerbit') : undefined,
    revokedAt: revoke ? now : undefined,
    updatedAt: now,
  });

  const delta = revoke && cert.status === 'active' ? 1 : !revoke && cert.status === 'revoked' ? -1 : 0;
  const nextBatch: IssuanceBatchRecord = stripUndefined({
    ...batch,
    revokedCount: Math.max(0, (batch.revokedCount ?? 0) + delta),
    updatedAt: now,
  });

  const wb = writeBatch(db);
  wb.set(doc(db, 'certificates', cert.code), nextCert);
  wb.set(doc(db, 'issuanceBatches', batch.id), nextBatch);

  try {
    await wb.commit();
    return nextCert;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `certificates/${cert.code}`);
  }
}

export async function deleteIssuanceBatch(uid: string, batch: IssuanceBatchRecord): Promise<CloudUsageRecord> {
  try {
    const [certsSnap, lookupsSnap] = await Promise.all([
      getDocs(query(collection(db, 'certificates'), where('ownerId', '==', uid), where('batchId', '==', batch.id))),
      getDocs(query(collection(db, 'portalLookups'), where('ownerId', '==', uid), where('batchId', '==', batch.id))),
    ]);

    const refs = [
      doc(db, 'issuanceBatches', batch.id),
      doc(db, 'portals', batch.portalSlug),
      ...certsSnap.docs.map((d) => d.ref),
      ...lookupsSnap.docs.map((d) => d.ref),
    ];

    for (let i = 0; i < refs.length; i += 350) {
      const wb = writeBatch(db);
      refs.slice(i, i + 350).forEach((r) => wb.delete(r));
      await wb.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `issuanceBatches/${batch.id}`);
  }
  return await recalculateCloudUsage(uid);
}

export async function fetchPublicCertificate(code: string): Promise<IssuedCertificateRecord | null> {
  const clean = code.trim();
  if (!clean) return null;
  try {
    const snap = await getDoc(doc(db, 'certificates', clean));
    return snap.exists() ? (snap.data() as IssuedCertificateRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `certificates/${clean}`);
  }
}

export async function fetchPublicPortal(slug: string): Promise<PublicPortalRecord | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  try {
    const snap = await getDoc(doc(db, 'portals', clean));
    return snap.exists() ? (snap.data() as PublicPortalRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `portals/${clean}`);
  }
}

export async function searchPublicPortalByQuery(
  portalSlug: string,
  rawQuery: string,
  accessCode?: string
): Promise<IssuedCertificateRecord | null> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;
  const cleanAccessCode = (accessCode || '').trim();

  // Direct code match shortcut ONLY when portal does not require an Access Code
  if (!cleanAccessCode && /^MCC-\d{4}-[A-Z0-9]+$/i.test(trimmed)) {
    const direct = await fetchPublicCertificate(trimmed.toUpperCase());
    if (direct && direct.portalSlug === portalSlug) return direct;
  }

  const hash = await computePortalLookupHash(portalSlug, trimmed, cleanAccessCode || undefined);
  try {
    const lookupSnap = await getDoc(doc(db, 'portalLookups', hash));
    if (!lookupSnap.exists()) return null;
    const lookup = lookupSnap.data() as PortalLookupRecord;
    if (lookup.portalSlug !== portalSlug) return null;
    return await fetchPublicCertificate(lookup.certCode);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `portalLookups/${hash}`);
  }
}

// ============================================================================
// 7. ADMIN OPERATIONS
// ============================================================================

export async function adminListPaymentRequests(): Promise<PaymentRequestRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'paymentRequests'));
    return snap.docs
      .map((d) => d.data() as PaymentRequestRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
  }
}

export async function adminApprovePaymentRequest(
  req: PaymentRequestRecord,
  pricing: PricingConfig,
  adminNote?: string
): Promise<void> {
  if (req.status !== 'pending') return;
  if (
    req.method === 'manual_transfer' &&
    (!req.paymentProofDataUrl || req.paymentProofDataUrl.trim().length < 24)
  ) {
    throw new Error(
      'Pesanan Transfer Manual belum dapat disetujui karena pengguna belum mengunggah bukti transfer.'
    );
  }
  const now = new Date().toISOString();

  try {
    const [subSnap, walletSnap, profileSnap] = await Promise.all([
      getDoc(doc(db, 'subscriptions', req.uid)),
      getDoc(doc(db, 'wallets', req.uid)),
      getDoc(doc(db, 'userProfiles', req.uid)),
    ]);

    const currentSub: SubscriptionRecord = subSnap.exists()
      ? (subSnap.data() as SubscriptionRecord)
      : {
          uid: req.uid,
          tier: 'free',
          billingCycle: 'none',
          status: 'active',
          hasSubscribedBefore: false,
          permanentAddonMb: 0,
          adminBonusMb: 0,
          monthlyIssuedCount: 0,
          monthlyIssuedPeriod: getCurrentPeriodKey(),
          activatedVia: 'free',
          updatedAt: now,
        };

    const currentWallet: WalletRecord = walletSnap.exists()
      ? (walletSnap.data() as WalletRecord)
      : {
          uid: req.uid,
          balanceIdr: 0,
          totalEarnedReferralIdr: 0,
          totalTopupIdr: 0,
          totalSpentIdr: 0,
          updatedAt: now,
        };

    const wb = writeBatch(db);

    // 1. Mark payment request approved
    wb.set(
      doc(db, 'paymentRequests', req.id),
      stripUndefined({
        ...req,
        status: 'approved',
        adminNote: adminNote?.trim().slice(0, 300) || req.adminNote,
        updatedAt: now,
      })
    );

    // 2. Hitung konsolidasi perubahan dompet pembeli (Top-Up, Potongan Saldo, & Pengembalian Kode Unik)
    let topupCredit = 0;
    let walletDeduct = 0;
    let deductTxType: 'subscription_payment' | 'addon_payment' = 'addon_payment';
    let deductTxDesc = '';
    const uniqueCodeRefund = Math.max(0, Math.round(req.uniqueCodeIdr ?? 0));

    // 3. Apply order effect
    if (req.kind === 'wallet_topup') {
      topupCredit = Math.max(0, Math.round(req.baseAmountIdr));
      const txId = safeId('wtx');
      wb.set(doc(db, 'wallets', req.uid, 'transactions', txId), {
        id: txId,
        uid: req.uid,
        type: 'topup',
        amountIdr: topupCredit,
        description: `Top-Up Saldo Akun disetujui (${req.method === 'midtrans' ? 'Midtrans' : 'Transfer Manual'})`,
        referenceId: req.id,
        createdAt: now,
      });
    } else if (req.kind === 'storage_addon') {
      const addMb = Math.max(1, Number(req.addonMb || 0));
      wb.set(
        doc(db, 'subscriptions', req.uid),
        stripUndefined({
          ...currentSub,
          permanentAddonMb: (currentSub.permanentAddonMb ?? 0) + addMb,
          updatedAt: now,
        })
      );
      if (req.walletUsedIdr > 0 && req.method !== 'wallet') {
        walletDeduct = Math.min(currentWallet.balanceIdr, Math.round(req.walletUsedIdr));
        deductTxType = 'addon_payment';
        deductTxDesc = `Potongan saldo untuk Add-On Cloud +${addMb} MB`;
      }
    } else if (req.kind === 'bg_quota_addon') {
      const maxCap = getBgAddonMaxCap(pricing);
      const addBg = Math.max(1, Math.min(maxCap, Math.floor(Number(req.addonBgQuota || 0))));
      const nextBgAddon = Math.min(
        maxCap,
        Math.max(0, Math.floor(Number(currentSub.bgAddonQuotaRemaining ?? 0))) + addBg
      );
      wb.set(
        doc(db, 'subscriptions', req.uid),
        stripUndefined({
          ...currentSub,
          bgAddonQuotaRemaining: nextBgAddon,
          updatedAt: now,
        })
      );
      if (req.walletUsedIdr > 0 && req.method !== 'wallet') {
        walletDeduct = Math.min(currentWallet.balanceIdr, Math.round(req.walletUsedIdr));
        deductTxType = 'addon_payment';
        deductTxDesc = `Potongan saldo untuk Add-On Hapus Background +${addBg} Kuota`;
      }
    } else if (req.kind === 'ai_print_quota_addon') {
      const maxCap = getAiPrintAddonMaxCap(pricing);
      const addAi = Math.max(1, Math.min(maxCap, Math.floor(Number(req.addonAiPrintQuota || 0))));
      const nextAiAddon = Math.min(
        maxCap,
        Math.max(0, Math.floor(Number(currentSub.aiPrintAddonQuotaRemaining ?? 0))) + addAi
      );
      wb.set(
        doc(db, 'subscriptions', req.uid),
        stripUndefined({
          ...currentSub,
          aiPrintAddonQuotaRemaining: nextAiAddon,
          updatedAt: now,
        })
      );
      if (req.walletUsedIdr > 0 && req.method !== 'wallet') {
        walletDeduct = Math.min(currentWallet.balanceIdr, Math.round(req.walletUsedIdr));
        deductTxType = 'addon_payment';
        deductTxDesc = `Potongan saldo untuk Add-On Analisis AI +${addAi} Kuota`;
      }
    } else if (req.kind === 'subscription') {
      const targetTier = req.targetTier === 'institution' ? 'institution' : 'pro';
      const targetCycle = req.billingCycle === 'yearly' ? 'yearly' : 'monthly';
      const durationDays = targetCycle === 'yearly' ? 365 : 30;
      const nextExpiry = computeExtendedExpiry(
        currentSub.tier === targetTier ? currentSub.expiresAt : undefined,
        durationDays
      );

      wb.set(
        doc(db, 'subscriptions', req.uid),
        stripUndefined({
          ...currentSub,
          tier: targetTier,
          billingCycle: targetCycle,
          status: 'active',
          expiresAt: nextExpiry,
          hasSubscribedBefore: true,
          activatedVia: req.method === 'midtrans' ? 'midtrans' : 'manual_admin',
          updatedAt: now,
        })
      );

      if (req.walletUsedIdr > 0 && req.method !== 'wallet') {
        walletDeduct = Math.min(currentWallet.balanceIdr, Math.round(req.walletUsedIdr));
        deductTxType = 'subscription_payment';
        deductTxDesc = `Potongan saldo untuk langganan ${targetTier === 'pro' ? 'Pro' : 'Instansi'}`;
      }

      // 4. Referral Commission Payout on first paid subscription (exclude unique code & transaction fee)!
      if (profileSnap.exists()) {
        const profile = profileSnap.data() as UserProfileRecord;
        if (profile.referredBy && !profile.referralBonusClaimed && profile.referredBy !== req.uid) {
          const paidNet = Math.max(
            0,
            req.finalPayableIdr -
              (req.uniqueCodeIdr ?? 0) -
              (req.transactionFeeIdr ?? 0) +
              req.walletUsedIdr
          );
          const commissionIdr = Math.round((paidNet * pricing.referralCommissionPct) / 100);
          if (commissionIdr > 0) {
            const refWalletSnap = await getDoc(doc(db, 'wallets', profile.referredBy));
            const refWallet: WalletRecord = refWalletSnap.exists()
              ? (refWalletSnap.data() as WalletRecord)
              : {
                  uid: profile.referredBy,
                  balanceIdr: 0,
                  totalEarnedReferralIdr: 0,
                  totalTopupIdr: 0,
                  totalSpentIdr: 0,
                  updatedAt: now,
                };
            wb.set(doc(db, 'wallets', profile.referredBy), {
              ...refWallet,
              balanceIdr: refWallet.balanceIdr + commissionIdr,
              totalEarnedReferralIdr: refWallet.totalEarnedReferralIdr + commissionIdr,
              updatedAt: now,
            });
            const commTxId = safeId('ref');
            wb.set(doc(db, 'wallets', profile.referredBy, 'transactions', commTxId), {
              id: commTxId,
              uid: profile.referredBy,
              type: 'referral_commission',
              amountIdr: commissionIdr,
              description: `Komisi Referral (${pricing.referralCommissionPct}%) dari langganan ${profile.displayName}`,
              referenceId: req.id,
              createdAt: now,
            });
            wb.set(
              doc(db, 'userProfiles', req.uid),
              stripUndefined({
                ...profile,
                referralBonusClaimed: true,
                updatedAt: now,
              })
            );
            const refRecordId = `ref_${req.uid}`;
            const existingRefSnap = await getDoc(doc(db, 'referrals', refRecordId));
            const existingRef = existingRefSnap.exists()
              ? (existingRefSnap.data() as ReferralRecord)
              : null;
            wb.set(
              doc(db, 'referrals', refRecordId),
              stripUndefined({
                id: refRecordId,
                referrerUid: profile.referredBy,
                referredUid: req.uid,
                referredName: profile.displayName,
                referralCode: existingRef?.referralCode || 'REFERRAL',
                status: 'converted',
                commissionIdr,
                orderId: req.id,
                createdAt: existingRef?.createdAt || now,
                convertedAt: now,
              })
            );
          }
        }
      }
    } else if (req.kind === 'template_purchase' && req.publicTemplateId && req.creatorUid) {
      const pubRef = doc(db, 'publicTemplates', req.publicTemplateId);
      const pubSnap = await getDoc(pubRef);
      const sharePct = Math.max(10, Math.min(95, pricing.paidTemplateCreatorSharePct ?? 80));
      const priceIdr = Math.max(1000, Math.round(req.baseAmountIdr));
      const creatorEarnedIdr = Math.round((priceIdr * sharePct) / 100);
      const platformFeeIdr = Math.max(0, priceIdr - creatorEarnedIdr);
      const purchaseId = `${req.publicTemplateId}_${req.uid}`;

      wb.set(doc(db, 'templatePurchases', purchaseId), {
        id: purchaseId,
        publicTemplateId: req.publicTemplateId,
        buyerUid: req.uid,
        creatorUid: req.creatorUid,
        priceIdr,
        creatorEarnedIdr,
        platformFeeIdr,
        method: req.method === 'midtrans' ? 'midtrans' : 'manual_transfer',
        createdAt: now,
      });

      if (pubSnap.exists()) {
        const pubData = pubSnap.data() as { purchaseCount?: number; totalEarnedIdr?: number };
        wb.update(pubRef, {
          purchaseCount: (pubData.purchaseCount ?? 0) + 1,
          totalEarnedIdr: (pubData.totalEarnedIdr ?? 0) + creatorEarnedIdr,
          updatedAt: now,
        });
      }

      if (creatorEarnedIdr > 0 && req.creatorUid !== req.uid) {
        const creatorWalletSnap = await getDoc(doc(db, 'wallets', req.creatorUid));
        const cw: WalletRecord = creatorWalletSnap.exists()
          ? (creatorWalletSnap.data() as WalletRecord)
          : {
              uid: req.creatorUid,
              balanceIdr: 0,
              totalEarnedReferralIdr: 0,
              totalEarnedCreatorIdr: 0,
              totalTopupIdr: 0,
              totalSpentIdr: 0,
              updatedAt: now,
            };
        wb.set(doc(db, 'wallets', req.creatorUid), {
          ...cw,
          balanceIdr: cw.balanceIdr + creatorEarnedIdr,
          totalEarnedCreatorIdr: (cw.totalEarnedCreatorIdr ?? 0) + creatorEarnedIdr,
          updatedAt: now,
        });
        const txId = safeId('wtx');
        wb.set(doc(db, 'wallets', req.creatorUid, 'transactions', txId), {
          id: txId,
          uid: req.creatorUid,
          type: 'creator_commission',
          amountIdr: creatorEarnedIdr,
          description: `Bagi hasil (${sharePct}%) penjualan template: ${req.publicTemplateTitle || req.publicTemplateId}`,
          referenceId: req.id,
          createdAt: now,
        });
      }
    }

    // 5. Terapkan 1 kali tulis atomik ke dompet pembeli (Top-Up, Potongan Saldo, & Pengembalian Kode Unik non-tunai)
    if (walletDeduct > 0) {
      const deductTxId = safeId('wtx');
      wb.set(doc(db, 'wallets', req.uid, 'transactions', deductTxId), {
        id: deductTxId,
        uid: req.uid,
        type: deductTxType,
        amountIdr: -walletDeduct,
        description: deductTxDesc,
        referenceId: req.id,
        createdAt: now,
      });
    }
    if (uniqueCodeRefund > 0) {
      const refundTxId = safeId('ucr');
      wb.set(doc(db, 'wallets', req.uid, 'transactions', refundTxId), {
        id: refundTxId,
        uid: req.uid,
        type: 'unique_code_refund',
        amountIdr: uniqueCodeRefund,
        description: `Pengembalian kode unik pesanan #${req.id.slice(-8)} (saldo internal non-tunai)`,
        referenceId: req.id,
        createdAt: now,
      });
    }
    if (topupCredit > 0 || walletDeduct > 0 || uniqueCodeRefund > 0) {
      const nextBuyerBalance = Math.max(
        0,
        currentWallet.balanceIdr - walletDeduct + topupCredit + uniqueCodeRefund
      );
      wb.set(
        doc(db, 'wallets', req.uid),
        stripUndefined({
          ...currentWallet,
          balanceIdr: nextBuyerBalance,
          totalTopupIdr: currentWallet.totalTopupIdr + topupCredit,
          totalSpentIdr: currentWallet.totalSpentIdr + walletDeduct,
          totalReturnedUniqueCodeIdr:
            (currentWallet.totalReturnedUniqueCodeIdr ?? 0) + uniqueCodeRefund,
          updatedAt: now,
        })
      );
    }

    await wb.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${req.id}`);
  }
}

export async function adminRejectPaymentRequest(
  req: PaymentRequestRecord,
  adminNote: string
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'paymentRequests', req.id),
      stripUndefined({
        ...req,
        status: 'rejected',
        adminNote: adminNote.trim().slice(0, 300) || 'Ditolak oleh Admin',
        updatedAt: new Date().toISOString(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `paymentRequests/${req.id}`);
  }
}

export async function adminListVouchers(): Promise<VoucherRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'vouchers'));
    return snap.docs
      .map((d) => d.data() as VoucherRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vouchers');
  }
}

export async function adminCreateVouchers(params: {
  adminUid: string;
  prefix: string;
  tier: 'pro' | 'institution';
  billingCycle: 'monthly' | 'yearly';
  durationDays: number;
  count: number;
  note?: string;
}): Promise<VoucherRecord[]> {
  const count = Math.max(1, Math.min(30, Math.round(params.count)));
  const cleanPrefix =
    params.prefix
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12) || (params.tier === 'institution' ? 'INST' : 'PRO');
  const now = new Date().toISOString();
  const created: VoucherRecord[] = [];
  const wb = writeBatch(db);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let i = 0; i < count; i++) {
    let rand = '';
    for (let j = 0; j < 6; j++) {
      rand += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    const code = `${cleanPrefix}-${rand}`;
    const v: VoucherRecord = stripUndefined({
      code,
      tier: params.tier,
      billingCycle: params.billingCycle,
      durationDays: Math.max(1, Math.min(3650, Math.round(params.durationDays))),
      status: 'active',
      createdBy: params.adminUid,
      note: params.note?.trim().slice(0, 200) || undefined,
      createdAt: now,
    });
    wb.set(doc(db, 'vouchers', code), v);
    created.push(v);
  }

  try {
    await wb.commit();
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'vouchers');
  }
}

export async function adminToggleVoucherStatus(
  voucher: VoucherRecord,
  status: 'active' | 'disabled'
): Promise<void> {
  if (voucher.status === 'redeemed') return;
  try {
    await setDoc(doc(db, 'vouchers', voucher.code), stripUndefined({ ...voucher, status }));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `vouchers/${voucher.code}`);
  }
}

export async function adminListCoupons(): Promise<CouponRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'coupons'));
    return snap.docs
      .map((d) => d.data() as CouponRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'coupons');
  }
}

export async function adminSaveCoupon(coupon: Omit<CouponRecord, 'createdAt' | 'updatedAt' | 'usedCount'> & { usedCount?: number; createdAt?: string }): Promise<CouponRecord> {
  const code = coupon.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 48);
  if (!code) throw new Error('Kode kupon tidak boleh kosong.');
  const now = new Date().toISOString();
  const docData: CouponRecord = stripUndefined({
    code,
    discountType: coupon.discountType,
    discountValue: Math.max(1, Math.round(coupon.discountValue)),
    applicableTier: coupon.applicableTier,
    maxUses: Math.max(1, Math.round(coupon.maxUses)),
    usedCount: coupon.usedCount ?? 0,
    expiresAt: coupon.expiresAt?.trim() || undefined,
    active: Boolean(coupon.active),
    note: coupon.note?.trim().slice(0, 200) || undefined,
    createdAt: coupon.createdAt || now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'coupons', code), docData);
    return docData;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `coupons/${code}`);
  }
}

export async function adminDeleteCoupon(code: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'coupons', code));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `coupons/${code}`);
  }
}

export interface AdminCustomerSummary {
  profile: UserProfileRecord;
  subscription: SubscriptionRecord | null;
  wallet: WalletRecord | null;
  cloudUsage: CloudUsageRecord | null;
}

export async function adminListCustomers(): Promise<AdminCustomerSummary[]> {
  try {
    const [profilesSnap, subsSnap, walletsSnap, usageSnap] = await Promise.all([
      getDocs(collection(db, 'userProfiles')),
      getDocs(collection(db, 'subscriptions')),
      getDocs(collection(db, 'wallets')),
      getDocs(collection(db, 'cloudUsage')),
    ]);

    const subMap = new Map<string, SubscriptionRecord>();
    subsSnap.forEach((d) => subMap.set(d.id, d.data() as SubscriptionRecord));
    const walletMap = new Map<string, WalletRecord>();
    walletsSnap.forEach((d) => walletMap.set(d.id, d.data() as WalletRecord));
    const usageMap = new Map<string, CloudUsageRecord>();
    usageSnap.forEach((d) => usageMap.set(d.id, d.data() as CloudUsageRecord));

    return profilesSnap.docs
      .map((d) => {
        const profile = d.data() as UserProfileRecord;
        return {
          profile,
          subscription: subMap.get(profile.uid) ?? null,
          wallet: walletMap.get(profile.uid) ?? null,
          cloudUsage: usageMap.get(profile.uid) ?? null,
        };
      })
      .sort((a, b) => b.profile.createdAt.localeCompare(a.profile.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'userProfiles');
  }
}

export async function adminUpdateCustomerSubscription(params: {
  uid: string;
  current: SubscriptionRecord | null;
  tier: 'free' | 'pro' | 'institution';
  billingCycle: 'none' | 'monthly' | 'yearly';
  status: 'active' | 'expired';
  expiresAt?: string;
  permanentAddonMb: number;
  adminBonusMb: number;
  bgAddonQuotaRemaining?: number;
  aiPrintAddonQuotaRemaining?: number;
}): Promise<void> {
  const now = new Date().toISOString();
  const resolvedBgAddon =
    params.bgAddonQuotaRemaining !== undefined
      ? Math.max(0, Math.min(BG_ADDON_ABSOLUTE_MAX_QUOTA, Math.round(params.bgAddonQuotaRemaining)))
      : params.current?.bgAddonQuotaRemaining;
  const resolvedAiPrintAddon =
    params.aiPrintAddonQuotaRemaining !== undefined
      ? Math.max(
          0,
          Math.min(AI_PRINT_ADDON_ABSOLUTE_MAX_QUOTA, Math.round(params.aiPrintAddonQuotaRemaining))
        )
      : params.current?.aiPrintAddonQuotaRemaining;
  const next: SubscriptionRecord = stripUndefined({
    uid: params.uid,
    tier: params.tier,
    billingCycle: params.tier === 'free' ? 'none' : params.billingCycle,
    status: params.status,
    expiresAt: params.expiresAt?.trim() || undefined,
    hasSubscribedBefore:
      Boolean(params.current?.hasSubscribedBefore) || params.tier !== 'free',
    permanentAddonMb: Math.max(0, Math.min(102400, Math.round(params.permanentAddonMb))),
    adminBonusMb: Math.max(0, Math.min(102400, Math.round(params.adminBonusMb))),
    monthlyIssuedCount: params.current?.monthlyIssuedCount ?? 0,
    monthlyIssuedPeriod: params.current?.monthlyIssuedPeriod ?? getCurrentPeriodKey(),
    bgAddonQuotaRemaining: resolvedBgAddon,
    bgDailyUsedCount: params.current?.bgDailyUsedCount,
    bgDailyUsedDate: params.current?.bgDailyUsedDate,
    bgMonthlyUsedCount: params.current?.bgMonthlyUsedCount,
    bgMonthlyUsedPeriod: params.current?.bgMonthlyUsedPeriod,
    aiPrintAddonQuotaRemaining: resolvedAiPrintAddon,
    aiPrintDailyUsedCount: params.current?.aiPrintDailyUsedCount,
    aiPrintDailyUsedDate: params.current?.aiPrintDailyUsedDate,
    aiPrintMonthlyUsedCount: params.current?.aiPrintMonthlyUsedCount,
    aiPrintMonthlyUsedPeriod: params.current?.aiPrintMonthlyUsedPeriod,
    activatedVia: params.tier === 'free' ? 'free' : 'manual_admin',
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'subscriptions', params.uid), next);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subscriptions/${params.uid}`);
  }
}

export async function adminAdjustCustomerWallet(params: {
  uid: string;
  current: WalletRecord | null;
  deltaIdr: number;
  note: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const cur: WalletRecord = params.current ?? {
    uid: params.uid,
    balanceIdr: 0,
    totalEarnedReferralIdr: 0,
    totalTopupIdr: 0,
    totalSpentIdr: 0,
    updatedAt: now,
  };
  const nextBalance = Math.max(0, cur.balanceIdr + Math.round(params.deltaIdr));
  const actualDelta = nextBalance - cur.balanceIdr;
  if (actualDelta === 0) return;

  const wb = writeBatch(db);
  wb.set(doc(db, 'wallets', params.uid), {
    ...cur,
    balanceIdr: nextBalance,
    totalTopupIdr: actualDelta > 0 ? cur.totalTopupIdr + actualDelta : cur.totalTopupIdr,
    totalSpentIdr: actualDelta < 0 ? cur.totalSpentIdr + Math.abs(actualDelta) : cur.totalSpentIdr,
    updatedAt: now,
  });
  const txId = safeId('adj');
  wb.set(doc(db, 'wallets', params.uid, 'transactions', txId), {
    id: txId,
    uid: params.uid,
    type: 'admin_adjustment',
    amountIdr: actualDelta,
    description: (params.note.trim() || 'Penyesuaian saldo oleh Admin').slice(0, 240),
    createdAt: now,
  });

  try {
    await wb.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wallets/${params.uid}`);
  }
}

export async function adminListReferrals(): Promise<ReferralRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'referrals'));
    return snap.docs
      .map((d) => d.data() as ReferralRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'referrals');
  }
}

export async function adminListDeletionRequests(): Promise<AccountDeletionRequestRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'accountDeletionRequests'));
    return snap.docs
      .map((d) => d.data() as AccountDeletionRequestRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'accountDeletionRequests');
  }
}

export async function adminCompleteDeletionRequest(
  req: AccountDeletionRequestRecord,
  adminNote?: string
): Promise<void> {
  const now = new Date().toISOString();
  try {
    // Hapus seluruh data Cloud pribadi pengguna (templates, batches, portals, certs, lookups, profile, sub, usage)
    const [tplSnap, batchSnap, certSnap, lookupSnap, portalSnap] = await Promise.all([
      getDocs(collection(db, 'users', req.uid, 'templates')),
      getDocs(query(collection(db, 'issuanceBatches'), where('ownerId', '==', req.uid))),
      getDocs(query(collection(db, 'certificates'), where('ownerId', '==', req.uid))),
      getDocs(query(collection(db, 'portalLookups'), where('ownerId', '==', req.uid))),
      getDocs(query(collection(db, 'portals'), where('ownerId', '==', req.uid))),
    ]);

    const toDelete = [
      ...tplSnap.docs.map((d) => d.ref),
      ...batchSnap.docs.map((d) => d.ref),
      ...certSnap.docs.map((d) => d.ref),
      ...lookupSnap.docs.map((d) => d.ref),
      ...portalSnap.docs.map((d) => d.ref),
      doc(db, 'userProfiles', req.uid),
      doc(db, 'subscriptions', req.uid),
      doc(db, 'cloudUsage', req.uid),
      doc(db, 'wallets', req.uid),
    ];

    for (let i = 0; i < toDelete.length; i += 350) {
      const wb = writeBatch(db);
      toDelete.slice(i, i + 350).forEach((r) => wb.delete(r));
      await wb.commit();
    }

    await setDoc(
      doc(db, 'accountDeletionRequests', req.id),
      stripUndefined({
        ...req,
        status: 'completed',
        adminNote:
          adminNote?.trim().slice(0, 300) ||
          'Seluruh data Cloud akun telah dihapus sesuai permohonan UU PDP.',
        updatedAt: now,
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `accountDeletionRequests/${req.id}`);
  }
}
