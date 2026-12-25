import type { PrintCalculatorEntitlements } from './entitlements';
import type {
  PrintUiControlKey,
  PrintUiMode,
  PrintUiModeConfig,
  PrintUiVisibilityMap,
} from './types';

export type PrintUiControlCategoryId =
  | 'navigation'
  | 'calculator_files'
  | 'calculator_checkout'
  | 'history'
  | 'settings_analytics';

export interface PrintUiControlDefinition {
  key: PrintUiControlKey;
  category: PrintUiControlCategoryId;
  label: string;
  description: string;
  simpleDefault: boolean;
}

export const PRINT_UI_CONTROL_CATEGORIES: Array<{
  id: PrintUiControlCategoryId;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'navigation',
    title: 'Navigasi & Header',
    subtitle: 'Tab utama dan tombol akses cepat di bagian atas Kalkulator Cetak.',
  },
  {
    id: 'calculator_files',
    title: 'Meja Kasir — Analisis & File',
    subtitle: 'Kontrol pengolahan PDF/DOCX/gambar dan layanan cetak per file.',
  },
  {
    id: 'calculator_checkout',
    title: 'Meja Kasir — Penyesuaian & Dokumen',
    subtitle: 'Input pelanggan, biaya tambahan, status bayar, dan tombol cetak/ekspor.',
  },
  {
    id: 'history',
    title: 'Tab Riwayat Transaksi',
    subtitle: 'Filter pembayaran serta tombol aksi cepat pada tabel riwayat nota.',
  },
  {
    id: 'settings_analytics',
    title: 'Pengaturan & Laporan',
    subtitle: 'Sub-tab lanjutan di Harga & Toko dan tombol ekspor pembukuan.',
  },
];

export const PRINT_UI_CONTROL_DEFINITIONS: PrintUiControlDefinition[] = [
  // 1. Navigation & Header
  {
    key: 'tab_pricing',
    category: 'navigation',
    label: 'Tab Harga & Toko',
    description: 'Menampilkan tab pengaturan daftar harga kertas, jilid, dan profil toko.',
    simpleDefault: true,
  },
  {
    key: 'tab_history',
    category: 'navigation',
    label: 'Tab Riwayat Transaksi',
    description: 'Menampilkan tab daftar nota dan riwayat transaksi tersimpan di cloud.',
    simpleDefault: true,
  },
  {
    key: 'tab_customers',
    category: 'navigation',
    label: 'Tab Daftar Pelanggan (CRM)',
    description: 'Menampilkan tab manajemen kontak pelanggan, repeat order, dan profil harga khusus.',
    simpleDefault: false,
  },
  {
    key: 'tab_analytics',
    category: 'navigation',
    label: 'Tab Laporan Keuangan',
    description: 'Menampilkan tab grafik omzet, piutang DP, HPP, dan estimasi laba.',
    simpleDefault: false,
  },
  {
    key: 'header_owner_mode',
    category: 'navigation',
    label: 'Tombol Mode Pemilik (PIN)',
    description: 'Menampilkan tombol buka/kunci Mode Pemilik ber-PIN pada baris header.',
    simpleDefault: false,
  },

  // 2. Meja Kasir — Analisis & File
  {
    key: 'calc_profile_switcher',
    category: 'calculator_files',
    label: 'Pemilih Profil Harga di Meja Kasir',
    description: 'Menampilkan tombol pergantian cepat profil tarif (Reguler, Mahasiswa, Reseller).',
    simpleDefault: true,
  },
  {
    key: 'calc_quick_presets',
    category: 'calculator_files',
    label: 'Strip Preset Paket 1-Klik',
    description: 'Menampilkan tombol paket cepat (Skripsi, Makalah, Handout, Foto) di atas antrean.',
    simpleDefault: false,
  },
  {
    key: 'calc_apply_all',
    category: 'calculator_files',
    label: 'Tombol Terapkan ke Semua File',
    description: 'Menampilkan tombol menyalin pengaturan kertas/jilid dari satu file ke seluruh antrean.',
    simpleDefault: false,
  },
  {
    key: 'calc_page_inspector',
    category: 'calculator_files',
    label: 'Tombol Inspeksi Halaman',
    description: 'Menampilkan tombol pratinjau tiap halaman untuk koreksi kategori warna manual.',
    simpleDefault: true,
  },
  {
    key: 'calc_ai_optimize',
    category: 'calculator_files',
    label: 'Tombol Optimalkan dengan AI',
    description: 'Menampilkan tombol analisis dokumen AI (filter warna, preflight, rekomendasi cetak, catatan SPK).',
    simpleDefault: true,
  },
  {
    key: 'calc_smart_split',
    category: 'calculator_files',
    label: 'Smart Split PDF & Salin Rentang Halaman',
    description: 'Menampilkan tombol pisah otomatis file BW.pdf / Warna.pdf serta salin daftar halaman.',
    simpleDefault: false,
  },
  {
    key: 'calc_preflight_warning',
    category: 'calculator_files',
    label: 'Peringatan Kertas Campuran (Preflight)',
    description: 'Menampilkan peringatan otomatis bila dokumen mencampur ukuran kertas atau orientasi.',
    simpleDefault: false,
  },
  {
    key: 'calc_file_quality_nup',
    category: 'calculator_files',
    label: 'Kualitas Cetak & Tata Letak N-up / Booklet',
    description: 'Menampilkan pilihan Kualitas (Standar/Foto/Borderless) dan N-up (2-in-1/4-in-1/Booklet).',
    simpleDefault: false,
  },
  {
    key: 'calc_file_cover_finishing',
    category: 'calculator_files',
    label: 'Cover, Jilid & Finishing per File',
    description: 'Menampilkan pilihan cover mika/hardcover dan finishing (lakban, spiral, staples).',
    simpleDefault: true,
  },
  {
    key: 'calc_file_cutting_edit',
    category: 'calculator_files',
    label: 'Jasa Potong & Edit per File',
    description: 'Menampilkan kontrol biaya potong kertas dan edit tata letak khusus tiap file.',
    simpleDefault: false,
  },
  {
    key: 'calc_order_extras',
    category: 'calculator_files',
    label: 'Panel Jasa Tambahan Order',
    description: 'Menampilkan bagian tambah jasa potong/edit/custom per transaksi di bawah daftar file.',
    simpleDefault: false,
  },

  // 3. Meja Kasir — Penyesuaian & Dokumen
  {
    key: 'checkout_customer_fields',
    category: 'calculator_checkout',
    label: 'Kolom Pelanggan & Catatan Order',
    description: 'Menampilkan input nama pelanggan, nomor WhatsApp, autocomplete CRM, dan catatan.',
    simpleDefault: true,
  },
  {
    key: 'checkout_express',
    category: 'calculator_checkout',
    label: 'Toggle Biaya Express / Kilat',
    description: 'Menampilkan opsi tambahan biaya pengerjaan kilat di ringkasan tagihan.',
    simpleDefault: false,
  },
  {
    key: 'checkout_manual_discount',
    category: 'calculator_checkout',
    label: 'Diskon Kasir Manual (Rp / %)',
    description: 'Menampilkan input potongan harga manual oleh kasir beserta keterangan diskon.',
    simpleDefault: false,
  },
  {
    key: 'checkout_ppn',
    category: 'calculator_checkout',
    label: 'Toggle Pajak PPN 11%',
    description: 'Menampilkan sakelar pajak pertambahan nilai untuk transaksi instansi/perusahaan.',
    simpleDefault: false,
  },
  {
    key: 'checkout_payment_tracking',
    category: 'calculator_checkout',
    label: 'Status Bayar (DP/Lunas), Metode & Est. Selesai',
    description: 'Menampilkan kontrol Belum Bayar/DP/Lunas, Tunai/QRIS/Transfer, dan estimasi selesai.',
    simpleDefault: false,
  },
  {
    key: 'checkout_save_quote',
    category: 'calculator_checkout',
    label: 'Tombol Simpan Transaksi ke Cloud',
    description: 'Menampilkan tombol simpan penawaran/transaksi ke Riwayat Cloud Firestore.',
    simpleDefault: true,
  },
  {
    key: 'checkout_thermal_receipt',
    category: 'calculator_checkout',
    label: 'Tombol Cetak Struk Thermal 58/80mm',
    description: 'Menampilkan tombol pratinjau dan cetak struk printer kasir thermal.',
    simpleDefault: false,
  },
  {
    key: 'checkout_nota_pdf',
    category: 'calculator_checkout',
    label: 'Tombol Unduh Nota A4 PDF',
    description: 'Menampilkan tombol ekspor dokumen Nota Penawaran / Invoice PDF A4.',
    simpleDefault: true,
  },
  {
    key: 'checkout_spk_operator',
    category: 'calculator_checkout',
    label: 'Tombol Unduh SPK Operator',
    description: 'Menampilkan tombol cetak Surat Perintah Kerja tanpa harga untuk operator produksi.',
    simpleDefault: false,
  },
  {
    key: 'checkout_whatsapp',
    category: 'calculator_checkout',
    label: 'Tombol Salin & Kirim WhatsApp',
    description: 'Menampilkan tombol salin ringkasan teks dan kirim langsung ke WhatsApp pelanggan.',
    simpleDefault: true,
  },

  // 4. Tab Riwayat Transaksi
  {
    key: 'history_payment_actions',
    category: 'history',
    label: 'Filter Pembayaran & Catat Bayar / DP',
    description: 'Menampilkan filter status bayar dan tombol Catat Bayar / Pelunasan di Riwayat.',
    simpleDefault: false,
  },
  {
    key: 'history_thermal_spk',
    category: 'history',
    label: 'Tombol Thermal & SPK di Riwayat',
    description: 'Menampilkan tombol cetak ulang Struk Thermal dan unduh SPK Operator per nota.',
    simpleDefault: false,
  },
  {
    key: 'history_repeat_order',
    category: 'history',
    label: 'Tombol Order Ulang 1-Klik',
    description: 'Menampilkan tombol salin cepat pelanggan & profil transaksi lama ke Meja Kasir.',
    simpleDefault: false,
  },

  // 5. Pengaturan & Laporan
  {
    key: 'settings_advanced_tabs',
    category: 'settings_analytics',
    label: 'Sub-tab Lanjutan di Harga & Toko',
    description: 'Menampilkan sub-tab Kualitas/N-up, Jasa Potong/Edit, Kalibrasi Warna, Branding/Preset, dan HPP/PIN.',
    simpleDefault: false,
  },
  {
    key: 'analytics_export_buttons',
    category: 'settings_analytics',
    label: 'Tombol Ekspor Excel & CSV di Laporan',
    description: 'Menampilkan tombol unduh pembukuan format .xlsx dan .csv di tab Laporan.',
    simpleDefault: false,
  },
];

export const ALL_PRINT_UI_CONTROL_KEYS: PrintUiControlKey[] =
  PRINT_UI_CONTROL_DEFINITIONS.map((item) => item.key);

export const SIMPLE_UI_VISIBILITY: PrintUiVisibilityMap =
  PRINT_UI_CONTROL_DEFINITIONS.reduce((acc, item) => {
    acc[item.key] = item.simpleDefault;
    return acc;
  }, {} as PrintUiVisibilityMap);

export const FULL_UI_VISIBILITY: PrintUiVisibilityMap =
  PRINT_UI_CONTROL_DEFINITIONS.reduce((acc, item) => {
    acc[item.key] = true;
    return acc;
  }, {} as PrintUiVisibilityMap);

export function createDefaultUiModeConfig(
  mode: PrintUiMode = 'full'
): PrintUiModeConfig {
  return {
    mode,
    lockUiModeWithPin: false,
    customVisibility: { ...FULL_UI_VISIBILITY },
  };
}

export function sanitizeUiModeConfig(
  raw?: Partial<PrintUiModeConfig> | null
): PrintUiModeConfig {
  const mode: PrintUiMode =
    raw?.mode === 'simple' || raw?.mode === 'custom' ? raw.mode : 'full';
  const lockUiModeWithPin = Boolean(raw?.lockUiModeWithPin);
  const customVisibility: PrintUiVisibilityMap = { ...FULL_UI_VISIBILITY };

  if (raw?.customVisibility && typeof raw.customVisibility === 'object') {
    for (const key of ALL_PRINT_UI_CONTROL_KEYS) {
      const val = raw.customVisibility[key];
      if (typeof val === 'boolean') {
        customVisibility[key] = val;
      }
    }
  }

  return {
    mode,
    lockUiModeWithPin,
    customVisibility,
  };
}

export interface ResolvedPrintUiMode {
  effectiveMode: PrintUiMode;
  savedMode: PrintUiMode;
  wasDowngradedByTier: boolean;
  lockUiModeWithPin: boolean;
  visibility: PrintUiVisibilityMap;
  enabledCount: number;
  totalCount: number;
}

export function resolveEffectivePrintUiMode(
  savedConfig: PrintUiModeConfig | undefined | null,
  entitlements: PrintCalculatorEntitlements
): ResolvedPrintUiMode {
  const fallbackDefaultMode: PrintUiMode = entitlements.canUseFullUiMode
    ? 'full'
    : 'simple';

  const savedMode: PrintUiMode = savedConfig?.mode ?? fallbackDefaultMode;

  let effectiveMode: PrintUiMode = savedMode;
  if (effectiveMode === 'custom' && !entitlements.canUseCustomUiMode) {
    effectiveMode = entitlements.canUseFullUiMode ? 'full' : 'simple';
  }
  if (effectiveMode === 'full' && !entitlements.canUseFullUiMode) {
    effectiveMode = 'simple';
  }

  let visibility: PrintUiVisibilityMap;
  if (effectiveMode === 'simple') {
    visibility = { ...SIMPLE_UI_VISIBILITY };
  } else if (effectiveMode === 'custom') {
    visibility = { ...FULL_UI_VISIBILITY };
    if (savedConfig?.customVisibility) {
      for (const key of ALL_PRINT_UI_CONTROL_KEYS) {
        const v = savedConfig.customVisibility[key];
        if (typeof v === 'boolean') {
          visibility[key] = v;
        }
      }
    }
  } else {
    visibility = { ...FULL_UI_VISIBILITY };
  }

  const enabledCount = ALL_PRINT_UI_CONTROL_KEYS.filter((k) => visibility[k]).length;

  return {
    effectiveMode,
    savedMode,
    wasDowngradedByTier: savedConfig != null && effectiveMode !== savedMode,
    lockUiModeWithPin:
      entitlements.canUseOwnerPinAndHpp && Boolean(savedConfig?.lockUiModeWithPin),
    visibility,
    enabledCount,
    totalCount: ALL_PRINT_UI_CONTROL_KEYS.length,
  };
}

export const PRINT_UI_MODE_LABELS: Record<PrintUiMode, string> = {
  simple: 'Sederhana',
  full: 'Lengkap',
  custom: 'Kustom',
};
