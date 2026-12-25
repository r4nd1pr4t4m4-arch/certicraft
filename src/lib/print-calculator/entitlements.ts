import type { SubscriptionTier } from '@/src/types/cloud';

export type PrintAnalyticsAccess = 'none' | 'revenue_only' | 'full';

export type PrintFeatureKey =
  | 'cart_file_limit'
  | 'office_conversion_quota'
  | 'mixed_paper_preflight'
  | 'smart_split_pdf'
  | 'custom_presets'
  | 'apply_to_all'
  | 'price_profile_limit'
  | 'shop_branding'
  | 'thermal_receipt'
  | 'spk_operator'
  | 'saved_quote_limit'
  | 'payment_tracking'
  | 'express_fee'
  | 'ppn_tax'
  | 'customer_crm'
  | 'customer_limit'
  | 'customer_auto_switch'
  | 'repeat_order'
  | 'owner_pin_hpp'
  | 'analytics_report'
  | 'analytics_profit_export'
  | 'ui_mode_full'
  | 'ui_mode_custom'
  | 'ai_document_analysis';

export interface PrintCalculatorEntitlements {
  tier: SubscriptionTier;
  isAdminBypass: boolean;
  tierLabel: string;
  tierShortLabel: string;
  // Numeric caps (null = unlimited)
  maxCartFiles: number | null;
  officeConversionDailyLimit: number | null;
  officeConversionMonthlyLimit: number | null;
  maxPriceProfiles: number | null;
  maxSavedQuotes: number | null;
  maxCustomers: number | null;
  // Feature flags
  canDownloadConvertedPdf: boolean;
  fullMixedPaperPreflight: boolean;
  canSmartSplitPdf: boolean;
  canCustomizePresets: boolean;
  canApplyToAll: boolean;
  canUseShopBranding: boolean;
  canUseThermalReceipt: boolean;
  canExportSpk: boolean;
  canTrackPayment: boolean;
  canUseExpressFee: boolean;
  canUsePpnTax: boolean;
  canRepeatOrder: boolean;
  canAutoSwitchCustomerProfile: boolean;
  canUseOwnerPinAndHpp: boolean;
  analyticsAccess: PrintAnalyticsAccess;
  canExportAnalytics: boolean;
  canUseFullUiMode: boolean;
  canUseCustomUiMode: boolean;
  canUseAiDocumentAnalysis: boolean;
}

export interface PrintConversionUsageRecord {
  uid: string;
  dateKey: string;
  dailyCount: number;
  monthKey: string;
  monthlyCount: number;
  updatedAt: string;
}

export interface OfficeConversionQuotaStatus {
  unlimited: boolean;
  dateKey: string;
  monthKey: string;
  dailyUsed: number;
  dailyLimit: number | null;
  dailyRemaining: number;
  monthlyUsed: number;
  monthlyLimit: number | null;
  monthlyRemaining: number;
  allowed: boolean;
  exhaustedReason: 'daily' | 'monthly' | null;
}

export interface PrintFeatureUpgradeMeta {
  key: PrintFeatureKey;
  requiredTier: 'pro' | 'institution';
  title: string;
  subtitle: string;
  mechanismSummary: string;
  benefits: [string, string, string];
  ctaLabel: string;
}

export function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalMonthKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function resolvePrintCalculatorEntitlements(
  effectiveTier: SubscriptionTier,
  isAdmin = false
): PrintCalculatorEntitlements {
  const resolvedTier: SubscriptionTier = isAdmin ? 'institution' : effectiveTier;

  if (resolvedTier === 'institution') {
    return {
      tier: 'institution',
      isAdminBypass: isAdmin,
      tierLabel: isAdmin ? 'Admin · Akses Penuh' : 'Instansi / Percetakan',
      tierShortLabel: isAdmin ? 'Admin' : 'Instansi',
      maxCartFiles: null,
      officeConversionDailyLimit: null,
      officeConversionMonthlyLimit: null,
      maxPriceProfiles: null,
      maxSavedQuotes: null,
      maxCustomers: null,
      canDownloadConvertedPdf: true,
      fullMixedPaperPreflight: true,
      canSmartSplitPdf: true,
      canCustomizePresets: true,
      canApplyToAll: true,
      canUseShopBranding: true,
      canUseThermalReceipt: true,
      canExportSpk: true,
      canTrackPayment: true,
      canUseExpressFee: true,
      canUsePpnTax: true,
      canRepeatOrder: true,
      canAutoSwitchCustomerProfile: true,
      canUseOwnerPinAndHpp: true,
      analyticsAccess: 'full',
      canExportAnalytics: true,
      canUseFullUiMode: true,
      canUseCustomUiMode: true,
      canUseAiDocumentAnalysis: true,
    };
  }

  if (resolvedTier === 'pro') {
    return {
      tier: 'pro',
      isAdminBypass: false,
      tierLabel: 'Paket Pro',
      tierShortLabel: 'Pro',
      maxCartFiles: null,
      officeConversionDailyLimit: null,
      officeConversionMonthlyLimit: null,
      maxPriceProfiles: 3,
      maxSavedQuotes: 300,
      maxCustomers: 50,
      canDownloadConvertedPdf: true,
      fullMixedPaperPreflight: true,
      canSmartSplitPdf: true,
      canCustomizePresets: true,
      canApplyToAll: true,
      canUseShopBranding: true,
      canUseThermalReceipt: true,
      canExportSpk: false,
      canTrackPayment: true,
      canUseExpressFee: true,
      canUsePpnTax: false,
      canRepeatOrder: true,
      canAutoSwitchCustomerProfile: false,
      canUseOwnerPinAndHpp: false,
      analyticsAccess: 'revenue_only',
      canExportAnalytics: false,
      canUseFullUiMode: true,
      canUseCustomUiMode: false,
      canUseAiDocumentAnalysis: true,
    };
  }

  return {
    tier: 'free',
    isAdminBypass: false,
    tierLabel: 'Paket Gratis',
    tierShortLabel: 'Gratis',
    maxCartFiles: 2,
    officeConversionDailyLimit: 2,
    officeConversionMonthlyLimit: 50,
    maxPriceProfiles: 1,
    maxSavedQuotes: 15,
    maxCustomers: 0,
    canDownloadConvertedPdf: true,
    fullMixedPaperPreflight: false,
    canSmartSplitPdf: false,
    canCustomizePresets: false,
    canApplyToAll: false,
    canUseShopBranding: false,
    canUseThermalReceipt: false,
    canExportSpk: false,
    canTrackPayment: false,
    canUseExpressFee: false,
    canUsePpnTax: false,
    canRepeatOrder: false,
    canAutoSwitchCustomerProfile: false,
    canUseOwnerPinAndHpp: false,
    analyticsAccess: 'none',
    canExportAnalytics: false,
    canUseFullUiMode: false,
    canUseCustomUiMode: false,
    canUseAiDocumentAnalysis: false,
  };
}

export function computeOfficeConversionQuotaStatus(
  usage: PrintConversionUsageRecord | null | undefined,
  entitlements: PrintCalculatorEntitlements,
  now = new Date()
): OfficeConversionQuotaStatus {
  const dateKey = getLocalDateKey(now);
  const monthKey = getLocalMonthKey(now);

  const dailyUsed = usage && usage.dateKey === dateKey ? Math.max(0, Math.floor(usage.dailyCount)) : 0;
  const monthlyUsed =
    usage && usage.monthKey === monthKey ? Math.max(0, Math.floor(usage.monthlyCount)) : 0;

  const dailyLimit = entitlements.officeConversionDailyLimit;
  const monthlyLimit = entitlements.officeConversionMonthlyLimit;

  if (dailyLimit === null && monthlyLimit === null) {
    return {
      unlimited: true,
      dateKey,
      monthKey,
      dailyUsed,
      dailyLimit: null,
      dailyRemaining: Number.POSITIVE_INFINITY,
      monthlyUsed,
      monthlyLimit: null,
      monthlyRemaining: Number.POSITIVE_INFINITY,
      allowed: true,
      exhaustedReason: null,
    };
  }

  const dailyRemaining =
    dailyLimit === null ? Number.POSITIVE_INFINITY : Math.max(0, dailyLimit - dailyUsed);
  const monthlyRemaining =
    monthlyLimit === null ? Number.POSITIVE_INFINITY : Math.max(0, monthlyLimit - monthlyUsed);

  let exhaustedReason: 'daily' | 'monthly' | null = null;
  if (monthlyLimit !== null && monthlyUsed >= monthlyLimit) {
    exhaustedReason = 'monthly';
  } else if (dailyLimit !== null && dailyUsed >= dailyLimit) {
    exhaustedReason = 'daily';
  }

  return {
    unlimited: false,
    dateKey,
    monthKey,
    dailyUsed,
    dailyLimit,
    dailyRemaining,
    monthlyUsed,
    monthlyLimit,
    monthlyRemaining,
    allowed: exhaustedReason === null,
    exhaustedReason,
  };
}

export const PRINT_FEATURE_META: Record<PrintFeatureKey, PrintFeatureUpgradeMeta> = {
  cart_file_limit: {
    key: 'cart_file_limit',
    requiredTier: 'pro',
    title: 'Antrean Multi-File Tanpa Batas',
    subtitle: 'Akun Gratis dibatasi maksimal 2 file dalam satu transaksi keranjang.',
    mechanismSummary:
      'Hitung puluhan file skripsi, makalah, dan lampiran pelanggan dalam satu keranjang sekaligus dengan diskon grosir kumulatif otomatis.',
    benefits: [
      'Unggah file PDF, DOCX, PPTX, dan gambar tanpa batas per transaksi.',
      'Gabungkan total lembar semua file untuk memicu diskon grosir otomatis.',
      'Terapkan pengaturan kertas dan jilid ke seluruh file hanya dengan 1 klik.',
    ],
    ctaLabel: 'Buka Antrean Tanpa Batas',
  },
  office_conversion_quota: {
    key: 'office_conversion_quota',
    requiredTier: 'pro',
    title: 'Kuota Konversi DOCX & PPTX Habis',
    subtitle: 'Akun Gratis dibatasi 2 konversi DOCX/PPTX per hari (maks. 50/bulan).',
    mechanismSummary:
      'Konversi dokumen Word dan presentasi PowerPoint secara akurat ke PDF via Google Drive tanpa batas harian maupun bulanan.',
    benefits: [
      'Konversi DOCX & PPTX ke PDF tanpa batas harian dan bulanan.',
      'Jumlah halaman dan tata letak konsisten sebelum dianalisis warnanya.',
      'Langsung unduh file PDF siap cetak untuk operator printer Anda.',
    ],
    ctaLabel: 'Aktifkan Konversi Tanpa Batas',
  },
  mixed_paper_preflight: {
    key: 'mixed_paper_preflight',
    requiredTier: 'pro',
    title: 'Preflight Peringatan Kertas Campuran',
    subtitle: 'Deteksi otomatis kombinasi ukuran kertas (A4/F4/Letter) dan orientasi campuran.',
    mechanismSummary:
      'Mencegah salah cetak dan kertas terpotong sebelum masuk printer dengan peringatan halaman mana saja yang memiliki ukuran berbeda.',
    benefits: [
      'Peringatan otomatis saat dokumen mencampur A4, F4, A3, atau Landscape.',
      'Daftar rincian ukuran kertas dan orientasi per halaman di Inspektor.',
      'Meminimalkan risiko salah cetak dan pemborosan kertas operator.',
    ],
    ctaLabel: 'Buka Preflight Penuh',
  },
  smart_split_pdf: {
    key: 'smart_split_pdf',
    requiredTier: 'pro',
    title: 'Smart Split PDF (BW vs Warna) & Salin Rentang',
    subtitle: 'Pisahkan halaman Hitam Putih dan Warna menjadi 2 file PDF terpisah secara instan.',
    mechanismSummary:
      'Operator tidak perlu lagi mengetik rentang halaman manual di dialog print—cukup unduh file BW.pdf untuk mesin fotokopi dan Warna.pdf untuk printer warna.',
    benefits: [
      'Otomatis memecah dokumen menjadi file _BW.pdf dan _Warna.pdf siap cetak.',
      'Salin rentang halaman ringkas (contoh: 1-4, 7, 12-15) hanya 1 klik.',
      'Menghemat puluhan menit waktu antrean operator setiap hari.',
    ],
    ctaLabel: 'Aktifkan Smart Split PDF',
  },
  custom_presets: {
    key: 'custom_presets',
    requiredTier: 'pro',
    title: 'Kustomisasi Paket 1-Klik',
    subtitle: 'Ubah dan tambah preset layanan favorit toko Anda sendiri.',
    mechanismSummary:
      'Simpan kombinasi kertas, mode sisi, jilid, dan laminasi yang paling sering dipesan (Skripsi, Makalah, Handout) agar kasir bekerja dalam hitungan detik.',
    benefits: [
      'Buat, ubah, dan hapus preset 1-klik sesuai produk unggulan toko Anda.',
      'Tersinkronisasi di Cloud sehingga seluruh perangkat kasir memakai preset sama.',
      'Mengurangi kesalahan input spesifikasi saat jam ramai pelanggan.',
    ],
    ctaLabel: 'Buka Preset Kustom',
  },
  apply_to_all: {
    key: 'apply_to_all',
    requiredTier: 'pro',
    title: 'Terapkan Pengaturan ke Semua File',
    subtitle: 'Salin kertas, sisi cetak, kualitas, dan jilid ke seluruh keranjang sekaligus.',
    mechanismSummary:
      'Saat pelanggan membawa 10 bab skripsi terpisah, cukup atur 1 file lalu salin ke semuanya dalam satu kali klik.',
    benefits: [
      'Sinkronkan kertas, bolak-balik, kualitas, rangkap, dan jilid ke semua file.',
      'Memangkas waktu input kasir untuk order banyak bab atau dokumen massal.',
      'Memastikan konsistensi harga dan spesifikasi di seluruh baris nota.',
    ],
    ctaLabel: 'Aktifkan Terapkan ke Semua',
  },
  price_profile_limit: {
    key: 'price_profile_limit',
    requiredTier: 'pro',
    title: 'Multi-Profil Daftar Harga',
    subtitle: 'Kelola tarif berbeda untuk Umum, Mahasiswa, Reseller, dan Instansi.',
    mechanismSummary:
      'Paket Gratis mendukung 1 profil harga, Pro mendukung hingga 3 profil, dan Instansi/Percetakan mendukung profil harga tanpa batas.',
    benefits: [
      'Pisahkan tarif cetak, kertas, dan jilid untuk tiap segmen pelanggan.',
      'Pindah profil harga di meja kasir secara instan tanpa menghitung ulang.',
      'Paket Instansi mendukung jumlah profil tak terbatas plus auto-switch CRM.',
    ],
    ctaLabel: 'Tambah Kapasitas Profil',
  },
  shop_branding: {
    key: 'shop_branding',
    requiredTier: 'pro',
    title: 'Branding Toko (Logo, QRIS & Rekening)',
    subtitle: 'Tampilkan Logo usaha, kode QRIS, dan nomor rekening di Nota A4 & Struk Thermal.',
    mechanismSummary:
      'Hapus catatan kaki myCertiCraft dan hadirkan nota profesional beridentitas toko Anda agar pelanggan bisa langsung scan QRIS dari nota.',
    benefits: [
      'Unggah Logo Toko dan gambar QRIS terkompresi yang sinkron di Cloud.',
      'Nota A4 PDF dan ringkasan WhatsApp tampil bersih tanpa watermark aplikasi.',
      'Mempercepat pelunasan non-tunai lewat QRIS dan info transfer otomatis.',
    ],
    ctaLabel: 'Aktifkan Branding Toko',
  },
  thermal_receipt: {
    key: 'thermal_receipt',
    requiredTier: 'pro',
    title: 'Struk Printer Thermal 58mm & 80mm',
    subtitle: 'Cetak struk langsung ke printer kasir Bluetooth/USB atau unduh PDF ukuran presisi.',
    mechanismSummary:
      'Mendukung lebar kertas thermal 58mm dan 80mm sekaligus lengkap dengan logo toko, rincian item, status DP/Lunas, dan QRIS.',
    benefits: [
      'Pratinjau & cetak langsung ke printer thermal 58mm maupun 80mm.',
      'Unduh PDF milimeter presisi untuk dicetak dari HP atau aplikasi thermal.',
      'Menampilkan status DP, sisa tagihan, dan estimasi selesai cetak.',
    ],
    ctaLabel: 'Aktifkan Struk Thermal',
  },
  spk_operator: {
    key: 'spk_operator',
    requiredTier: 'institution',
    title: 'SPK Operator (Surat Perintah Kerja Tanpa Harga)',
    subtitle: 'Dokumen instruksi produksi khusus ruang cetak tanpa menampilkan nominal Rupiah.',
    mechanismSummary:
      'Serahkan lembar kerja berisi nama file, jenis kertas, rentang halaman BW/Warna, jilid, dan tenggat selesai ke operator tanpa membuka harga jual.',
    benefits: [
      'Menampilkan spesifikasi cetak dan rentang halaman BW/Warna secara jelas.',
      'Menyembunyikan total harga, diskon, dan informasi keuangan dari operator.',
      'Dilengkapi kolom catatan kerja dan estimasi waktu selesai pesanan.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  saved_quote_limit: {
    key: 'saved_quote_limit',
    requiredTier: 'pro',
    title: 'Kapasitas Riwayat Transaksi Cloud Penuh',
    subtitle: 'Akun Gratis menyimpan maks. 15 transaksi, Pro 300 transaksi, dan Instansi tanpa batas.',
    mechanismSummary:
      'Data transaksi lama Anda tetap aman dan tidak dihapus. Tingkatkan paket untuk terus menyimpan arsip transaksi baru di Cloud.',
    benefits: [
      'Arsip penawaran & transaksi tersinkronisasi aman antar perangkat kasir.',
      'Cari riwayat berdasarkan nomor nota, pelanggan, atau status pembayaran.',
      'Paket Instansi membuka penyimpanan arsip transaksi tanpa batas.',
    ],
    ctaLabel: 'Perluas Kapasitas Riwayat',
  },
  payment_tracking: {
    key: 'payment_tracking',
    requiredTier: 'pro',
    title: 'Pelacakan DP, Pelunasan & Estimasi Selesai',
    subtitle: 'Catat status Belum Bayar, DP, atau Lunas beserta metode bayar (Tunai/QRIS/Transfer).',
    mechanismSummary:
      'Pantau sisa tagihan pelanggan secara akurat dan perbarui pelunasan langsung dari Riwayat Transaksi saat order diambil.',
    benefits: [
      'Hitung otomatis sisa tagihan dari nominal DP yang dibayarkan pelanggan.',
      'Catat metode pembayaran Tunai, QRIS, atau Transfer Bank per transaksi.',
      'Tampilkan estimasi tanggal & jam selesai langsung di Nota dan Struk.',
    ],
    ctaLabel: 'Aktifkan Pelacakan Pembayaran',
  },
  express_fee: {
    key: 'express_fee',
    requiredTier: 'pro',
    title: 'Biaya Express / Kilat Otomatis',
    subtitle: 'Tambahkan tarif prioritas (% atau nominal tetap) dengan 1 klik di meja kasir.',
    mechanismSummary:
      'Berikan layanan antrean prioritas yang transparan dan tercatat otomatis di Nota A4, Struk Thermal, dan ringkasan WhatsApp.',
    benefits: [
      'Atur tarif default Express/Kilat dalam persentase atau nominal Rupiah.',
      'Aktifkan atau nonaktifkan per transaksi langsung di ringkasan kasir.',
      'Tercantum jelas sebagai baris resmi pada Nota dan Struk pelanggan.',
    ],
    ctaLabel: 'Aktifkan Biaya Express',
  },
  ppn_tax: {
    key: 'ppn_tax',
    requiredTier: 'institution',
    title: 'Perhitungan Pajak PPN 11% Otomatis',
    subtitle: 'Siapkan penawaran dan nota resmi ber-PPN untuk klien kantor, sekolah, atau instansi.',
    mechanismSummary:
      'Hitung PPN 11% secara otomatis setelah diskon dan tampilkan rincian pajaknya pada Nota A4 PDF, Struk Thermal, dan laporan pembukuan.',
    benefits: [
      'Persentase PPN dapat disesuaikan di pengaturan toko (default 11%).',
      'Baris PPN tampil rapi dan resmi pada Nota A4 PDF untuk pengajuan SPJ.',
      'Terekam terpisah di riwayat transaksi dan laporan pembukuan.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  customer_crm: {
    key: 'customer_crm',
    requiredTier: 'pro',
    title: 'Daftar Pelanggan (CRM) & Autocomplete',
    subtitle: 'Simpan kontak pelanggan tetap agar kasir tidak perlu mengetik ulang nama & nomor WA.',
    mechanismSummary:
      'Paket Pro menyimpan hingga 50 pelanggan dengan autocomplete instan, sedangkan Instansi mendukung pelanggan tanpa batas plus auto-switch tarif.',
    benefits: [
      'Autocomplete nama & nomor WhatsApp pelanggan langsung di meja kasir.',
      'Pantau total order dan total belanja setiap pelanggan secara otomatis.',
      'Klasifikasikan pelanggan Umum, Mahasiswa, Reseller, atau Instansi.',
    ],
    ctaLabel: 'Aktifkan Daftar Pelanggan',
  },
  customer_limit: {
    key: 'customer_limit',
    requiredTier: 'institution',
    title: 'Batas 50 Pelanggan Paket Pro Tercapai',
    subtitle: 'Tingkatkan ke Instansi / Percetakan untuk menyimpan pelanggan tanpa batas.',
    mechanismSummary:
      'Data 50 pelanggan yang sudah ada tetap aman. Paket Instansi membuka kapasitas CRM tanpa batas sekaligus auto-switch profil harga.',
    benefits: [
      'Simpan ratusan hingga ribuan kontak pelanggan, reseller, dan instansi.',
      'Otomatis memindahkan profil harga saat memilih pelanggan Reseller/Instansi.',
      'Sinkronisasi lintas perangkat Cloud untuk seluruh kasir Anda.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  customer_auto_switch: {
    key: 'customer_auto_switch',
    requiredTier: 'institution',
    title: 'Auto-Switch Profil Harga Pelanggan',
    subtitle: 'Pindahkan daftar harga otomatis saat memilih pelanggan Reseller, Mahasiswa, atau Instansi.',
    mechanismSummary:
      'Tautkan profil tarif khusus ke masing-masing pelanggan agar kasir baru tidak pernah salah memberikan harga ke reseller atau klien tetap.',
    benefits: [
      'Tautkan profil harga bawaan langsung pada kartu profil tiap pelanggan.',
      'Meja kasir otomatis beralih ke tarif yang sesuai begitu pelanggan dipilih.',
      'Menjaga konsistensi harga grosir dan mencegah kesalahan diskon kasir.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  repeat_order: {
    key: 'repeat_order',
    requiredTier: 'pro',
    title: 'Order Ulang 1-Klik dari Riwayat',
    subtitle: 'Isi ulang data pelanggan, profil harga, dan catatan pesanan lama dalam sekejap.',
    mechanismSummary:
      'Mempercepat layanan pelanggan tetap yang sering mencetak ulang dokumen serupa tanpa mengisi ulang formulir kasir dari awal.',
    benefits: [
      'Salin otomatis data pelanggan, profil harga, dan biaya tambahan ke kasir.',
      'Mempercepat repeat order untuk klien rutin dan pelanggan langganan.',
      'Langsung siap mengunggah file revisi terbaru milik pelanggan.',
    ],
    ctaLabel: 'Aktifkan Order Ulang 1-Klik',
  },
  owner_pin_hpp: {
    key: 'owner_pin_hpp',
    requiredTier: 'institution',
    title: 'Mode Pemilik Ber-PIN, Matriks HPP & Margin Live',
    subtitle: 'Lindungi data modal kertas, tinta, jilid, dan estimasi laba bersih dari layar kasir.',
    mechanismSummary:
      'Kunci seluruh angka HPP dan laba bersih di balik PIN rahasia 4–6 digit yang terenkripsi SHA-256 sehingga kasir hanya melihat harga jual.',
    benefits: [
      'PIN rahasia pemilik terenkripsi (SHA-256) dengan tombol kunci instan 1-klik.',
      'Atur modal HPP per lembar kertas, tinta per tier warna, dan biaya jilid.',
      'Pantau estimasi laba bersih dan persentase margin tiap transaksi secara live.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  analytics_report: {
    key: 'analytics_report',
    requiredTier: 'pro',
    title: 'Laporan Keuangan & Grafik Omzet Harian',
    subtitle: 'Pantau performa omzet, piutang belum lunas, dan rincian metode pembayaran toko.',
    mechanismSummary:
      'Paket Pro membuka Ringkasan Omzet harian dan metode bayar; Paket Instansi membuka analisis Laba Bersih, HPP, Margin, serta Ekspor Excel/CSV.',
    benefits: [
      'Filter periode Hari Ini, 7 Hari, Bulan Ini, atau Semua Transaksi.',
      'Grafik batang harian dan distribusi Tunai, QRIS, serta Transfer Bank.',
      'Pantau daftar piutang DP yang belum lunas dalam satu tampilan rapi.',
    ],
    ctaLabel: 'Buka Laporan Keuangan',
  },
  analytics_profit_export: {
    key: 'analytics_profit_export',
    requiredTier: 'institution',
    title: 'Analisis Laba Bersih, HPP & Ekspor Excel/CSV',
    subtitle: 'Buka metrik profitabilitas pemilik dan unduh pembukuan siap olah dalam 1 klik.',
    mechanismSummary:
      'Dilindungi PIN Mode Pemilik agar data margin usaha tetap rahasia, lengkap dengan grafik Omzet vs Laba dan ekspor pembukuan ke Excel (.xlsx) & CSV.',
    benefits: [
      'Tampilkan KPI Laba Bersih, Total HPP, dan persentase Margin per periode.',
      'Grafik perbandingan Omzet vs Laba harian untuk evaluasi bisnis.',
      'Ekspor buku besar transaksi lengkap ke format Excel (.xlsx) dan CSV.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  ui_mode_full: {
    key: 'ui_mode_full',
    requiredTier: 'pro',
    title: 'Mode Tampilan Lengkap (Meja Kasir Profesional)',
    subtitle: 'Buka seluruh tombol kerja percetakan, tab Pelanggan (CRM), dan Laporan Omzet.',
    mechanismSummary:
      'Akun Gratis memakai Mode Sederhana yang ringkas. Upgrade ke Pro untuk beralih bebas antara Mode Sederhana saat jam ramai dan Mode Lengkap untuk operasional penuh.',
    benefits: [
      'Menampilkan Preset 1-Klik, Smart Split PDF, Preflight Kertas, dan Jasa Potong/Edit.',
      'Membuka kontrol Biaya Express, Diskon Kasir, Status DP/Lunas, dan Struk Thermal.',
      'Menampilkan tab Daftar Pelanggan (CRM), Ringkasan Omzet, dan semua sub-tab Pengaturan.',
    ],
    ctaLabel: 'Buka Mode Lengkap (Pro)',
  },
  ui_mode_custom: {
    key: 'ui_mode_custom',
    requiredTier: 'institution',
    title: 'Mode Tampilan Kustom (Pilih Tombol & Fitur Sendiri)',
    subtitle: 'Racik tampilan meja kasir sesuai SOP toko Anda dan sinkronkan ke semua perangkat.',
    mechanismSummary:
      'Khusus paket Instansi / Percetakan: centang atau sembunyikan hingga 30 tombol/fitur di seluruh halaman Kalkulator Cetak, dengan opsi kunci perubahan memakai PIN Pemilik.',
    benefits: [
      'Pilih persis tombol dan tab apa saja yang boleh tampil untuk kasir harian.',
      'Tersimpan di Cloud Firestore sehingga tampilan seragam di semua komputer kasir.',
      'Opsi kunci PIN Pemilik agar konfigurasi tampilan tidak diubah secara tidak sengaja.',
    ],
    ctaLabel: 'Upgrade ke Instansi / Percetakan',
  },
  ai_document_analysis: {
    key: 'ai_document_analysis',
    requiredTier: 'pro',
    title: 'Analisis & Optimasi Dokumen AI',
    subtitle: 'Khusus pelanggan aktif paket Pro dan Instansi/Percetakan (termasuk kuota harian/bulanan & opsi Add-On permanen).',
    mechanismSummary:
      'AI memeriksa halaman dokumen Anda untuk menyaring salah deteksi warna akibat kertas scan/bayangan foto, mendeteksi halaman kosong & masalah preflight, merekomendasikan paket cetak sesuai profil harga toko, serta menyusun catatan SPK operator.',
    benefits: [
      'Filter salah deteksi warna (scan kekuningan, bayangan foto HP, watermark tipis) dengan koreksi 1-klik.',
      'Audit preflight otomatis (halaman kosong, blur, margin mepet) & rekomendasi kertas/jilid dari tarif toko Anda.',
      'Kuota bawaan Pro & Instansi + diskon eksklusif 5% (Pro) dan 10% (Instansi) saat membeli Add-On kuota permanen.',
    ],
    ctaLabel: 'Upgrade ke Paket Pro / Instansi',
  },
};
