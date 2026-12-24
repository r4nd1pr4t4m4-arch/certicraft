export type PrintWorkbenchTab =
  | 'calculator'
  | 'pricing'
  | 'history'
  | 'customers'
  | 'analytics';

export type PrintSettingsSection =
  | 'general'
  | 'papers'
  | 'quality_nup'
  | 'cover_finishing'
  | 'cut_edit'
  | 'color'
  | 'branding_pos'
  | 'owner_hpp';

export type CertificateEditorTab = 'design' | 'data' | 'export';

export type PhotoEditorTab = 'photos' | 'paper';

export type CalendarEditorTab = 'format' | 'calendar' | 'notes' | 'media' | 'design';

export type AdminTab =
  | 'payments'
  | 'payouts'
  | 'gallery'
  | 'vouchers'
  | 'pricing'
  | 'legal'
  | 'referrals'
  | 'customers';

export interface NavigateOptions {
  /** Use history.replaceState instead of pushState (for automatic fallbacks/normalization). */
  replace?: boolean;
  /** Keep current scroll position instead of scrolling to top (ideal for in-editor tab switches). */
  preserveScroll?: boolean;
}

export type AppNavigate = (path: string, options?: NavigateOptions) => void;

export type AppRoute =
  | { page: 'home'; canonicalPath?: string; shouldCanonicalize?: boolean }
  | { page: 'dashboard'; canonicalPath?: string; shouldCanonicalize?: boolean }
  | { page: 'gallery' }
  | { page: 'creator' }
  | { page: 'brand_kit' }
  | { page: 'team' }
  | { page: 'integrations' }
  | {
      page: 'editor';
      templateId: string;
      tab: CertificateEditorTab;
      canonicalPath: string;
      shouldCanonicalize?: boolean;
    }
  | {
      page: 'calendar_editor';
      templateId: string;
      tab: CalendarEditorTab;
      canonicalPath: string;
      shouldCanonicalize?: boolean;
    }
  | {
      page: 'photo_editor';
      templateId: string;
      tab: PhotoEditorTab;
      canonicalPath: string;
      shouldCanonicalize?: boolean;
    }
  | {
      page: 'print_calculator';
      tab: PrintWorkbenchTab;
      settingsSection: PrintSettingsSection;
      canonicalPath: string;
      shouldCanonicalize?: boolean;
    }
  | { page: 'pricing' }
  | { page: 'wallet' }
  | { page: 'history' }
  | {
      page: 'admin';
      tab: AdminTab;
      canonicalPath: string;
      shouldCanonicalize?: boolean;
    }
  | { page: 'verify'; code: string }
  | { page: 'portal'; slug: string }
  | { page: 'payment_success' }
  | { page: 'payment_failed' }
  | { page: 'terms' }
  | { page: 'privacy' }
  | { page: 'security' };

// ============================================================================
// Slug Maps (Indonesian clean sub-paths)
// ============================================================================

const PRINT_TAB_TO_SLUG: Record<PrintWorkbenchTab, string> = {
  calculator: '',
  pricing: 'harga-toko',
  history: 'riwayat',
  customers: 'pelanggan',
  analytics: 'laporan',
};

const PRINT_SLUG_TO_TAB: Record<string, PrintWorkbenchTab> = {
  '': 'calculator',
  kalkulator: 'calculator',
  kasir: 'calculator',
  'harga-toko': 'pricing',
  harga: 'pricing',
  riwayat: 'history',
  pelanggan: 'customers',
  laporan: 'analytics',
};

const PRINT_SETTINGS_TO_SLUG: Record<PrintSettingsSection, string> = {
  general: 'umum',
  papers: 'kertas',
  quality_nup: 'kualitas-nup',
  cover_finishing: 'cover-finishing',
  cut_edit: 'potong-edit',
  color: 'kalibrasi-warna',
  branding_pos: 'branding-pos',
  owner_hpp: 'hpp-pin',
};

const PRINT_SLUG_TO_SETTINGS: Record<string, PrintSettingsSection> = {
  '': 'general',
  umum: 'general',
  kertas: 'papers',
  'kualitas-nup': 'quality_nup',
  'cover-finishing': 'cover_finishing',
  'potong-edit': 'cut_edit',
  'kalibrasi-warna': 'color',
  'branding-pos': 'branding_pos',
  'hpp-pin': 'owner_hpp',
};

const CERT_TAB_TO_SLUG: Record<CertificateEditorTab, string> = {
  design: 'desain',
  data: 'data',
  export: 'ekspor',
};

const CERT_SLUG_TO_TAB: Record<string, CertificateEditorTab> = {
  desain: 'design',
  design: 'design',
  data: 'data',
  ekspor: 'export',
  export: 'export',
};

const PHOTO_TAB_TO_SLUG: Record<PhotoEditorTab, string> = {
  photos: 'foto',
  paper: 'kertas',
};

const PHOTO_SLUG_TO_TAB: Record<string, PhotoEditorTab> = {
  foto: 'photos',
  photos: 'photos',
  kertas: 'paper',
  paper: 'paper',
};

const CALENDAR_TAB_TO_SLUG: Record<CalendarEditorTab, string> = {
  format: 'format',
  calendar: 'kalender',
  notes: 'catatan',
  media: 'media',
  design: 'desain',
};

const CALENDAR_SLUG_TO_TAB: Record<string, CalendarEditorTab> = {
  format: 'format',
  kalender: 'calendar',
  calendar: 'calendar',
  catatan: 'notes',
  notes: 'notes',
  media: 'media',
  desain: 'design',
  design: 'design',
};

const ADMIN_TAB_TO_SLUG: Record<AdminTab, string> = {
  payments: 'pembayaran',
  payouts: 'pencairan',
  gallery: 'galeri',
  vouchers: 'voucher',
  pricing: 'harga',
  legal: 'legal',
  referrals: 'referral',
  customers: 'pelanggan',
};

const ADMIN_SLUG_TO_TAB: Record<string, AdminTab> = {
  pembayaran: 'payments',
  payments: 'payments',
  'pembayaran-topup': 'payments',
  topup: 'payments',
  pencairan: 'payouts',
  payouts: 'payouts',
  'pencairan-kreator': 'payouts',
  galeri: 'gallery',
  gallery: 'gallery',
  'kurasi-galeri': 'gallery',
  voucher: 'vouchers',
  vouchers: 'vouchers',
  kupon: 'vouchers',
  'voucher-kupon': 'vouchers',
  harga: 'pricing',
  pricing: 'pricing',
  tarif: 'pricing',
  'harga-kuota': 'pricing',
  legal: 'legal',
  'hapus-akun': 'legal',
  'legal-hapus-akun': 'legal',
  referral: 'referrals',
  referrals: 'referrals',
  pelanggan: 'customers',
  customers: 'customers',
  'pelanggan-bonus': 'customers',
};

// ============================================================================
// Route Builders
// ============================================================================

export function buildPrintCalculatorRoute(
  tab: PrintWorkbenchTab = 'calculator',
  settingsSection: PrintSettingsSection = 'general'
): string {
  if (tab === 'calculator') return '/kalkulator-cetak';
  if (tab === 'pricing') {
    const subSlug = PRINT_SETTINGS_TO_SLUG[settingsSection] ?? 'umum';
    return `/kalkulator-cetak/harga-toko/${subSlug}`;
  }
  return `/kalkulator-cetak/${PRINT_TAB_TO_SLUG[tab]}`;
}

export function buildCertificateEditorRoute(
  templateId: string,
  tab: CertificateEditorTab = 'design'
): string {
  return `/editor/${encodeURIComponent(templateId)}/${CERT_TAB_TO_SLUG[tab]}`;
}

export function buildPhotoEditorRoute(
  templateId: string,
  tab: PhotoEditorTab = 'photos'
): string {
  return `/foto/${encodeURIComponent(templateId)}/${PHOTO_TAB_TO_SLUG[tab]}`;
}

export function buildCalendarEditorRoute(
  templateId: string,
  tab: CalendarEditorTab = 'format'
): string {
  return `/kalender/${encodeURIComponent(templateId)}/${CALENDAR_TAB_TO_SLUG[tab]}`;
}

export function buildAdminRoute(tab: AdminTab = 'payments'): string {
  return `/admin/${ADMIN_TAB_TO_SLUG[tab] ?? 'pembayaran'}`;
}

// ============================================================================
// Route Parser
// ============================================================================

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseAppRoute(pathname: string): AppRoute {
  const path = pathname.replace(/\/+$/, '') || '/';

  // 1. Studio Sertifikat / Piagam: /editor/:templateId(/:tab)
  const editorMatch = /^\/editor\/([^/]+)(?:\/([^/]+))?(?:\/.*)?$/.exec(path);
  if (editorMatch?.[1]) {
    const templateId = safeDecode(editorMatch[1]);
    const rawSlug = (editorMatch[2] ?? '').toLowerCase();
    const mappedTab = rawSlug ? CERT_SLUG_TO_TAB[rawSlug] : undefined;
    const tab: CertificateEditorTab = mappedTab ?? 'design';
    const canonicalPath = buildCertificateEditorRoute(templateId, tab);
    return {
      page: 'editor',
      templateId,
      tab,
      canonicalPath,
      shouldCanonicalize: path !== canonicalPath,
    };
  }

  // 2. Generator Kalender: /kalender/:templateId(/:tab)
  const calendarMatch = /^\/kalender\/([^/]+)(?:\/([^/]+))?(?:\/.*)?$/.exec(path);
  if (calendarMatch?.[1]) {
    const templateId = safeDecode(calendarMatch[1]);
    const rawSlug = (calendarMatch[2] ?? '').toLowerCase();
    const mappedTab = rawSlug ? CALENDAR_SLUG_TO_TAB[rawSlug] : undefined;
    const tab: CalendarEditorTab = mappedTab ?? 'format';
    const canonicalPath = buildCalendarEditorRoute(templateId, tab);
    return {
      page: 'calendar_editor',
      templateId,
      tab,
      canonicalPath,
      shouldCanonicalize: path !== canonicalPath,
    };
  }

  // 3. Layout Pas Foto: /foto/:templateId(/:tab)
  const photoMatch = /^\/foto\/([^/]+)(?:\/([^/]+))?(?:\/.*)?$/.exec(path);
  if (photoMatch?.[1]) {
    const templateId = safeDecode(photoMatch[1]);
    const rawSlug = (photoMatch[2] ?? '').toLowerCase();
    const mappedTab = rawSlug ? PHOTO_SLUG_TO_TAB[rawSlug] : undefined;
    const tab: PhotoEditorTab = mappedTab ?? 'photos';
    const canonicalPath = buildPhotoEditorRoute(templateId, tab);
    return {
      page: 'photo_editor',
      templateId,
      tab,
      canonicalPath,
      shouldCanonicalize: path !== canonicalPath,
    };
  }

  // 4. Kalkulator Cetak: /kalkulator-cetak(/:tab(/:subtab))
  if (path === '/kalkulator-cetak' || path.startsWith('/kalkulator-cetak/')) {
    const rest = path.slice('/kalkulator-cetak'.length).replace(/^\/+/, '');
    const segments = rest ? rest.split('/').map((s) => s.toLowerCase()) : [];
    const firstSeg = segments[0] ?? '';
    const secondSeg = segments[1] ?? '';

    const mappedTab = PRINT_SLUG_TO_TAB[firstSeg];
    const tab: PrintWorkbenchTab = mappedTab ?? 'calculator';

    let settingsSection: PrintSettingsSection = 'general';
    if (tab === 'pricing') {
      settingsSection = PRINT_SLUG_TO_SETTINGS[secondSeg] ?? 'general';
    }

    const canonicalPath = buildPrintCalculatorRoute(tab, settingsSection);
    // Keep /kalkulator-cetak/kalkulator alias working smoothly while normalizing unknown or bare pricing paths
    const shouldCanonicalize =
      path !== canonicalPath &&
      (mappedTab === undefined ||
        segments.length > (tab === 'pricing' ? 2 : 1) ||
        (tab === 'pricing' && secondSeg !== '' && PRINT_SLUG_TO_SETTINGS[secondSeg] === undefined) ||
        (tab === 'pricing' && secondSeg === ''));

    return {
      page: 'print_calculator',
      tab,
      settingsSection,
      canonicalPath,
      shouldCanonicalize,
    };
  }

  // 5. Public & Utility Routes
  const verifyMatch = /^\/verify\/([^/]+)$/.exec(path);
  if (verifyMatch?.[1]) {
    return { page: 'verify', code: safeDecode(verifyMatch[1]) };
  }

  const portalMatch = /^\/portal\/([^/]+)$/.exec(path);
  if (portalMatch?.[1]) {
    return { page: 'portal', slug: safeDecode(portalMatch[1]) };
  }

  const claimMatch = /^\/klaim\/([^/]+)$/.exec(path);
  if (claimMatch?.[1]) {
    return { page: 'portal', slug: safeDecode(claimMatch[1]) };
  }

  if (path === '/galeri') return { page: 'gallery' };
  if (path === '/kreator') return { page: 'creator' };
  if (path === '/brand-kit') return { page: 'brand_kit' };
  if (path === '/tim') return { page: 'team' };
  if (path === '/integrasi') return { page: 'integrations' };
  if (path === '/paket') return { page: 'pricing' };
  if (path === '/dompet') return { page: 'wallet' };
  if (path === '/riwayat') return { page: 'history' };
  if (path === '/admin' || path.startsWith('/admin/')) {
    const rest = path.slice('/admin'.length).replace(/^\/+/, '');
    const segments = rest ? rest.split('/').map((s) => s.toLowerCase()) : [];
    const rawSlug = segments[0] ?? '';
    const mappedTab = rawSlug ? ADMIN_SLUG_TO_TAB[rawSlug] : undefined;
    const tab: AdminTab = mappedTab ?? 'payments';
    const canonicalPath = buildAdminRoute(tab);
    return {
      page: 'admin',
      tab,
      canonicalPath,
      shouldCanonicalize: path !== canonicalPath,
    };
  }
  if (path === '/payment/success' || path === '/pembayaran/berhasil') {
    return { page: 'payment_success' };
  }
  if (path === '/payment/failed' || path === '/pembayaran/gagal') {
    return { page: 'payment_failed' };
  }
  if (path === '/terms') return { page: 'terms' };
  if (path === '/privacy') return { page: 'privacy' };
  if (path === '/security') return { page: 'security' };

  if (path === '/studio') return { page: 'dashboard' };
  if (path === '/dashboard') {
    return { page: 'dashboard', canonicalPath: '/studio', shouldCanonicalize: true };
  }
  if (path === '/beranda') {
    return { page: 'home', canonicalPath: '/', shouldCanonicalize: true };
  }
  if (path === '/') return { page: 'home' };

  return { page: 'home', canonicalPath: '/', shouldCanonicalize: true };
}

// ============================================================================
// Dynamic Document Title Helper
// ============================================================================

const PRINT_TAB_TITLES: Record<PrintWorkbenchTab, string> = {
  calculator: 'Meja Kasir · Kalkulator Cetak',
  pricing: 'Harga & Toko · Kalkulator Cetak',
  history: 'Riwayat Transaksi · Kalkulator Cetak',
  customers: 'Daftar Pelanggan · Kalkulator Cetak',
  analytics: 'Laporan Keuangan · Kalkulator Cetak',
};

const PRINT_SETTINGS_TITLES: Record<PrintSettingsSection, string> = {
  general: 'Umum & Pembulatan',
  papers: 'Kertas & Warna',
  quality_nup: 'Kualitas & N-up',
  cover_finishing: 'Cover & Finishing',
  cut_edit: 'Potong & Edit File',
  color: 'Kalibrasi Warna',
  branding_pos: 'Branding & Preset',
  owner_hpp: 'Mode Pemilik: HPP & PIN',
};

const CERT_TAB_TITLES: Record<CertificateEditorTab, string> = {
  design: 'Desain Kanvas · Studio Sertifikat',
  data: 'Isi Data Peserta · Studio Sertifikat',
  export: 'Ekspor HD · Studio Sertifikat',
};

const PHOTO_TAB_TITLES: Record<PhotoEditorTab, string> = {
  photos: 'Grup Foto · Layout Pas Foto',
  paper: 'Kertas & Potong · Layout Pas Foto',
};

const CALENDAR_TAB_TITLES: Record<CalendarEditorTab, string> = {
  format: 'Format & Kertas · Generator Kalender',
  calendar: 'Sistem Kalender · Generator Kalender',
  notes: 'Libur & Catatan · Generator Kalender',
  media: 'Media & Foto · Generator Kalender',
  design: 'Tema & Desain · Generator Kalender',
};

const ADMIN_TAB_TITLES: Record<AdminTab, string> = {
  payments: 'Pembayaran & Top-Up · Panel Admin',
  payouts: 'Pencairan Kreator · Panel Admin',
  gallery: 'Kurasi Galeri · Panel Admin',
  vouchers: 'Voucher & Kupon · Panel Admin',
  pricing: 'Harga & Kuota Cloud · Panel Admin',
  legal: 'Legal & Hapus Akun · Panel Admin',
  referrals: 'Referral · Panel Admin',
  customers: 'Pelanggan & Bonus · Panel Admin',
};

export function getRouteDocumentTitle(route: AppRoute): string {
  const brand = 'myCertiCraft';
  switch (route.page) {
    case 'print_calculator':
      if (route.tab === 'pricing') {
        return `${PRINT_SETTINGS_TITLES[route.settingsSection]} · Harga & Toko — ${brand}`;
      }
      return `${PRINT_TAB_TITLES[route.tab]} — ${brand}`;
    case 'editor':
      return `${CERT_TAB_TITLES[route.tab]} — ${brand}`;
    case 'photo_editor':
      return `${PHOTO_TAB_TITLES[route.tab]} — ${brand}`;
    case 'calendar_editor':
      return `${CALENDAR_TAB_TITLES[route.tab]} — ${brand}`;
    case 'gallery':
      return `Galeri Publik — ${brand}`;
    case 'creator':
      return `Analitik Kreator — ${brand}`;
    case 'brand_kit':
      return `Brand Kit — ${brand}`;
    case 'team':
      return `Ruang Tim — ${brand}`;
    case 'integrations':
      return `Integrasi — ${brand}`;
    case 'pricing':
      return `Paket & Add-On — ${brand}`;
    case 'wallet':
      return `Saldo & Referral — ${brand}`;
    case 'history':
      return `Riwayat Terbit — ${brand}`;
    case 'admin':
      return `${ADMIN_TAB_TITLES[route.tab]} — ${brand}`;
    case 'verify':
      return `Verifikasi Sertifikat — ${brand}`;
    case 'portal':
      return `Portal Klaim Sertifikat — ${brand}`;
    case 'payment_success':
      return `Pembayaran Berhasil — ${brand}`;
    case 'payment_failed':
      return `Pembayaran Gagal — ${brand}`;
    case 'terms':
      return `Syarat & Ketentuan — ${brand}`;
    case 'privacy':
      return `Kebijakan Privasi — ${brand}`;
    case 'security':
      return `Keamanan Data — ${brand}`;
    case 'dashboard':
      return `Studio Desain — ${brand}`;
    case 'home':
    default:
      return `${brand} — Studio Sertifikat, Kalender, Pas Foto & Kalkulator Cetak`;
  }
}
