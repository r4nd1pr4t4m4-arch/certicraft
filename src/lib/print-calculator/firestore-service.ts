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
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase';
import { createId } from '@/src/lib/utils/id';
import {
  createDefaultCogsConfig,
  createDefaultPackagePresets,
  createDefaultShopConfig,
  createStarterPrintProfiles,
} from './starters';
import {
  getLocalDateKey,
  getLocalMonthKey,
  type PrintConversionUsageRecord,
} from './entitlements';
import { sanitizeUiModeConfig } from './ui-mode';
import type {
  CalculatedCartResult,
  CustomerType,
  ManualDiscountType,
  PaymentMethod,
  PaymentStatus,
  PrintCustomer,
  PrintFileType,
  PrintPriceProfile,
  PrintQuoteItemSummary,
  PrintQuoteRecord,
  PrintQuoteStatus,
  PrintShopConfig,
} from './types';

function clampStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampNonNeg(val: unknown, max = 1_000_000_000): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function clampSigned(val: unknown, min: number, max: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampFloat(val: unknown, min: number, max: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : min;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || createId().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function sanitizeDataUrl(raw: unknown, maxLen = 158_000): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > maxLen) return '';
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(trimmed)) return '';
  return trimmed;
}

function normalizeCustomerType(raw: unknown): CustomerType {
  if (raw === 'mahasiswa' || raw === 'reseller' || raw === 'instansi') return raw;
  return 'umum';
}

function normalizePaymentStatus(raw: unknown): PaymentStatus {
  if (raw === 'dp' || raw === 'paid') return raw;
  return 'unpaid';
}

function normalizePaymentMethod(raw: unknown): PaymentMethod {
  if (raw === 'qris' || raw === 'transfer') return raw;
  return 'cash';
}

function normalizeFileType(raw: unknown): PrintFileType {
  if (raw === 'docx' || raw === 'pptx' || raw === 'image') return raw;
  return 'pdf';
}

export function sanitizePrintPriceProfile(
  profile: PrintPriceProfile,
  ownerId: string
): PrintPriceProfile {
  const now = new Date().toISOString();
  const roundingStep =
    profile.roundingStepIdr === 500 || profile.roundingStepIdr === 1000
      ? profile.roundingStepIdr
      : 0;
  const roundingMode = profile.roundingMode === 'nearest' ? 'nearest' : 'ceil';
  const wholesaleScope =
    profile.wholesaleScope === 'per_file' ? 'per_file' : 'cart_total';

  return {
    id: sanitizeId(profile.id),
    ownerId,
    name: clampStr(profile.name, 80) || 'Profil Harga',
    description: clampStr(profile.description, 240),
    isDefault: Boolean(profile.isDefault),
    shopName: clampStr(profile.shopName, 120),
    shopPhone: clampStr(profile.shopPhone, 40),
    shopAddress: clampStr(profile.shopAddress, 240),
    shopFooterNote: clampStr(profile.shopFooterNote, 300),
    minOrderIdr: clampNonNeg(profile.minOrderIdr, 100_000_000),
    roundingStepIdr: roundingStep,
    roundingMode,
    wholesaleScope,
    paperTypes: (profile.paperTypes || []).slice(0, 25).map((p) => ({
      id: sanitizeId(p.id),
      name: clampStr(p.name, 80) || 'Kertas',
      sizeLabel: clampStr(p.sizeLabel, 40) || 'A4',
      simplex: {
        bw: clampNonNeg(p.simplex?.bw, 10_000_000),
        color_low: clampNonNeg(p.simplex?.color_low, 10_000_000),
        color_mid: clampNonNeg(p.simplex?.color_mid, 10_000_000),
        color_high: clampNonNeg(p.simplex?.color_high, 10_000_000),
      },
      duplex: {
        bw: clampNonNeg(p.duplex?.bw, 10_000_000),
        color_low: clampNonNeg(p.duplex?.color_low, 10_000_000),
        color_mid: clampNonNeg(p.duplex?.color_mid, 10_000_000),
        color_high: clampNonNeg(p.duplex?.color_high, 10_000_000),
      },
    })),
    printQualityOptions: (profile.printQualityOptions || []).slice(0, 6).map((q) => ({
      id: q.id === 'photo' || q.id === 'borderless' ? q.id : 'standard',
      label: clampStr(q.label, 60) || 'Standar',
      description: clampStr(q.description, 160),
      surchargeType: q.surchargeType === 'percent' ? 'percent' : 'fixed_per_side',
      surchargeValue:
        q.surchargeType === 'percent'
          ? clampFloat(q.surchargeValue, 0, 500)
          : clampNonNeg(q.surchargeValue, 10_000_000),
    })),
    nupOptions: (profile.nupOptions || []).slice(0, 6).map((n) => ({
      id:
        n.id === '2up' || n.id === '4up' || n.id === 'booklet' ? n.id : '1up',
      label: clampStr(n.label, 60) || 'Normal (1-in-1)',
      description: clampStr(n.description, 160),
      extraFeeType: n.extraFeeType === 'per_side' ? 'per_side' : 'per_document',
      extraFeeIdr: clampNonNeg(n.extraFeeIdr, 10_000_000),
    })),
    coverOptions: (profile.coverOptions || []).slice(0, 20).map((c) => ({
      id: sanitizeId(c.id),
      name: clampStr(c.name, 80) || 'Cover',
      priceIdr: clampNonNeg(c.priceIdr, 10_000_000),
    })),
    finishingOptions: (profile.finishingOptions || []).slice(0, 30).map((f) => ({
      id: sanitizeId(f.id),
      name: clampStr(f.name, 80) || 'Finishing',
      unit: f.unit === 'per_sheet' ? 'per_sheet' : 'per_document',
      priceIdr: clampNonNeg(f.priceIdr, 10_000_000),
    })),
    cuttingOptions: (profile.cuttingOptions || []).slice(0, 20).map((c) => ({
      id: sanitizeId(c.id),
      name: clampStr(c.name, 80) || 'Jasa Potong',
      unit:
        c.unit === 'per_sheet' || c.unit === 'per_order' ? c.unit : 'per_document',
      priceIdr: clampNonNeg(c.priceIdr, 10_000_000),
    })),
    editServiceOptions: (profile.editServiceOptions || []).slice(0, 20).map((e) => ({
      id: sanitizeId(e.id),
      name: clampStr(e.name, 80) || 'Jasa Edit',
      unit: e.unit === 'per_order' ? 'per_order' : 'per_file',
      priceIdr: clampNonNeg(e.priceIdr, 10_000_000),
    })),
    wholesaleTiers: (profile.wholesaleTiers || [])
      .slice(0, 10)
      .map((w) => ({
        id: sanitizeId(w.id),
        minSheets: Math.max(1, clampNonNeg(w.minSheets, 1_000_000)),
        discountPct: clampFloat(w.discountPct, 0, 90),
      }))
      .sort((a, b) => a.minSheets - b.minSheets),
    colorSettings: {
      noiseThresholdPct: 1,
      lowMaxPct: clampFloat(profile.colorSettings?.lowMaxPct ?? 30, 5, 80),
      midMaxPct: clampFloat(profile.colorSettings?.midMaxPct ?? 60, 10, 95),
      rgbTolerance: Math.max(
        4,
        Math.min(80, Math.round(profile.colorSettings?.rgbTolerance ?? 18))
      ),
    },
    createdAt: clampStr(profile.createdAt, 64) || now,
    updatedAt: now,
  };
}

export function sanitizePrintShopConfig(
  config: PrintShopConfig,
  ownerId: string
): PrintShopConfig {
  const now = new Date().toISOString();
  const defaults = createDefaultCogsConfig();
  const cogs = config.cogsConfig ?? defaults;
  const presets = Array.isArray(config.packagePresets)
    ? config.packagePresets
    : createDefaultPackagePresets();

  return {
    id: 'default',
    ownerId,
    shopLogoDataUrl: sanitizeDataUrl(config.shopLogoDataUrl, 158_000),
    shopQrisDataUrl: sanitizeDataUrl(config.shopQrisDataUrl, 158_000),
    shopBankName: clampStr(config.shopBankName, 80),
    shopBankAccount: clampStr(config.shopBankAccount, 60),
    shopBankHolder: clampStr(config.shopBankHolder, 120),
    defaultThermalWidthMm: config.defaultThermalWidthMm === 80 ? 80 : 58,
    expressFeeType: config.expressFeeType === 'fixed' ? 'fixed' : 'percent',
    expressFeeValue:
      config.expressFeeType === 'fixed'
        ? clampNonNeg(config.expressFeeValue, 10_000_000)
        : clampFloat(config.expressFeeValue, 0, 300),
    expressLabel: clampStr(config.expressLabel, 80) || 'Cetak Express / Kilat',
    ppnRatePct: clampFloat(config.ppnRatePct ?? 11, 0, 30),
    ownerPinHash: clampStr(config.ownerPinHash, 128),
    ownerPinSalt: clampStr(config.ownerPinSalt, 64),
    cogsConfig: {
      paperCostPerSheetIdr: clampNonNeg(cogs.paperCostPerSheetIdr, 500_000),
      inkCostBwIdr: clampNonNeg(cogs.inkCostBwIdr, 500_000),
      inkCostLowIdr: clampNonNeg(cogs.inkCostLowIdr, 500_000),
      inkCostMidIdr: clampNonNeg(cogs.inkCostMidIdr, 500_000),
      inkCostHighIdr: clampNonNeg(cogs.inkCostHighIdr, 500_000),
      serviceCostRatioPct: clampFloat(cogs.serviceCostRatioPct, 0, 100),
    },
    packagePresets: presets.slice(0, 16).map((p) => ({
      id: sanitizeId(p.id),
      name: clampStr(p.name, 60) || 'Preset Paket',
      description: clampStr(p.description, 160),
      paperKeyword: clampStr(p.paperKeyword, 60) || 'HVS 70gsm A4',
      sideMode: p.sideMode === 'duplex' ? 'duplex' : 'simplex',
      printQualityId:
        p.printQualityId === 'photo' || p.printQualityId === 'borderless'
          ? p.printQualityId
          : 'standard',
      nupLayoutId:
        p.nupLayoutId === '2up' ||
        p.nupLayoutId === '4up' ||
        p.nupLayoutId === 'booklet'
          ? p.nupLayoutId
          : '1up',
      coverOptionId: clampStr(p.coverOptionId, 80) || 'cover_none',
      finishingIds: (p.finishingIds || []).slice(0, 8).map((f) => clampStr(f, 80)),
    })),
    ...(config.uiModeConfig
      ? { uiModeConfig: sanitizeUiModeConfig(config.uiModeConfig) }
      : {}),
    createdAt: clampStr(config.createdAt, 64) || now,
    updatedAt: now,
  };
}

export function sanitizePrintCustomer(
  customer: PrintCustomer,
  ownerId: string
): PrintCustomer {
  const now = new Date().toISOString();
  return {
    id: sanitizeId(customer.id),
    ownerId,
    name: clampStr(customer.name, 120) || 'Pelanggan',
    phone: clampStr(customer.phone, 40),
    customerType: normalizeCustomerType(customer.customerType),
    defaultProfileId: clampStr(customer.defaultProfileId, 128),
    notes: clampStr(customer.notes, 300),
    totalOrders: clampNonNeg(customer.totalOrders, 1_000_000),
    totalSpentIdr: clampNonNeg(customer.totalSpentIdr, 100_000_000_000),
    lastOrderAt: clampStr(customer.lastOrderAt, 64),
    createdAt: clampStr(customer.createdAt, 64) || now,
    updatedAt: now,
  };
}

export function sanitizePrintQuoteRecord(
  record: PrintQuoteRecord,
  ownerId: string
): PrintQuoteRecord {
  const now = new Date().toISOString();
  const validStatus: PrintQuoteStatus =
    record.status === 'processing' ||
    record.status === 'completed' ||
    record.status === 'cancelled'
      ? record.status
      : 'quoted';
  const roundingStep =
    record.roundingStepIdr === 500 || record.roundingStepIdr === 1000
      ? record.roundingStepIdr
      : 0;
  const manualDiscountType: ManualDiscountType =
    record.manualDiscountType === 'fixed' || record.manualDiscountType === 'percent'
      ? record.manualDiscountType
      : 'none';
  const grandTotalIdr = clampNonNeg(record.grandTotalIdr);
  const paymentStatus = normalizePaymentStatus(record.paymentStatus);
  const paidAmountIdr =
    paymentStatus === 'paid'
      ? grandTotalIdr
      : paymentStatus === 'unpaid'
        ? 0
        : Math.min(grandTotalIdr, clampNonNeg(record.paidAmountIdr));
  const remainingBalanceIdr = Math.max(0, grandTotalIdr - paidAmountIdr);

  return {
    id: sanitizeId(record.id),
    ownerId,
    quoteNumber: clampStr(record.quoteNumber, 40) || createQuoteNumber(),
    profileId: sanitizeId(record.profileId || 'profile_reguler'),
    profileName: clampStr(record.profileName, 80) || 'Harga Reguler',
    shopName: clampStr(record.shopName, 120),
    shopPhone: clampStr(record.shopPhone, 40),
    shopAddress: clampStr(record.shopAddress, 240),
    shopFooterNote: clampStr(record.shopFooterNote, 300),
    customerId: clampStr(record.customerId, 128),
    customerType: normalizeCustomerType(record.customerType),
    customerName: clampStr(record.customerName, 120) || 'Pelanggan Umum',
    customerPhone: clampStr(record.customerPhone, 40),
    notes: clampStr(record.notes, 400),
    status: validStatus,
    items: (record.items || []).slice(0, 30).map((it) => ({
      fileName: clampStr(it.fileName, 160) || 'Dokumen',
      fileType: normalizeFileType(it.fileType),
      paperName: clampStr(it.paperName, 100) || 'HVS A4',
      sideMode: it.sideMode === 'duplex' ? 'duplex' : 'simplex',
      printQualityLabel: clampStr(it.printQualityLabel, 60) || 'Standar',
      nupLayoutLabel: clampStr(it.nupLayoutLabel, 60) || 'Normal (1-in-1)',
      pageRangeLabel: clampStr(it.pageRangeLabel, 60) || 'Semua',
      bwPageRangeSummary: clampStr(it.bwPageRangeSummary, 160),
      colorPageRangeSummary: clampStr(it.colorPageRangeSummary, 160),
      copies: Math.max(1, clampNonNeg(it.copies, 9999)),
      selectedPagesCount: clampNonNeg(it.selectedPagesCount, 50000),
      totalPhysicalSheets: clampNonNeg(it.totalPhysicalSheets, 500000),
      tierCounts: {
        bw: clampNonNeg(it.tierCounts?.bw, 50000),
        color_low: clampNonNeg(it.tierCounts?.color_low, 50000),
        color_mid: clampNonNeg(it.tierCounts?.color_mid, 50000),
        color_high: clampNonNeg(it.tierCounts?.color_high, 50000),
      },
      coverLabel: clampStr(it.coverLabel, 100),
      finishingSummary: clampStr(it.finishingSummary, 220),
      cuttingSummary: clampStr(it.cuttingSummary, 220),
      editSummary: clampStr(it.editSummary, 220),
      ...(it.aiOperatorNote ? { aiOperatorNote: clampStr(it.aiOperatorNote, 300) } : {}),
      printSubtotalIdr: clampNonNeg(it.printSubtotalIdr),
      servicesSubtotalIdr: clampNonNeg(it.servicesSubtotalIdr),
      fileTotalIdr: clampNonNeg(it.fileTotalIdr),
    })),
    orderExtras: (record.orderExtras || []).slice(0, 20).map((ex) => ({
      label: clampStr(ex.label, 120) || 'Layanan Tambahan',
      quantity: Math.max(1, clampNonNeg(ex.quantity, 9999)),
      unitPriceIdr: clampNonNeg(ex.unitPriceIdr),
      subtotalIdr: clampNonNeg(ex.subtotalIdr),
    })),
    totalSheets: clampNonNeg(record.totalSheets, 1_000_000),
    printSubtotalIdr: clampNonNeg(record.printSubtotalIdr),
    servicesSubtotalIdr: clampNonNeg(record.servicesSubtotalIdr),
    orderExtrasSubtotalIdr: clampNonNeg(record.orderExtrasSubtotalIdr),
    wholesaleDiscountPct: clampFloat(record.wholesaleDiscountPct, 0, 90),
    wholesaleDiscountIdr: clampNonNeg(record.wholesaleDiscountIdr),
    expressEnabled: Boolean(record.expressEnabled),
    expressLabel: clampStr(record.expressLabel, 80),
    expressFeeIdr: clampNonNeg(record.expressFeeIdr),
    manualDiscountType,
    manualDiscountValue: clampNonNeg(record.manualDiscountValue),
    manualDiscountIdr: clampNonNeg(record.manualDiscountIdr),
    manualDiscountNote: clampStr(record.manualDiscountNote, 160),
    minOrderAdjustmentIdr: clampNonNeg(record.minOrderAdjustmentIdr),
    ppnEnabled: Boolean(record.ppnEnabled),
    ppnRatePct: clampFloat(record.ppnRatePct ?? 0, 0, 30),
    ppnAmountIdr: clampNonNeg(record.ppnAmountIdr),
    roundingStepIdr: roundingStep,
    roundingAdjustmentIdr: clampSigned(record.roundingAdjustmentIdr, -10000, 10000),
    grandTotalIdr,
    paymentStatus,
    paymentMethod: normalizePaymentMethod(record.paymentMethod),
    paidAmountIdr,
    remainingBalanceIdr,
    estimatedFinishAt: clampStr(record.estimatedFinishAt, 64),
    estimatedCogsIdr: clampNonNeg(record.estimatedCogsIdr),
    estimatedProfitIdr: clampSigned(record.estimatedProfitIdr, -1_000_000_000, 1_000_000_000),
    createdAt: clampStr(record.createdAt, 64) || now,
    updatedAt: now,
  };
}

export function createQuoteNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `QT-${y}${m}${d}-${suffix}`;
}

export function buildQuoteRecordFromCart(params: {
  ownerId: string;
  profile: PrintPriceProfile;
  calc: CalculatedCartResult;
  customerId?: string;
  customerType?: CustomerType;
  customerName: string;
  customerPhone: string;
  notes: string;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paidAmountIdr?: number;
  estimatedFinishAt?: string;
  quoteNumber?: string;
  aiOperatorNoteByFileId?: Record<string, string>;
}): PrintQuoteRecord {
  const {
    ownerId,
    profile,
    calc,
    customerId,
    customerType,
    customerName,
    customerPhone,
    notes,
    paymentStatus = 'unpaid',
    paymentMethod = 'cash',
    paidAmountIdr = 0,
    estimatedFinishAt = '',
    aiOperatorNoteByFileId,
  } = params;
  const now = new Date().toISOString();

  const items: PrintQuoteItemSummary[] = calc.files.map((f) => {
    const coverLine = f.serviceLines.find((s) => s.category === 'cover');
    const finLines = f.serviceLines.filter((s) => s.category === 'finishing');
    const cutLines = f.serviceLines.filter((s) => s.category === 'cutting');
    const editLines = f.serviceLines.filter((s) => s.category === 'edit');
    const aiNote = aiOperatorNoteByFileId?.[f.fileId]?.trim() || '';

    return {
      fileName: f.fileName,
      fileType: f.fileType,
      paperName: f.paperName,
      sideMode: f.effectiveSideMode,
      printQualityLabel: f.printQualityLabel,
      nupLayoutLabel: f.nupLayoutLabel,
      pageRangeLabel: f.pageRangeLabel,
      bwPageRangeSummary: f.bwPageRangeSummary,
      colorPageRangeSummary: f.colorPageRangeSummary,
      copies: f.copies,
      selectedPagesCount: f.selectedPagesCount,
      totalPhysicalSheets: f.totalPhysicalSheets,
      tierCounts: { ...f.sideTierCounts },
      coverLabel: coverLine ? coverLine.label : '',
      finishingSummary: finLines.map((l) => `${l.label} (${l.detail})`).join(', '),
      cuttingSummary: cutLines.map((l) => `${l.label} (${l.detail})`).join(', '),
      editSummary: editLines.map((l) => `${l.label} (${l.detail})`).join(', '),
      ...(aiNote ? { aiOperatorNote: aiNote } : {}),
      printSubtotalIdr: f.printSubtotalIdr,
      servicesSubtotalIdr: f.servicesSubtotalIdr,
      fileTotalIdr: f.fileTotalIdr,
    };
  });

  const resolvedPaid =
    paymentStatus === 'paid'
      ? calc.grandTotalIdr
      : paymentStatus === 'dp'
        ? Math.min(calc.grandTotalIdr, Math.max(0, Math.round(paidAmountIdr)))
        : 0;

  return sanitizePrintQuoteRecord(
    {
      id: `quote_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`,
      ownerId,
      quoteNumber: params.quoteNumber || createQuoteNumber(),
      profileId: profile.id,
      profileName: profile.name,
      shopName: profile.shopName,
      shopPhone: profile.shopPhone,
      shopAddress: profile.shopAddress,
      shopFooterNote: profile.shopFooterNote,
      customerId: customerId || '',
      customerType: customerType || 'umum',
      customerName: customerName.trim() || 'Pelanggan Umum',
      customerPhone: customerPhone.trim(),
      notes: notes.trim(),
      status: paymentStatus === 'paid' ? 'processing' : 'quoted',
      items,
      orderExtras: calc.orderExtras.map((e) => ({
        label: e.label,
        quantity: e.quantity,
        unitPriceIdr: e.unitPriceIdr,
        subtotalIdr: e.subtotalIdr,
      })),
      totalSheets: calc.totalPhysicalSheets,
      printSubtotalIdr: calc.printSubtotalIdr,
      servicesSubtotalIdr: calc.servicesSubtotalIdr,
      orderExtrasSubtotalIdr: calc.orderExtrasSubtotalIdr,
      wholesaleDiscountPct: calc.wholesaleDiscountPct,
      wholesaleDiscountIdr: calc.wholesaleDiscountIdr,
      expressEnabled: calc.expressEnabled,
      expressLabel: calc.expressLabel,
      expressFeeIdr: calc.expressFeeIdr,
      manualDiscountType: calc.manualDiscountType,
      manualDiscountValue: calc.manualDiscountValue,
      manualDiscountIdr: calc.manualDiscountIdr,
      manualDiscountNote: calc.manualDiscountNote,
      minOrderAdjustmentIdr: calc.minOrderAdjustmentIdr,
      ppnEnabled: calc.ppnEnabled,
      ppnRatePct: calc.ppnRatePct,
      ppnAmountIdr: calc.ppnAmountIdr,
      roundingStepIdr: calc.roundingStepIdr,
      roundingAdjustmentIdr: calc.roundingAdjustmentIdr,
      grandTotalIdr: calc.grandTotalIdr,
      paymentStatus,
      paymentMethod,
      paidAmountIdr: resolvedPaid,
      remainingBalanceIdr: Math.max(0, calc.grandTotalIdr - resolvedPaid),
      estimatedFinishAt,
      estimatedCogsIdr: calc.estimatedCogsIdr,
      estimatedProfitIdr: calc.estimatedProfitIdr,
      createdAt: now,
      updatedAt: now,
    },
    ownerId
  );
}

const seededUsersSession = new Set<string>();

export async function listPrintPriceProfiles(
  uid: string,
  maxStarterProfiles?: number | null
): Promise<PrintPriceProfile[]> {
  const path = `users/${uid}/printPriceProfiles`;
  try {
    const q = query(collection(db, path), limit(25));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const profiles = snap.docs.map((d) => d.data() as PrintPriceProfile);
      return profiles.sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    }

    // Seed starter profiles once for new users (respecting tier cap when specified)
    const allStarters = createStarterPrintProfiles(uid).map((p) =>
      sanitizePrintPriceProfile(p, uid)
    );
    const seedCap =
      typeof maxStarterProfiles === 'number' && maxStarterProfiles >= 1
        ? Math.min(allStarters.length, maxStarterProfiles)
        : allStarters.length;
    const starters = allStarters.slice(0, seedCap);
    if (starters.length > 0 && !starters.some((p) => p.isDefault)) {
      starters[0] = { ...starters[0], isDefault: true };
    }
    if (!seededUsersSession.has(uid)) {
      seededUsersSession.add(uid);
      const batch = writeBatch(db);
      for (const p of starters) {
        batch.set(doc(db, path, p.id), p);
      }
      await batch.commit();
    }
    return starters;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePrintPriceProfile(
  uid: string,
  profile: PrintPriceProfile
): Promise<PrintPriceProfile> {
  const clean = sanitizePrintPriceProfile(profile, uid);
  const path = `users/${uid}/printPriceProfiles/${clean.id}`;
  try {
    await setDoc(doc(db, path), clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setDefaultPrintPriceProfile(
  uid: string,
  allProfiles: PrintPriceProfile[],
  targetId: string
): Promise<PrintPriceProfile[]> {
  const path = `users/${uid}/printPriceProfiles`;
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    const updated = allProfiles.map((p) => {
      const next = sanitizePrintPriceProfile(
        { ...p, isDefault: p.id === targetId, updatedAt: now },
        uid
      );
      batch.set(doc(db, path, next.id), next);
      return next;
    });
    await batch.commit();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePrintPriceProfile(uid: string, profileId: string): Promise<void> {
  const safeId = sanitizeId(profileId);
  const path = `users/${uid}/printPriceProfiles/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// SHOP CONFIG (Logo, QRIS, Bank, Express, PPN, PIN Hash, COGS, Presets)
// ============================================================================

export async function getPrintShopConfig(uid: string): Promise<PrintShopConfig> {
  const path = `users/${uid}/printShopConfig/default`;
  try {
    const snap = await getDoc(doc(db, path));
    if (snap.exists()) {
      const data = snap.data() as PrintShopConfig;
      return {
        ...createDefaultShopConfig(uid),
        ...data,
        cogsConfig: {
          ...createDefaultCogsConfig(),
          ...(data.cogsConfig || {}),
        },
        packagePresets:
          Array.isArray(data.packagePresets) && data.packagePresets.length > 0
            ? data.packagePresets
            : createDefaultPackagePresets(),
      };
    }
    return createDefaultShopConfig(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePrintShopConfig(
  uid: string,
  config: PrintShopConfig
): Promise<PrintShopConfig> {
  const clean = sanitizePrintShopConfig(config, uid);
  const path = `users/${uid}/printShopConfig/default`;
  try {
    await setDoc(doc(db, path), clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// CUSTOMERS DIRECTORY
// ============================================================================

export async function listPrintCustomers(uid: string): Promise<PrintCustomer[]> {
  const path = `users/${uid}/printCustomers`;
  try {
    const q = query(
      collection(db, path),
      orderBy('updatedAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PrintCustomer);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePrintCustomer(
  uid: string,
  customer: PrintCustomer
): Promise<PrintCustomer> {
  const clean = sanitizePrintCustomer(customer, uid);
  const path = `users/${uid}/printCustomers/${clean.id}`;
  try {
    await setDoc(doc(db, path), clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePrintCustomer(uid: string, customerId: string): Promise<void> {
  const safeId = sanitizeId(customerId);
  const path = `users/${uid}/printCustomers/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCustomerFromQuote(params: {
  uid: string;
  existingCustomers: PrintCustomer[];
  customerId?: string;
  name: string;
  phone: string;
  customerType: CustomerType;
  profileId: string;
  orderTotalIdr: number;
}): Promise<PrintCustomer | null> {
  const cleanName = params.name.trim();
  const cleanPhone = params.phone.trim();
  if (!cleanName || cleanName.toLowerCase() === 'pelanggan umum') {
    return null;
  }

  const normalizedPhone = cleanPhone.replace(/\D/g, '');
  const existing =
    (params.customerId
      ? params.existingCustomers.find((c) => c.id === params.customerId)
      : undefined) ||
    (normalizedPhone.length >= 8
      ? params.existingCustomers.find(
          (c) => c.phone.replace(/\D/g, '') === normalizedPhone
        )
      : undefined) ||
    params.existingCustomers.find(
      (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );

  const now = new Date().toISOString();
  const nextRecord: PrintCustomer = existing
    ? {
        ...existing,
        name: cleanName,
        phone: cleanPhone || existing.phone,
        customerType: params.customerType || existing.customerType,
        defaultProfileId: existing.defaultProfileId || params.profileId,
        totalOrders: (existing.totalOrders || 0) + 1,
        totalSpentIdr: (existing.totalSpentIdr || 0) + Math.max(0, Math.round(params.orderTotalIdr)),
        lastOrderAt: now,
        updatedAt: now,
      }
    : {
        id: `cust_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`,
        ownerId: params.uid,
        name: cleanName,
        phone: cleanPhone,
        customerType: params.customerType || 'umum',
        defaultProfileId: params.profileId,
        notes: '',
        totalOrders: 1,
        totalSpentIdr: Math.max(0, Math.round(params.orderTotalIdr)),
        lastOrderAt: now,
        createdAt: now,
        updatedAt: now,
      };

  return savePrintCustomer(params.uid, nextRecord);
}

// ============================================================================
// QUOTES / ORDERS
// ============================================================================

export async function listPrintQuotes(uid: string): Promise<PrintQuoteRecord[]> {
  const path = `users/${uid}/printQuotes`;
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PrintQuoteRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePrintQuote(
  uid: string,
  quote: PrintQuoteRecord
): Promise<PrintQuoteRecord> {
  const clean = sanitizePrintQuoteRecord(quote, uid);
  const path = `users/${uid}/printQuotes/${clean.id}`;
  try {
    await setDoc(doc(db, path), clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePrintQuoteStatus(
  uid: string,
  quoteId: string,
  status: PrintQuoteStatus
): Promise<void> {
  const safeId = sanitizeId(quoteId);
  const path = `users/${uid}/printQuotes/${safeId}`;
  try {
    await updateDoc(doc(db, path), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePrintQuotePayment(
  uid: string,
  quoteId: string,
  payload: {
    paymentStatus: PaymentStatus;
    paymentMethod: PaymentMethod;
    paidAmountIdr: number;
    remainingBalanceIdr: number;
    estimatedFinishAt?: string;
    status?: PrintQuoteStatus;
    notes?: string;
  }
): Promise<void> {
  const safeId = sanitizeId(quoteId);
  const path = `users/${uid}/printQuotes/${safeId}`;
  const updateBody: Record<string, unknown> = {
    paymentStatus: normalizePaymentStatus(payload.paymentStatus),
    paymentMethod: normalizePaymentMethod(payload.paymentMethod),
    paidAmountIdr: clampNonNeg(payload.paidAmountIdr),
    remainingBalanceIdr: clampNonNeg(payload.remainingBalanceIdr),
    updatedAt: new Date().toISOString(),
  };
  if (typeof payload.estimatedFinishAt === 'string') {
    updateBody.estimatedFinishAt = clampStr(payload.estimatedFinishAt, 64);
  }
  if (payload.status) {
    updateBody.status = payload.status;
  }
  if (typeof payload.notes === 'string') {
    updateBody.notes = clampStr(payload.notes, 400);
  }
  try {
    await updateDoc(doc(db, path), updateBody);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePrintQuote(uid: string, quoteId: string): Promise<void> {
  const safeId = sanitizeId(quoteId);
  const path = `users/${uid}/printQuotes/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const OFFICE_CONVERSION_USAGE_DOC_ID = 'office_conversion';

export async function getPrintOfficeConversionUsage(
  uid: string
): Promise<PrintConversionUsageRecord> {
  const path = `users/${uid}/printUsage/${OFFICE_CONVERSION_USAGE_DOC_ID}`;
  const today = getLocalDateKey();
  const month = getLocalMonthKey();
  try {
    const snap = await getDoc(doc(db, path));
    if (snap.exists()) {
      const data = snap.data() as Partial<PrintConversionUsageRecord>;
      const storedDate = typeof data.dateKey === 'string' ? data.dateKey : today;
      const storedMonth = typeof data.monthKey === 'string' ? data.monthKey : month;
      return {
        uid,
        dateKey: storedDate,
        dailyCount: storedDate === today ? Math.max(0, Math.floor(Number(data.dailyCount) || 0)) : 0,
        monthKey: storedMonth,
        monthlyCount:
          storedMonth === month ? Math.max(0, Math.floor(Number(data.monthlyCount) || 0)) : 0,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
      };
    }
    return {
      uid,
      dateKey: today,
      dailyCount: 0,
      monthKey: month,
      monthlyCount: 0,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function recordPrintOfficeConversionUsage(
  uid: string,
  incrementBy = 1
): Promise<PrintConversionUsageRecord> {
  const path = `users/${uid}/printUsage/${OFFICE_CONVERSION_USAGE_DOC_ID}`;
  const today = getLocalDateKey();
  const month = getLocalMonthKey();
  const step = Math.max(1, Math.min(20, Math.floor(incrementBy)));
  try {
    const ref = doc(db, path);
    const snap = await getDoc(ref);
    const prev = snap.exists() ? (snap.data() as Partial<PrintConversionUsageRecord>) : null;
    const prevDate = typeof prev?.dateKey === 'string' ? prev.dateKey : '';
    const prevMonth = typeof prev?.monthKey === 'string' ? prev.monthKey : '';
    const prevDaily = prevDate === today ? Math.max(0, Math.floor(Number(prev?.dailyCount) || 0)) : 0;
    const prevMonthly =
      prevMonth === month ? Math.max(0, Math.floor(Number(prev?.monthlyCount) || 0)) : 0;

    // Never regress dateKey/monthKey if device clock is slightly behind stored record
    const effectiveDateKey = prevDate && prevDate > today ? prevDate : today;
    const effectiveMonthKey = prevMonth && prevMonth > month ? prevMonth : month;

    const next: PrintConversionUsageRecord = {
      uid,
      dateKey: effectiveDateKey,
      dailyCount: Math.min(1000, prevDaily + step),
      monthKey: effectiveMonthKey,
      monthlyCount: Math.min(10000, prevMonthly + step),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, next);
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
