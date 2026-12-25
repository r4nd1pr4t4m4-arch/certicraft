export type ColorTier = 'bw' | 'color_low' | 'color_mid' | 'color_high';

export type PrintSideMode = 'simplex' | 'duplex';

export type PrintQualityId = 'standard' | 'photo' | 'borderless';

export type NupLayoutId = '1up' | '2up' | '4up' | 'booklet';

export type RoundingStepIdr = 0 | 500 | 1000;

export type RoundingMode = 'ceil' | 'nearest';

export type WholesaleScope = 'cart_total' | 'per_file';

export type PrintQuoteStatus = 'quoted' | 'processing' | 'completed' | 'cancelled';

export type PrintFileType = 'pdf' | 'docx' | 'pptx' | 'image';

export type PaymentStatus = 'unpaid' | 'dp' | 'paid';

export type PaymentMethod = 'cash' | 'qris' | 'transfer';

export type CustomerType = 'umum' | 'mahasiswa' | 'reseller' | 'instansi';

export type ManualDiscountType = 'none' | 'fixed' | 'percent';

export type ThermalWidthMm = 58 | 80;

export type PrintUiMode = 'simple' | 'full' | 'custom';

export type PrintUiControlKey =
  | 'tab_pricing'
  | 'tab_history'
  | 'tab_customers'
  | 'tab_analytics'
  | 'header_owner_mode'
  | 'calc_profile_switcher'
  | 'calc_quick_presets'
  | 'calc_apply_all'
  | 'calc_page_inspector'
  | 'calc_ai_optimize'
  | 'calc_smart_split'
  | 'calc_preflight_warning'
  | 'calc_file_quality_nup'
  | 'calc_file_cover_finishing'
  | 'calc_file_cutting_edit'
  | 'calc_order_extras'
  | 'checkout_customer_fields'
  | 'checkout_express'
  | 'checkout_manual_discount'
  | 'checkout_ppn'
  | 'checkout_payment_tracking'
  | 'checkout_save_quote'
  | 'checkout_thermal_receipt'
  | 'checkout_nota_pdf'
  | 'checkout_spk_operator'
  | 'checkout_whatsapp'
  | 'history_payment_actions'
  | 'history_thermal_spk'
  | 'history_repeat_order'
  | 'settings_advanced_tabs'
  | 'analytics_export_buttons';

export type PrintUiVisibilityMap = Record<PrintUiControlKey, boolean>;

export interface PrintUiModeConfig {
  mode: PrintUiMode;
  lockUiModeWithPin: boolean;
  customVisibility: Partial<PrintUiVisibilityMap>;
}

export interface ColorTierRates {
  bw: number;
  color_low: number;
  color_mid: number;
  color_high: number;
}

export interface PaperTypeConfig {
  id: string;
  name: string;
  sizeLabel: string;
  simplex: ColorTierRates;
  duplex: ColorTierRates;
}

export interface PrintQualityOption {
  id: PrintQualityId;
  label: string;
  description: string;
  surchargeType: 'fixed_per_side' | 'percent';
  surchargeValue: number;
}

export interface NupLayoutOption {
  id: NupLayoutId;
  label: string;
  description: string;
  extraFeeType: 'per_side' | 'per_document';
  extraFeeIdr: number;
}

export interface CoverOptionConfig {
  id: string;
  name: string;
  priceIdr: number;
}

export interface FinishingOptionConfig {
  id: string;
  name: string;
  unit: 'per_document' | 'per_sheet';
  priceIdr: number;
}

export interface CuttingOptionConfig {
  id: string;
  name: string;
  unit: 'per_document' | 'per_sheet' | 'per_order';
  priceIdr: number;
}

export interface EditServiceOptionConfig {
  id: string;
  name: string;
  unit: 'per_file' | 'per_order';
  priceIdr: number;
}

export interface WholesaleTierConfig {
  id: string;
  minSheets: number;
  discountPct: number;
}

export interface ColorDetectionSettings {
  noiseThresholdPct: number;
  lowMaxPct: number;
  midMaxPct: number;
  rgbTolerance: number;
}

export interface PrintPriceProfile {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  isDefault: boolean;
  shopName: string;
  shopPhone: string;
  shopAddress: string;
  shopFooterNote: string;
  minOrderIdr: number;
  roundingStepIdr: RoundingStepIdr;
  roundingMode: RoundingMode;
  wholesaleScope: WholesaleScope;
  paperTypes: PaperTypeConfig[];
  printQualityOptions: PrintQualityOption[];
  nupOptions: NupLayoutOption[];
  coverOptions: CoverOptionConfig[];
  finishingOptions: FinishingOptionConfig[];
  cuttingOptions: CuttingOptionConfig[];
  editServiceOptions: EditServiceOptionConfig[];
  wholesaleTiers: WholesaleTierConfig[];
  colorSettings: ColorDetectionSettings;
  createdAt: string;
  updatedAt: string;
}

export interface PrintCogsConfig {
  paperCostPerSheetIdr: number;
  inkCostBwIdr: number;
  inkCostLowIdr: number;
  inkCostMidIdr: number;
  inkCostHighIdr: number;
  serviceCostRatioPct: number;
}

export interface PrintPackagePreset {
  id: string;
  name: string;
  description: string;
  paperKeyword: string; // e.g., 'HVS 80gsm A4', 'Art Paper', 'F4'
  sideMode: PrintSideMode;
  printQualityId: PrintQualityId;
  nupLayoutId: NupLayoutId;
  coverOptionId: string;
  finishingIds: string[];
}

export interface PrintShopConfig {
  id: string;
  ownerId: string;
  shopLogoDataUrl: string;
  shopQrisDataUrl: string;
  shopBankName: string;
  shopBankAccount: string;
  shopBankHolder: string;
  defaultThermalWidthMm: ThermalWidthMm;
  expressFeeType: 'percent' | 'fixed';
  expressFeeValue: number;
  expressLabel: string;
  ppnRatePct: number;
  ownerPinHash: string;
  ownerPinSalt: string;
  cogsConfig: PrintCogsConfig;
  packagePresets: PrintPackagePreset[];
  uiModeConfig?: PrintUiModeConfig;
  createdAt: string;
  updatedAt: string;
}

export interface PrintCustomer {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  customerType: CustomerType;
  defaultProfileId: string;
  notes: string;
  totalOrders: number;
  totalSpentIdr: number;
  lastOrderAt: string;
  createdAt: string;
  updatedAt: string;
}

export type DocxPaperOverride =
  | 'auto'
  | 'a4'
  | 'f4'
  | 'letter'
  | 'legal'
  | 'a5'
  | 'a3';

export type DocxAccuracyLevel = 'high' | 'good' | 'verify';

export type DocxPaginationMethod =
  | 'paper_height_slice'
  | 'word_breaks'
  | 'xml_fallback';

export interface DocxMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocxDiagnostics {
  detectedPaperName: string;
  appliedPaperName: string;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  marginsMm: DocxMarginsMm;
  wordReportedPages: number | null;
  detectedPages: number;
  hasWordRenderedBreaks: boolean;
  explicitBreakCount: number;
  paginationMethod: DocxPaginationMethod;
  accuracyLevel: DocxAccuracyLevel;
  accuracySummary: string;
  usedFonts: string[];
  missingFonts: string[];
  sourceApplication: string;
}

export interface MixedPaperVariant {
  paperLabel: string;
  sizeMmLabel: string;
  orientation: 'Portrait' | 'Landscape';
  pageNumbers: number[];
}

export interface MixedPaperPreflight {
  hasMixedSizes: boolean;
  hasMixedOrientation: boolean;
  dominantPaperName: string;
  dominantSizeMm: string;
  variants: MixedPaperVariant[];
  warningMessage: string;
}

export interface AnalyzedPage {
  pageNumber: number;
  detectedColorPct: number;
  inkDensityPct: number;
  detectedTier: ColorTier;
  manualTierOverride: ColorTier | null;
  included: boolean;
  thumbnailDataUrl: string;
  previewDataUrl: string;
  widthPx: number;
  heightPx: number;
  paperName?: string;
  widthMm?: number;
  heightMm?: number;
  orientation?: 'Portrait' | 'Landscape';
}

export interface CartServiceSelection {
  optionId: string;
  quantity: number;
}

export interface AiColorSuggestion {
  pageNumber: number;
  currentTier: ColorTier;
  suggestedTier: ColorTier;
  reason: string;
  isFalsePositive: boolean;
}

export type AiPreflightSeverity = 'info' | 'warning' | 'critical';

export interface AiPreflightIssue {
  pageNumber: number | null;
  category: 'blank_page' | 'low_resolution' | 'skew_orientation' | 'tight_margin' | 'scan_shadow' | 'other';
  severity: AiPreflightSeverity;
  title: string;
  detail: string;
}

export interface AiPrintRecommendation {
  paperTypeId: string | null;
  paperLabel: string | null;
  sideMode: PrintSideMode | null;
  printQualityId: PrintQualityId | null;
  nupLayoutId: NupLayoutId | null;
  coverOptionId: string | null;
  coverLabel: string | null;
  finishingIds: string[];
  finishingLabels: string[];
  rationale: string;
}

export interface AiDocumentAnalysis {
  analyzedAt: string;
  model: string;
  sampledPageNumbers: number[];
  totalPages: number;
  documentTypeLabel: string;
  documentSummary: string;
  colorSuggestions: AiColorSuggestion[];
  blankPageNumbers: number[];
  preflightIssues: AiPreflightIssue[];
  printRecommendation: AiPrintRecommendation;
  spkOperatorNote: string;
}

export interface AiAppliedSnapshot {
  pages: Array<{
    pageNumber: number;
    manualTierOverride: ColorTier | null;
    included: boolean;
  }>;
  paperTypeId: string;
  sideMode: PrintSideMode;
  printQualityId: PrintQualityId;
  nupLayoutId: NupLayoutId;
  coverOptionId: string;
  finishingIds: string[];
  aiOperatorNote?: string;
}

export interface AiAppliedFlags {
  colorPageNumbers: number[];
  blankPageNumbers: number[];
  printRecommendationApplied: boolean;
  spkNoteApplied: boolean;
}

export interface CartFileItem {
  id: string;
  fileName: string;
  fileType: PrintFileType;
  fileSizeBytes: number;
  isEstimatedLayout: boolean;
  analysisNote?: string;
  conversionSource?: 'direct_pdf' | 'google_drive_pdf' | 'image_pdf';
  convertedPdfBlob?: Blob;
  convertedPdfName?: string;
  sourcePdfBytes?: Uint8Array;
  detectedPaperName?: string;
  detectedPaperSizeMm?: string;
  preflight?: MixedPaperPreflight;
  driveTempFileId?: string;
  sourceFile?: File;
  docxPaperOverride?: DocxPaperOverride;
  docxDiagnostics?: DocxDiagnostics;
  pages: AnalyzedPage[];
  paperTypeId: string;
  sideMode: PrintSideMode;
  printQualityId: PrintQualityId;
  nupLayoutId: NupLayoutId;
  pageRangeInput: string;
  copies: number;
  coverOptionId: string;
  finishingIds: string[];
  cuttingSelections: CartServiceSelection[];
  editSelections: CartServiceSelection[];
  aiAnalysis?: AiDocumentAnalysis;
  aiAppliedSnapshot?: AiAppliedSnapshot;
  aiAppliedFlags?: AiAppliedFlags;
  aiOperatorNote?: string;
}

export interface CartOrderExtra {
  id: string;
  kind: 'cutting' | 'edit' | 'custom_edit';
  optionId?: string;
  label: string;
  unitPriceIdr: number;
  quantity: number;
}

export interface OrderModifiersInput {
  expressEnabled: boolean;
  expressFeeType: 'percent' | 'fixed';
  expressFeeValue: number;
  expressLabel: string;
  manualDiscountType: ManualDiscountType;
  manualDiscountValue: number;
  manualDiscountNote: string;
  ppnEnabled: boolean;
  ppnRatePct: number;
}

export interface ColorTierBreakdown {
  bw: number;
  color_low: number;
  color_mid: number;
  color_high: number;
}

export interface CalculatedServiceLine {
  id: string;
  category: 'cover' | 'finishing' | 'cutting' | 'edit';
  label: string;
  detail: string;
  amountIdr: number;
}

export interface CalculatedFileResult {
  fileId: string;
  fileName: string;
  fileType: PrintFileType;
  paperName: string;
  effectiveSideMode: PrintSideMode;
  printQualityLabel: string;
  nupLayoutLabel: string;
  pageRangeLabel: string;
  pageRangeError: string | null;
  copies: number;
  totalDocumentPages: number;
  selectedPagesCount: number;
  printSidesPerCopy: number;
  physicalSheetsPerCopy: number;
  totalPhysicalSheets: number;
  pageTierCounts: ColorTierBreakdown;
  sideTierCounts: ColorTierBreakdown;
  bwPageNumbers: number[];
  colorPageNumbers: number[];
  bwPageRangeSummary: string;
  colorPageRangeSummary: string;
  basePrintCostPerCopyIdr: number;
  qualitySurchargePerCopyIdr: number;
  nupExtraFeePerCopyIdr: number;
  printSubtotalIdr: number;
  wholesaleDiscountPct: number;
  wholesaleDiscountIdr: number;
  serviceLines: CalculatedServiceLine[];
  servicesSubtotalIdr: number;
  fileTotalIdr: number;
  estimatedCogsIdr: number;
}

export interface CalculatedOrderExtraLine {
  id: string;
  kind: 'cutting' | 'edit' | 'custom_edit';
  label: string;
  unitPriceIdr: number;
  quantity: number;
  subtotalIdr: number;
}

export interface CalculatedCartResult {
  files: CalculatedFileResult[];
  orderExtras: CalculatedOrderExtraLine[];
  totalFiles: number;
  totalSelectedPages: number;
  totalPhysicalSheets: number;
  printSubtotalIdr: number;
  servicesSubtotalIdr: number;
  orderExtrasSubtotalIdr: number;
  wholesaleDiscountPct: number;
  wholesaleDiscountIdr: number;
  subtotalAfterDiscountIdr: number;
  expressEnabled: boolean;
  expressLabel: string;
  expressFeeIdr: number;
  manualDiscountType: ManualDiscountType;
  manualDiscountValue: number;
  manualDiscountIdr: number;
  manualDiscountNote: string;
  minOrderIdr: number;
  minOrderAdjustmentIdr: number;
  subtotalBeforeTaxIdr: number;
  ppnEnabled: boolean;
  ppnRatePct: number;
  ppnAmountIdr: number;
  subtotalAfterMinOrderIdr: number;
  roundingStepIdr: RoundingStepIdr;
  roundingMode: RoundingMode;
  roundingAdjustmentIdr: number;
  grandTotalIdr: number;
  estimatedCogsIdr: number;
  estimatedProfitIdr: number;
  estimatedMarginPct: number;
}

export interface PrintQuoteItemSummary {
  fileName: string;
  fileType: PrintFileType;
  paperName: string;
  sideMode: PrintSideMode;
  printQualityLabel: string;
  nupLayoutLabel: string;
  pageRangeLabel: string;
  bwPageRangeSummary?: string;
  colorPageRangeSummary?: string;
  copies: number;
  selectedPagesCount: number;
  totalPhysicalSheets: number;
  tierCounts: ColorTierBreakdown;
  coverLabel: string;
  finishingSummary: string;
  cuttingSummary: string;
  editSummary: string;
  aiOperatorNote?: string;
  printSubtotalIdr: number;
  servicesSubtotalIdr: number;
  fileTotalIdr: number;
}

export interface PrintQuoteExtraSummary {
  label: string;
  quantity: number;
  unitPriceIdr: number;
  subtotalIdr: number;
}

export interface PrintQuoteRecord {
  id: string;
  ownerId: string;
  quoteNumber: string;
  profileId: string;
  profileName: string;
  shopName: string;
  shopPhone: string;
  shopAddress: string;
  shopFooterNote: string;
  customerId?: string;
  customerType?: CustomerType;
  customerName: string;
  customerPhone: string;
  notes: string;
  status: PrintQuoteStatus;
  items: PrintQuoteItemSummary[];
  orderExtras: PrintQuoteExtraSummary[];
  totalSheets: number;
  printSubtotalIdr: number;
  servicesSubtotalIdr: number;
  orderExtrasSubtotalIdr: number;
  wholesaleDiscountPct: number;
  wholesaleDiscountIdr: number;
  expressEnabled?: boolean;
  expressLabel?: string;
  expressFeeIdr?: number;
  manualDiscountType?: ManualDiscountType;
  manualDiscountValue?: number;
  manualDiscountIdr?: number;
  manualDiscountNote?: string;
  minOrderAdjustmentIdr: number;
  ppnEnabled?: boolean;
  ppnRatePct?: number;
  ppnAmountIdr?: number;
  roundingStepIdr: RoundingStepIdr;
  roundingAdjustmentIdr: number;
  grandTotalIdr: number;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paidAmountIdr?: number;
  remainingBalanceIdr?: number;
  estimatedFinishAt?: string;
  estimatedCogsIdr?: number;
  estimatedProfitIdr?: number;
  createdAt: string;
  updatedAt: string;
}

export const COLOR_TIER_META: Record<
  ColorTier,
  { label: string; shortLabel: string; rangeLabel: string; representativePct: number }
> = {
  bw: {
    label: '100% Hitam Putih',
    shortLabel: 'BW',
    rangeLabel: '< 1% warna',
    representativePct: 0,
  },
  color_low: {
    label: 'Warna ≤ 30%',
    shortLabel: '≤30%',
    rangeLabel: '1% – 30%',
    representativePct: 18,
  },
  color_mid: {
    label: 'Warna ≤ 60%',
    shortLabel: '≤60%',
    rangeLabel: '31% – 60%',
    representativePct: 45,
  },
  color_high: {
    label: 'Warna > 60%',
    shortLabel: '>60%',
    rangeLabel: '61% – 100%',
    representativePct: 82,
  },
};

export const QUOTE_STATUS_META: Record<
  PrintQuoteStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  quoted: {
    label: 'Penawaran',
    dotClass: 'bg-sky-500',
    textClass: 'text-sky-700 dark:text-sky-400',
  },
  processing: {
    label: 'Diproses',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  completed: {
    label: 'Selesai',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  cancelled: {
    label: 'Dibatalkan',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; textClass: string }
> = {
  unpaid: {
    label: 'Belum Bayar',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
  dp: {
    label: 'DP / Uang Muka',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  paid: {
    label: 'Lunas',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
};

export const PAYMENT_METHOD_META: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer Bank',
};

export const CUSTOMER_TYPE_META: Record<CustomerType, string> = {
  umum: 'Umum',
  mahasiswa: 'Mahasiswa / Pelajar',
  reseller: 'Reseller / Mitra',
  instansi: 'Instansi / Kantor',
};
