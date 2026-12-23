import type {
  ColorDetectionSettings,
  CoverOptionConfig,
  CuttingOptionConfig,
  EditServiceOptionConfig,
  FinishingOptionConfig,
  NupLayoutOption,
  PaperTypeConfig,
  PrintPriceProfile,
  PrintQualityOption,
  WholesaleTierConfig,
} from './types';

export const DEFAULT_COLOR_SETTINGS: ColorDetectionSettings = {
  noiseThresholdPct: 1,
  lowMaxPct: 30,
  midMaxPct: 60,
  rgbTolerance: 18,
};

export function createDefaultPrintQualityOptions(scale = 1): PrintQualityOption[] {
  return [
    {
      id: 'standard',
      label: 'Standar',
      description: 'Cetak dokumen harian normal',
      surchargeType: 'fixed_per_side',
      surchargeValue: 0,
    },
    {
      id: 'photo',
      label: 'Foto (High Quality)',
      description: 'Resolusi tinggi, tinta lebih pekat',
      surchargeType: 'fixed_per_side',
      surchargeValue: Math.round(1500 * scale),
    },
    {
      id: 'borderless',
      label: 'Borderless',
      description: 'Cetak penuh tanpa tepi putih',
      surchargeType: 'percent',
      surchargeValue: 20,
    },
  ];
}

export function createDefaultNupOptions(scale = 1): NupLayoutOption[] {
  return [
    {
      id: '1up',
      label: 'Normal (1-in-1)',
      description: '1 halaman dokumen per sisi cetak',
      extraFeeType: 'per_document',
      extraFeeIdr: 0,
    },
    {
      id: '2up',
      label: '2-in-1',
      description: '2 halaman digabung pada 1 sisi cetak',
      extraFeeType: 'per_document',
      extraFeeIdr: Math.round(500 * scale),
    },
    {
      id: '4up',
      label: '4-in-1',
      description: '4 halaman digabung pada 1 sisi cetak',
      extraFeeType: 'per_document',
      extraFeeIdr: Math.round(1000 * scale),
    },
    {
      id: 'booklet',
      label: 'Booklet',
      description: 'Tata letak buku lipat bolak-balik (kelipatan 4 hal.)',
      extraFeeType: 'per_document',
      extraFeeIdr: Math.round(2500 * scale),
    },
  ];
}

export function createDefaultCoverOptions(scale = 1): CoverOptionConfig[] {
  return [
    { id: 'cover_none', name: 'Tanpa Cover', priceIdr: 0 },
    { id: 'cover_mika', name: 'Cover Mika Transparan', priceIdr: Math.round(2500 * scale) },
    { id: 'cover_bufalo', name: 'Cover Kertas Bufalo', priceIdr: Math.round(3000 * scale) },
    { id: 'cover_mika_bufalo', name: 'Cover Mika + Bufalo', priceIdr: Math.round(5000 * scale) },
    { id: 'cover_hardcover', name: 'Hardcover Karton / Skripsi', priceIdr: Math.round(25000 * scale) },
  ];
}

export function createDefaultFinishingOptions(scale = 1): FinishingOptionConfig[] {
  return [
    { id: 'fin_lakban', name: 'Jilid Lakban', unit: 'per_document', priceIdr: Math.round(3000 * scale) },
    { id: 'fin_spiral_plastik', name: 'Jilid Spiral Plastik', unit: 'per_document', priceIdr: Math.round(8000 * scale) },
    { id: 'fin_spiral_kawat', name: 'Jilid Spiral Kawat', unit: 'per_document', priceIdr: Math.round(12000 * scale) },
    { id: 'fin_staples', name: 'Staples Tengah / Pinggir', unit: 'per_document', priceIdr: Math.round(1500 * scale) },
    { id: 'fin_laminasi', name: 'Laminasi Glossy / Doff', unit: 'per_sheet', priceIdr: Math.round(4000 * scale) },
  ];
}

export function createDefaultCuttingOptions(scale = 1): CuttingOptionConfig[] {
  return [
    { id: 'cut_sisir', name: 'Potong Sisir / Rapikan Tepi', unit: 'per_document', priceIdr: Math.round(2000 * scale) },
    { id: 'cut_bagi2', name: 'Potong Bagi 2 (A5 / Booklet)', unit: 'per_document', priceIdr: Math.round(3000 * scale) },
    { id: 'cut_bagi4', name: 'Potong Bagi 4 / Kartu', unit: 'per_document', priceIdr: Math.round(5000 * scale) },
    { id: 'cut_per_lembar', name: 'Potong Presisi per Lembar', unit: 'per_sheet', priceIdr: Math.round(200 * scale) },
    { id: 'cut_rim', name: 'Potong Mesin Besar (per Paket)', unit: 'per_order', priceIdr: Math.round(15000 * scale) },
  ];
}

export function createDefaultEditServiceOptions(scale = 1): EditServiceOptionConfig[] {
  return [
    { id: 'edit_ringan', name: 'Rapikan Margin / Layout Ringan', unit: 'per_file', priceIdr: Math.round(5000 * scale) },
    { id: 'edit_sedang', name: 'Edit & Format Dokumen Sedang', unit: 'per_file', priceIdr: Math.round(15000 * scale) },
    { id: 'edit_berat', name: 'Setting / Desain Ulang Berat', unit: 'per_file', priceIdr: Math.round(35000 * scale) },
    { id: 'edit_gabung', name: 'Gabung / Konversi Banyak File', unit: 'per_order', priceIdr: Math.round(5000 * scale) },
  ];
}

function createPapers(multiplier: number): PaperTypeConfig[] {
  const r = (val: number) => Math.max(50, Math.round((val * multiplier) / 50) * 50);
  return [
    {
      id: 'hvs_70_a4',
      name: 'HVS 70gsm',
      sizeLabel: 'A4',
      simplex: { bw: r(300), color_low: r(600), color_mid: r(1000), color_high: r(1500) },
      duplex: { bw: r(250), color_low: r(500), color_mid: r(850), color_high: r(1300) },
    },
    {
      id: 'hvs_80_a4',
      name: 'HVS 80gsm',
      sizeLabel: 'A4',
      simplex: { bw: r(400), color_low: r(750), color_mid: r(1200), color_high: r(1800) },
      duplex: { bw: r(350), color_low: r(650), color_mid: r(1050), color_high: r(1550) },
    },
    {
      id: 'hvs_70_f4',
      name: 'HVS 70gsm',
      sizeLabel: 'F4 / Folio',
      simplex: { bw: r(350), color_low: r(700), color_mid: r(1100), color_high: r(1700) },
      duplex: { bw: r(300), color_low: r(600), color_mid: r(950), color_high: r(1450) },
    },
    {
      id: 'hvs_80_a3',
      name: 'HVS 80gsm',
      sizeLabel: 'A3',
      simplex: { bw: r(1200), color_low: r(2500), color_mid: r(3500), color_high: r(5000) },
      duplex: { bw: r(1000), color_low: r(2200), color_mid: r(3100), color_high: r(4500) },
    },
    {
      id: 'art_paper_150_a4',
      name: 'Art Paper 150gsm',
      sizeLabel: 'A4',
      simplex: { bw: r(2000), color_low: r(3000), color_mid: r(4000), color_high: r(5000) },
      duplex: { bw: r(1800), color_low: r(2600), color_mid: r(3500), color_high: r(4500) },
    },
    {
      id: 'art_carton_260_a4',
      name: 'Art Carton 260gsm',
      sizeLabel: 'A4',
      simplex: { bw: r(3000), color_low: r(4000), color_mid: r(5000), color_high: r(6500) },
      duplex: { bw: r(2600), color_low: r(3500), color_mid: r(4500), color_high: r(5800) },
    },
  ];
}

function createWholesaleTiers(baseDiscounts: [number, number, number]): WholesaleTierConfig[] {
  return [
    { id: 'ws_100', minSheets: 100, discountPct: baseDiscounts[0] },
    { id: 'ws_300', minSheets: 300, discountPct: baseDiscounts[1] },
    { id: 'ws_500', minSheets: 500, discountPct: baseDiscounts[2] },
  ];
}

export function createStarterPrintProfiles(ownerId: string): PrintPriceProfile[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'profile_reguler',
      ownerId,
      name: 'Harga Reguler',
      description: 'Tarif standar untuk pelanggan umum & kasir harian.',
      isDefault: true,
      shopName: 'Percetakan Digital',
      shopPhone: '',
      shopAddress: '',
      shopFooterNote: 'Terima kasih telah mencetak bersama kami. Harga dapat berubah sesuai kesepakatan akhir.',
      minOrderIdr: 2000,
      roundingStepIdr: 500,
      roundingMode: 'ceil',
      wholesaleScope: 'cart_total',
      paperTypes: createPapers(1),
      printQualityOptions: createDefaultPrintQualityOptions(1),
      nupOptions: createDefaultNupOptions(1),
      coverOptions: createDefaultCoverOptions(1),
      finishingOptions: createDefaultFinishingOptions(1),
      cuttingOptions: createDefaultCuttingOptions(1),
      editServiceOptions: createDefaultEditServiceOptions(1),
      wholesaleTiers: createWholesaleTiers([5, 10, 15]),
      colorSettings: { ...DEFAULT_COLOR_SETTINGS },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'profile_mahasiswa',
      ownerId,
      name: 'Harga Mahasiswa',
      description: 'Tarif hemat khusus pelajar, mahasiswa, skripsi, dan makalah.',
      isDefault: false,
      shopName: 'Percetakan Digital',
      shopPhone: '',
      shopAddress: '',
      shopFooterNote: 'Tarif khusus pelajar/mahasiswa. Mohon periksa kembali hasil cetak sebelum meninggalkan kasir.',
      minOrderIdr: 1000,
      roundingStepIdr: 500,
      roundingMode: 'nearest',
      wholesaleScope: 'cart_total',
      paperTypes: createPapers(0.85),
      printQualityOptions: createDefaultPrintQualityOptions(0.85),
      nupOptions: createDefaultNupOptions(0.8),
      coverOptions: createDefaultCoverOptions(0.9),
      finishingOptions: createDefaultFinishingOptions(0.9),
      cuttingOptions: createDefaultCuttingOptions(0.85),
      editServiceOptions: createDefaultEditServiceOptions(0.8),
      wholesaleTiers: createWholesaleTiers([5, 10, 15]),
      colorSettings: { ...DEFAULT_COLOR_SETTINGS },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'profile_reseller',
      ownerId,
      name: 'Harga Reseller / Corporate',
      description: 'Tarif kemitraan volume besar untuk reseller, EO, dan instansi.',
      isDefault: false,
      shopName: 'Percetakan Digital',
      shopPhone: '',
      shopAddress: '',
      shopFooterNote: 'Penawaran khusus mitra reseller/instansi. Berlaku 7 hari sejak tanggal cetak nota.',
      minOrderIdr: 10000,
      roundingStepIdr: 1000,
      roundingMode: 'nearest',
      wholesaleScope: 'cart_total',
      paperTypes: createPapers(0.75),
      printQualityOptions: createDefaultPrintQualityOptions(0.75),
      nupOptions: createDefaultNupOptions(0.75),
      coverOptions: createDefaultCoverOptions(0.85),
      finishingOptions: createDefaultFinishingOptions(0.85),
      cuttingOptions: createDefaultCuttingOptions(0.8),
      editServiceOptions: createDefaultEditServiceOptions(0.8),
      wholesaleTiers: createWholesaleTiers([5, 12, 18]),
      colorSettings: { ...DEFAULT_COLOR_SETTINGS },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createDefaultCogsConfig(): import('./types').PrintCogsConfig {
  return {
    paperCostPerSheetIdr: 100,
    inkCostBwIdr: 45,
    inkCostLowIdr: 180,
    inkCostMidIdr: 380,
    inkCostHighIdr: 700,
    serviceCostRatioPct: 35,
  };
}

export function createDefaultPackagePresets(): import('./types').PrintPackagePreset[] {
  return [
    {
      id: 'preset_skripsi',
      name: 'Skripsi Hardcover',
      description: 'HVS 80gsm A4, 1 sisi, Hardcover Skripsi',
      paperKeyword: 'HVS 80gsm A4',
      sideMode: 'simplex',
      printQualityId: 'standard',
      nupLayoutId: '1up',
      coverOptionId: 'cover_hardcover',
      finishingIds: [],
    },
    {
      id: 'preset_makalah',
      name: 'Makalah Jilid Mika',
      description: 'HVS 70gsm A4, 1 sisi, Cover Mika + Lakban',
      paperKeyword: 'HVS 70gsm A4',
      sideMode: 'simplex',
      printQualityId: 'standard',
      nupLayoutId: '1up',
      coverOptionId: 'cover_mika_bufalo',
      finishingIds: ['fin_lakban'],
    },
    {
      id: 'preset_handout',
      name: 'Handout Dupleks 2-in-1',
      description: 'HVS 70gsm A4, bolak-balik 2-in-1 + Staples',
      paperKeyword: 'HVS 70gsm A4',
      sideMode: 'duplex',
      printQualityId: 'standard',
      nupLayoutId: '2up',
      coverOptionId: 'cover_none',
      finishingIds: ['fin_staples'],
    },
    {
      id: 'preset_foto',
      name: 'Cetak Foto / Poster',
      description: 'Art Paper 150gsm A4, Kualitas Foto High Quality',
      paperKeyword: 'Art Paper',
      sideMode: 'simplex',
      printQualityId: 'photo',
      nupLayoutId: '1up',
      coverOptionId: 'cover_none',
      finishingIds: [],
    },
  ];
}

export function createDefaultShopConfig(
  ownerId: string
): import('./types').PrintShopConfig {
  const now = new Date().toISOString();
  return {
    id: 'default',
    ownerId,
    shopLogoDataUrl: '',
    shopQrisDataUrl: '',
    shopBankName: '',
    shopBankAccount: '',
    shopBankHolder: '',
    defaultThermalWidthMm: 58,
    expressFeeType: 'percent',
    expressFeeValue: 25,
    expressLabel: 'Cetak Express / Kilat',
    ppnRatePct: 11,
    ownerPinHash: '',
    ownerPinSalt: '',
    cogsConfig: createDefaultCogsConfig(),
    packagePresets: createDefaultPackagePresets(),
    createdAt: now,
    updatedAt: now,
  };
}
