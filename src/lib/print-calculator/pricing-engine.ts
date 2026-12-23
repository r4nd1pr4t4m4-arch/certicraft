import { formatCompactPageRanges } from './pdf-splitter';
import {
  COLOR_TIER_META,
  type AnalyzedPage,
  type CalculatedCartResult,
  type CalculatedFileResult,
  type CalculatedOrderExtraLine,
  type CalculatedServiceLine,
  type CartFileItem,
  type CartOrderExtra,
  type ColorDetectionSettings,
  type ColorTier,
  type ColorTierBreakdown,
  type OrderModifiersInput,
  type PrintCogsConfig,
  type PrintPriceProfile,
  type PrintSideMode,
  type RoundingMode,
  type RoundingStepIdr,
} from './types';

export const PERMANENT_BW_COLOR_THRESHOLD_PCT = 1;

export function classifyColorCoverage(
  colorPct: number,
  settings: ColorDetectionSettings
): ColorTier {
  const safePct = Number.isFinite(colorPct) ? Math.max(0, Math.min(100, colorPct)) : 0;
  // Permanent rule for PDF, DOCX, PPTX & Image: any page with < 1% color coverage is Hitam Putih (BW)
  if (safePct < PERMANENT_BW_COLOR_THRESHOLD_PCT) return 'bw';
  if (safePct <= settings.lowMaxPct) return 'color_low';
  if (safePct <= settings.midMaxPct) return 'color_mid';
  return 'color_high';
}

export function getEffectivePageTier(
  page: AnalyzedPage,
  settings: ColorDetectionSettings
): ColorTier {
  return page.manualTierOverride ?? classifyColorCoverage(page.detectedColorPct, settings);
}

export function getEffectivePageColorPct(
  page: AnalyzedPage,
  settings: ColorDetectionSettings
): number {
  if (page.manualTierOverride) {
    return COLOR_TIER_META[page.manualTierOverride].representativePct;
  }
  return page.detectedColorPct;
}

export interface ParsedPageRange {
  pages: number[];
  error: string | null;
  label: string;
}

export function parsePageRange(input: string, totalPages: number): ParsedPageRange {
  const trimmed = input.trim().toLowerCase();
  if (totalPages <= 0) {
    return { pages: [], error: null, label: '0 hal.' };
  }
  if (!trimmed || trimmed === 'all' || trimmed === 'semua') {
    const all = Array.from({ length: totalPages }, (_, i) => i + 1);
    return { pages: all, error: null, label: `Semua (1-${totalPages})` };
  }
  if (trimmed === 'ganjil' || trimmed === 'odd') {
    const odd: number[] = [];
    for (let i = 1; i <= totalPages; i += 2) odd.push(i);
    return { pages: odd, error: null, label: `Ganjil (${odd.length} hal.)` };
  }
  if (trimmed === 'genap' || trimmed === 'even') {
    const even: number[] = [];
    for (let i = 2; i <= totalPages; i += 2) even.push(i);
    if (even.length === 0) {
      return { pages: [], error: 'Tidak ada halaman genap pada dokumen ini.', label: 'Genap (0)' };
    }
    return { pages: even, error: null, label: `Genap (${even.length} hal.)` };
  }

  const tokens = trimmed.split(',').map((t) => t.trim()).filter(Boolean);
  const pageSet = new Set<number>();

  for (const token of tokens) {
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return {
          pages: [],
          error: `Rentang "${token}" di luar batas halaman (1–${totalPages}).`,
          label: input.trim(),
        };
      }
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      for (let p = lo; p <= hi; p += 1) pageSet.add(p);
      continue;
    }

    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const p = Number(singleMatch[1]);
      if (p < 1 || p > totalPages) {
        return {
          pages: [],
          error: `Halaman ${p} di luar batas dokumen (1–${totalPages}).`,
          label: input.trim(),
        };
      }
      pageSet.add(p);
      continue;
    }

    return {
      pages: [],
      error: `Format "${token}" tidak valid. Contoh: 1-5, 8, 12-15 atau "ganjil".`,
      label: input.trim(),
    };
  }

  const sorted = Array.from(pageSet).sort((a, b) => a - b);
  return {
    pages: sorted,
    error: null,
    label: input.trim(),
  };
}

export function findApplicableWholesaleDiscountPct(
  sheets: number,
  profile: PrintPriceProfile
): number {
  if (sheets <= 0 || profile.wholesaleTiers.length === 0) return 0;
  let best = 0;
  for (const tier of profile.wholesaleTiers) {
    if (sheets >= tier.minSheets && tier.discountPct > best) {
      best = tier.discountPct;
    }
  }
  return Math.max(0, Math.min(90, best));
}

export function applyPriceRounding(
  amountIdr: number,
  stepIdr: RoundingStepIdr,
  mode: RoundingMode
): { roundedIdr: number; adjustmentIdr: number } {
  if (amountIdr <= 0 || stepIdr <= 0) {
    return { roundedIdr: Math.max(0, Math.round(amountIdr)), adjustmentIdr: 0 };
  }
  const roundedIdr =
    mode === 'ceil'
      ? Math.ceil(amountIdr / stepIdr) * stepIdr
      : Math.round(amountIdr / stepIdr) * stepIdr;
  return {
    roundedIdr,
    adjustmentIdr: roundedIdr - amountIdr,
  };
}

function emptyBreakdown(): ColorTierBreakdown {
  return { bw: 0, color_low: 0, color_mid: 0, color_high: 0 };
}

export function calculateCartPricing(
  items: CartFileItem[],
  orderExtras: CartOrderExtra[],
  profile: PrintPriceProfile,
  modifiers?: OrderModifiersInput,
  cogsConfig?: PrintCogsConfig
): CalculatedCartResult {
  const defaultPaper = profile.paperTypes[0];
  const defaultQuality = profile.printQualityOptions[0];
  const defaultNup = profile.nupOptions[0];

  const cogs: PrintCogsConfig = cogsConfig ?? {
    paperCostPerSheetIdr: 100,
    inkCostBwIdr: 45,
    inkCostLowIdr: 180,
    inkCostMidIdr: 380,
    inkCostHighIdr: 700,
    serviceCostRatioPct: 35,
  };

  const preliminaryFiles: CalculatedFileResult[] = items.map((item) => {
    const paper =
      profile.paperTypes.find((p) => p.id === item.paperTypeId) ?? defaultPaper;
    const quality =
      profile.printQualityOptions.find((q) => q.id === item.printQualityId) ??
      defaultQuality;
    const nup =
      profile.nupOptions.find((n) => n.id === item.nupLayoutId) ?? defaultNup;

    const effectiveSideMode: PrintSideMode =
      item.nupLayoutId === 'booklet' ? 'duplex' : item.sideMode;
    const copies = Math.max(1, Math.min(9999, Math.floor(item.copies || 1)));

    const parsedRange = parsePageRange(item.pageRangeInput, item.pages.length);
    const rangeSet = new Set(parsedRange.pages);
    const activePages = parsedRange.error
      ? []
      : item.pages.filter((p) => p.included && rangeSet.has(p.pageNumber));

    const pageTierCounts = emptyBreakdown();
    const bwPageNumbers: number[] = [];
    const colorPageNumbers: number[] = [];

    for (const p of activePages) {
      const tier = getEffectivePageTier(p, profile.colorSettings);
      pageTierCounts[tier] += 1;
      if (tier === 'bw') {
        bwPageNumbers.push(p.pageNumber);
      } else {
        colorPageNumbers.push(p.pageNumber);
      }
    }

    const pagesPerSide =
      item.nupLayoutId === '4up'
        ? 4
        : item.nupLayoutId === '2up' || item.nupLayoutId === 'booklet'
          ? 2
          : 1;

    const sideTierCounts = emptyBreakdown();
    if (activePages.length > 0) {
      if (pagesPerSide === 1) {
        sideTierCounts.bw = pageTierCounts.bw;
        sideTierCounts.color_low = pageTierCounts.color_low;
        sideTierCounts.color_mid = pageTierCounts.color_mid;
        sideTierCounts.color_high = pageTierCounts.color_high;
      } else {
        for (let i = 0; i < activePages.length; i += pagesPerSide) {
          const chunk = activePages.slice(i, i + pagesPerSide);
          const sumColorPct = chunk.reduce(
            (acc, pg) => acc + getEffectivePageColorPct(pg, profile.colorSettings),
            0
          );
          const avgColorPct = sumColorPct / pagesPerSide;
          const combinedTier = classifyColorCoverage(avgColorPct, profile.colorSettings);
          sideTierCounts[combinedTier] += 1;
        }
      }
    }

    const printSidesPerCopy =
      sideTierCounts.bw +
      sideTierCounts.color_low +
      sideTierCounts.color_mid +
      sideTierCounts.color_high;

    let physicalSheetsPerCopy = 0;
    if (activePages.length > 0) {
      if (item.nupLayoutId === 'booklet') {
        physicalSheetsPerCopy = Math.ceil(activePages.length / 4);
      } else if (effectiveSideMode === 'duplex') {
        physicalSheetsPerCopy = Math.ceil(printSidesPerCopy / 2);
      } else {
        physicalSheetsPerCopy = printSidesPerCopy;
      }
    }
    const totalPhysicalSheets = physicalSheetsPerCopy * copies;

    const rateTable = paper
      ? effectiveSideMode === 'duplex'
        ? paper.duplex
        : paper.simplex
      : { bw: 0, color_low: 0, color_mid: 0, color_high: 0 };

    const basePrintCostPerCopyIdr =
      sideTierCounts.bw * rateTable.bw +
      sideTierCounts.color_low * rateTable.color_low +
      sideTierCounts.color_mid * rateTable.color_mid +
      sideTierCounts.color_high * rateTable.color_high;

    let qualitySurchargePerCopyIdr = 0;
    if (quality && printSidesPerCopy > 0) {
      if (quality.surchargeType === 'fixed_per_side') {
        qualitySurchargePerCopyIdr = Math.round(quality.surchargeValue * printSidesPerCopy);
      } else {
        qualitySurchargePerCopyIdr = Math.round(
          basePrintCostPerCopyIdr * (quality.surchargeValue / 100)
        );
      }
    }

    let nupExtraFeePerCopyIdr = 0;
    if (nup && printSidesPerCopy > 0 && nup.extraFeeIdr > 0) {
      nupExtraFeePerCopyIdr =
        nup.extraFeeType === 'per_side'
          ? Math.round(nup.extraFeeIdr * printSidesPerCopy)
          : Math.round(nup.extraFeeIdr);
    }

    const printSubtotalIdr =
      (basePrintCostPerCopyIdr + qualitySurchargePerCopyIdr + nupExtraFeePerCopyIdr) *
      copies;

    // Services: Cover, Finishing, Cutting, Edit
    const serviceLines: CalculatedServiceLine[] = [];

    const cover = profile.coverOptions.find((c) => c.id === item.coverOptionId);
    if (cover && cover.priceIdr > 0) {
      serviceLines.push({
        id: `cover_${cover.id}`,
        category: 'cover',
        label: cover.name,
        detail: `${copies} rangkap`,
        amountIdr: cover.priceIdr * copies,
      });
    }

    for (const finId of item.finishingIds) {
      const fin = profile.finishingOptions.find((f) => f.id === finId);
      if (!fin) continue;
      const units = fin.unit === 'per_sheet' ? totalPhysicalSheets : copies;
      const unitText = fin.unit === 'per_sheet' ? `${units} lbr` : `${units} dok`;
      serviceLines.push({
        id: `fin_${fin.id}`,
        category: 'finishing',
        label: fin.name,
        detail: unitText,
        amountIdr: fin.priceIdr * units,
      });
    }

    for (const sel of item.cuttingSelections) {
      const cut = profile.cuttingOptions.find((c) => c.id === sel.optionId);
      const qty = Math.max(1, Math.floor(sel.quantity || 1));
      if (!cut) continue;
      let units = qty;
      let detail = `${qty}×`;
      if (cut.unit === 'per_document') {
        units = qty * copies;
        detail = `${units} dok`;
      } else if (cut.unit === 'per_sheet') {
        units = totalPhysicalSheets * qty;
        detail = `${units} lbr`;
      } else {
        units = qty;
        detail = `${qty} paket`;
      }
      serviceLines.push({
        id: `cut_${cut.id}`,
        category: 'cutting',
        label: cut.name,
        detail,
        amountIdr: cut.priceIdr * units,
      });
    }

    for (const sel of item.editSelections) {
      const ed = profile.editServiceOptions.find((e) => e.id === sel.optionId);
      const qty = Math.max(1, Math.floor(sel.quantity || 1));
      if (!ed) continue;
      serviceLines.push({
        id: `edit_${ed.id}`,
        category: 'edit',
        label: ed.name,
        detail: `${qty}×`,
        amountIdr: ed.priceIdr * qty,
      });
    }

    const servicesSubtotalIdr = serviceLines.reduce((acc, s) => acc + s.amountIdr, 0);

    // Estimated COGS (HPP): paper sheets + ink per side tier + service cost ratio
    const inkCogsPerCopy =
      sideTierCounts.bw * cogs.inkCostBwIdr +
      sideTierCounts.color_low * cogs.inkCostLowIdr +
      sideTierCounts.color_mid * cogs.inkCostMidIdr +
      sideTierCounts.color_high * cogs.inkCostHighIdr;
    const paperCogsTotal = totalPhysicalSheets * cogs.paperCostPerSheetIdr;
    const serviceCogsTotal = Math.round(
      servicesSubtotalIdr * (Math.max(0, Math.min(100, cogs.serviceCostRatioPct)) / 100)
    );
    const estimatedCogsIdr = Math.max(
      0,
      Math.round(paperCogsTotal + inkCogsPerCopy * copies + serviceCogsTotal)
    );

    return {
      fileId: item.id,
      fileName: item.fileName,
      fileType: item.fileType,
      paperName: paper ? `${paper.name} (${paper.sizeLabel})` : 'Standar',
      effectiveSideMode,
      printQualityLabel: quality?.label ?? 'Standar',
      nupLayoutLabel: nup?.label ?? 'Normal (1-in-1)',
      pageRangeLabel: parsedRange.label,
      pageRangeError: parsedRange.error,
      copies,
      totalDocumentPages: item.pages.length,
      selectedPagesCount: activePages.length,
      printSidesPerCopy,
      physicalSheetsPerCopy,
      totalPhysicalSheets,
      pageTierCounts,
      sideTierCounts,
      bwPageNumbers,
      colorPageNumbers,
      bwPageRangeSummary: formatCompactPageRanges(bwPageNumbers),
      colorPageRangeSummary: formatCompactPageRanges(colorPageNumbers),
      basePrintCostPerCopyIdr,
      qualitySurchargePerCopyIdr,
      nupExtraFeePerCopyIdr,
      printSubtotalIdr,
      wholesaleDiscountPct: 0,
      wholesaleDiscountIdr: 0,
      serviceLines,
      servicesSubtotalIdr,
      fileTotalIdr: printSubtotalIdr + servicesSubtotalIdr,
      estimatedCogsIdr,
    };
  });

  const totalPhysicalSheets = preliminaryFiles.reduce(
    (acc, f) => acc + f.totalPhysicalSheets,
    0
  );
  const totalSelectedPages = preliminaryFiles.reduce(
    (acc, f) => acc + f.selectedPagesCount * f.copies,
    0
  );
  const printSubtotalIdr = preliminaryFiles.reduce(
    (acc, f) => acc + f.printSubtotalIdr,
    0
  );
  const servicesSubtotalIdr = preliminaryFiles.reduce(
    (acc, f) => acc + f.servicesSubtotalIdr,
    0
  );

  // Wholesale discount calculation
  let wholesaleDiscountPct = 0;
  let wholesaleDiscountIdr = 0;

  if (profile.wholesaleScope === 'per_file') {
    for (const f of preliminaryFiles) {
      const pct = findApplicableWholesaleDiscountPct(f.totalPhysicalSheets, profile);
      const disc = Math.round(f.printSubtotalIdr * (pct / 100));
      f.wholesaleDiscountPct = pct;
      f.wholesaleDiscountIdr = disc;
      f.fileTotalIdr = f.printSubtotalIdr - disc + f.servicesSubtotalIdr;
      wholesaleDiscountIdr += disc;
    }
    wholesaleDiscountPct =
      printSubtotalIdr > 0
        ? Math.round((wholesaleDiscountIdr / printSubtotalIdr) * 1000) / 10
        : 0;
  } else {
    wholesaleDiscountPct = findApplicableWholesaleDiscountPct(totalPhysicalSheets, profile);
    wholesaleDiscountIdr = Math.round(printSubtotalIdr * (wholesaleDiscountPct / 100));
    for (const f of preliminaryFiles) {
      f.wholesaleDiscountPct = wholesaleDiscountPct;
      f.wholesaleDiscountIdr = Math.round(f.printSubtotalIdr * (wholesaleDiscountPct / 100));
      f.fileTotalIdr = f.printSubtotalIdr - f.wholesaleDiscountIdr + f.servicesSubtotalIdr;
    }
  }

  const calculatedOrderExtras: CalculatedOrderExtraLine[] = orderExtras.map((ex) => {
    const qty = Math.max(1, Math.floor(ex.quantity || 1));
    const unitPrice = Math.max(0, Math.round(ex.unitPriceIdr || 0));
    return {
      id: ex.id,
      kind: ex.kind,
      label: ex.label,
      unitPriceIdr: unitPrice,
      quantity: qty,
      subtotalIdr: unitPrice * qty,
    };
  });

  const orderExtrasSubtotalIdr = calculatedOrderExtras.reduce(
    (acc, ex) => acc + ex.subtotalIdr,
    0
  );

  const subtotalAfterDiscountIdr = Math.max(
    0,
    printSubtotalIdr - wholesaleDiscountIdr + servicesSubtotalIdr + orderExtrasSubtotalIdr
  );

  // Express / Urgent fee
  const expressEnabled = Boolean(modifiers?.expressEnabled) && subtotalAfterDiscountIdr > 0;
  const expressLabel = (modifiers?.expressLabel || 'Cetak Express / Kilat').trim();
  let expressFeeIdr = 0;
  if (expressEnabled && modifiers) {
    if (modifiers.expressFeeType === 'percent') {
      const pct = Math.max(0, Math.min(300, modifiers.expressFeeValue || 0));
      expressFeeIdr = Math.round(subtotalAfterDiscountIdr * (pct / 100));
    } else {
      expressFeeIdr = Math.max(0, Math.round(modifiers.expressFeeValue || 0));
    }
  }

  const subtotalWithExpress = subtotalAfterDiscountIdr + expressFeeIdr;

  // Manual cashier discount
  const manualDiscountType = modifiers?.manualDiscountType ?? 'none';
  const manualDiscountValue = Math.max(0, modifiers?.manualDiscountValue ?? 0);
  const manualDiscountNote = (modifiers?.manualDiscountNote || '').trim();
  let manualDiscountIdr = 0;
  if (subtotalWithExpress > 0 && manualDiscountType !== 'none' && manualDiscountValue > 0) {
    if (manualDiscountType === 'percent') {
      const pct = Math.min(100, manualDiscountValue);
      manualDiscountIdr = Math.round(subtotalWithExpress * (pct / 100));
    } else {
      manualDiscountIdr = Math.min(subtotalWithExpress, Math.round(manualDiscountValue));
    }
  }

  const subtotalAfterManualDiscount = Math.max(0, subtotalWithExpress - manualDiscountIdr);

  // Minimum order adjustment
  const minOrderIdr = Math.max(0, Math.round(profile.minOrderIdr || 0));
  const minOrderAdjustmentIdr =
    subtotalAfterManualDiscount > 0 && subtotalAfterManualDiscount < minOrderIdr
      ? minOrderIdr - subtotalAfterManualDiscount
      : 0;
  const subtotalBeforeTaxIdr = subtotalAfterManualDiscount + minOrderAdjustmentIdr;

  // PPN (Tax)
  const ppnEnabled = Boolean(modifiers?.ppnEnabled) && subtotalBeforeTaxIdr > 0;
  const ppnRatePct = ppnEnabled
    ? Math.max(0, Math.min(30, modifiers?.ppnRatePct ?? 11))
    : 0;
  const ppnAmountIdr = ppnEnabled
    ? Math.round(subtotalBeforeTaxIdr * (ppnRatePct / 100))
    : 0;

  const subtotalAfterMinOrderIdr = subtotalBeforeTaxIdr + ppnAmountIdr;

  const { roundedIdr, adjustmentIdr } = applyPriceRounding(
    subtotalAfterMinOrderIdr,
    profile.roundingStepIdr,
    profile.roundingMode
  );

  // Total Estimated COGS & Net Profit (exclude PPN from net shop profit)
  const filesCogsIdr = preliminaryFiles.reduce((acc, f) => acc + f.estimatedCogsIdr, 0);
  const extrasCogsIdr = Math.round(
    orderExtrasSubtotalIdr * (Math.max(0, Math.min(100, cogs.serviceCostRatioPct)) / 100)
  );
  const estimatedCogsIdr = Math.max(0, filesCogsIdr + extrasCogsIdr);
  const netRevenueBeforeTax = Math.max(0, roundedIdr - ppnAmountIdr);
  const estimatedProfitIdr = netRevenueBeforeTax - estimatedCogsIdr;
  const estimatedMarginPct =
    netRevenueBeforeTax > 0
      ? Math.round((estimatedProfitIdr / netRevenueBeforeTax) * 1000) / 10
      : 0;

  return {
    files: preliminaryFiles,
    orderExtras: calculatedOrderExtras,
    totalFiles: preliminaryFiles.length,
    totalSelectedPages,
    totalPhysicalSheets,
    printSubtotalIdr,
    servicesSubtotalIdr,
    orderExtrasSubtotalIdr,
    wholesaleDiscountPct,
    wholesaleDiscountIdr,
    subtotalAfterDiscountIdr,
    expressEnabled,
    expressLabel,
    expressFeeIdr,
    manualDiscountType,
    manualDiscountValue,
    manualDiscountIdr,
    manualDiscountNote,
    minOrderIdr,
    minOrderAdjustmentIdr,
    subtotalBeforeTaxIdr,
    ppnEnabled,
    ppnRatePct,
    ppnAmountIdr,
    subtotalAfterMinOrderIdr,
    roundingStepIdr: profile.roundingStepIdr,
    roundingMode: profile.roundingMode,
    roundingAdjustmentIdr: adjustmentIdr,
    grandTotalIdr: roundedIdr,
    estimatedCogsIdr,
    estimatedProfitIdr,
    estimatedMarginPct,
  };
}
