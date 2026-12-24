import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  FileSpreadsheet,
  Globe,
  Layers,
  Loader2,
  Lock,
  LogIn,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { formatIdr, formatMb } from '@/src/lib/cloud/pricing-engine';
import {
  listFeaturedPublicTemplates,
  PUBLIC_TEMPLATE_CATEGORIES,
} from '@/src/lib/cloud/public-gallery-service';
import {
  evaluateRouteAccess,
  isSafeImageSrc,
  type RouteAccessPolicy,
} from '@/src/lib/auth/rbac';
import type { PublicTemplateRecord } from '@/src/types/cloud';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

interface HeroSampleRecipient {
  id: string;
  shortLabel: string;
  name: string;
  role: string;
  eventTitle: string;
  issuer: string;
  dateLabel: string;
  serialCode: string;
  verifyCode: string;
  qrSeed: number;
}

interface AccessGateState {
  targetPath: string;
  policy: RouteAccessPolicy;
  requiredTier?: 'pro' | 'institution';
}

const HERO_SAMPLES: HeroSampleRecipient[] = [
  {
    id: 'nadia',
    shortLabel: 'Peserta #01',
    name: 'Dr. Nadia Kusuma, M.Kom.',
    role: 'Pemakalah Utama',
    eventTitle: 'Simposium Nasional Transformasi Digital Pendidikan 2026',
    issuer: 'Lembaga Sertifikasi & Pelatihan Nusantara',
    dateLabel: '18 Mei 2026',
    serialCode: 'NO. 0148/SNTD/V/2026',
    verifyCode: 'MCC-26-8419A',
    qrSeed: 17,
  },
  {
    id: 'raka',
    shortLabel: 'Peserta #02',
    name: 'Raka Pratama, S.T.',
    role: 'Peserta Terbaik · Predikat Sangat Memuaskan',
    eventTitle: 'Pelatihan Manajemen Proyek & Otomasi Dokumen Batch IV',
    issuer: 'Akademi Kompetensi Profesional Indonesia',
    dateLabel: '24 Mei 2026',
    serialCode: 'NO. 0294/AKPI/V/2026',
    verifyCode: 'MCC-26-5920C',
    qrSeed: 31,
  },
  {
    id: 'siti',
    shortLabel: 'Peserta #03',
    name: 'Siti Rahmawati, S.Pd.',
    role: 'Juara I Kategori Inovasi Pembelajaran',
    eventTitle: 'Olimpiade Karya Pendidik Nasional 2026',
    issuer: 'Direktorat Pengembangan Profesi Guru',
    dateLabel: '02 Juni 2026',
    serialCode: 'NO. 0072/OKPN/VI/2026',
    verifyCode: 'MCC-26-3104F',
    qrSeed: 43,
  },
];

const WORKFLOW_STEPS = [
  {
    number: '01.',
    title: 'Pilih atau rancang template',
    description:
      'Mulai dari kanvas kosong, unggah desain latar belakang milik instansi, atau gunakan template siap pakai dari Galeri Publik lengkap dengan palet Brand Kit.',
  },
  {
    number: '02.',
    title: 'Impor data peserta massal',
    description:
      'Unggah daftar peserta dari berkas CSV atau Excel. Petakan kolom nama, nomor seri, nilai, hingga foto peserta ke tiap elemen kanvas lalu pratinjau hasilnya.',
  },
  {
    number: '03.',
    title: 'Terbitkan, verifikasi QR & kirim',
    description:
      'Unduh PDF/ZIP resolusi tinggi atau terbitkan ke Cloud untuk mengaktifkan kode QR verifikasi keaslian, Portal Klaim peserta, dan kirim massal via WA atau Email.',
  },
];

const BULK_PREVIEW_ROWS = [
  { nama: 'Dr. Nadia Kusuma', nomor: '0148/SNTD/2026', status: 'Siap PDF' },
  { nama: 'Raka Pratama, S.T.', nomor: '0294/AKPI/2026', status: 'Siap PDF' },
  { nama: 'Siti Rahmawati', nomor: '0072/OKPN/2026', status: 'Siap PDF' },
];

const FAQ_ITEMS = [
  {
    q: 'Apakah myCertiCraft bisa langsung dicoba tanpa login atau berlangganan?',
    a: 'Ya. Anda dapat langsung membuka Studio, merancang sertifikat, mengimpor data CSV, dan mengekspor hasil secara gratis di peramban. Login Google hanya diperlukan jika Anda ingin menyinkronkan template ke Cloud, menerbitkan verifikasi QR online, atau memakai kalkulator percetakan.',
  },
  {
    q: 'Bagaimana cara kerja verifikasi kode QR dan Portal Klaim peserta?',
    a: 'Saat batch sertifikat diterbitkan ke Cloud, setiap peserta otomatis mendapatkan kode verifikasi unik. Memindai QR pada sertifikat akan membuka halaman verifikasi resmi yang menampilkan status keaslian dokumen, dan peserta juga bisa mengunduh ulang sertifikatnya sendiri melalui tautan Portal Klaim.',
  },
  {
    q: 'Apakah mendukung cetak massal ratusan peserta sekaligus dan transkrip 2 halaman?',
    a: 'Mendukung penuh. Editor mendukung template multi-halaman (misalnya halaman depan sertifikat dan halaman belakang daftar nilai/materi), tabel dinamis, serta ekspor ke satu berkas PDF siap cetak maupun arsip ZIP terpisah per peserta.',
  },
  {
    q: 'Apakah tersedia fitur untuk usaha percetakan atau panitia instansi besar?',
    a: 'Ya. Tersedia Kalkulator Cetak & Meja Kasir (lengkap dengan hitung N-up, finishing, HPP, dan cetak nota), Generator Kalender, Layout Pas Foto, serta Ruang Kerja Tim khusus Paket Instansi dengan peran Desainer, Operator, Approver, dan Custom Domain verifikasi.',
  },
  {
    q: 'Bagaimana metode pembayaran untuk upgrade paket Pro atau Instansi?',
    a: 'Pembayaran dapat dilakukan melalui transfer bank manual, QRIS, maupun pembayaran otomatis, serta mendukung pemotongan Saldo Akun, kupon promo, dan kode voucher aktivasi.',
  },
  {
    q: 'Bagaimana keamanan data peserta dan kredensial gateway WhatsApp/Email?',
    a: 'Data peserta lokal tetap tersimpan di peramban Anda selama belum diterbitkan ke Cloud. Kredensial gateway WhatsApp maupun SMTP/Email yang Anda hubungkan dienkripsi dengan AES-256-GCM di server, dan penghapusan akun didukung sesuai ketentuan UU PDP.',
  },
];

function DeterministicQrSvg({ seed }: { seed: number }) {
  const size = 15;
  const cells: Array<{ x: number; y: number }> = [];

  const isFinder = (r: number, c: number) =>
    (r < 5 && c < 5) || (r < 5 && c >= size - 5) || (r >= size - 5 && c < 5);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFinder(r, c)) continue;
      const hash = ((r * 37 + c * 17 + seed * 13) ^ (r * c + seed * 7)) % 11;
      if (hash < 5) {
        cells.push({ x: c, y: r });
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-14 w-14 shrink-0 text-zinc-900 dark:text-zinc-100"
      aria-hidden="true"
    >
      {/* Top-left finder */}
      <rect x="0" y="0" width="5" height="5" fill="currentColor" />
      <rect x="1" y="1" width="3" height="3" className="fill-white dark:fill-[#131720]" />
      <rect x="2" y="2" width="1" height="1" fill="currentColor" />

      {/* Top-right finder */}
      <rect x={size - 5} y="0" width="5" height="5" fill="currentColor" />
      <rect x={size - 4} y="1" width="3" height="3" className="fill-white dark:fill-[#131720]" />
      <rect x={size - 3} y="2" width="1" height="1" fill="currentColor" />

      {/* Bottom-left finder */}
      <rect x="0" y={size - 5} width="5" height="5" fill="currentColor" />
      <rect x="1" y={size - 4} width="3" height="3" className="fill-white dark:fill-[#131720]" />
      <rect x="2" y={size - 3} width="1" height="1" fill="currentColor" />

      {/* Data modules */}
      {cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x}
          y={cell.y}
          width="0.92"
          height="0.92"
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

function safeNonNegativeNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const pricing = useAccountStore((s) => s.pricing);
  const loadingAccount = useAccountStore((s) => s.loadingAccount);
  const signingIn = useAccountStore((s) => s.signingIn);
  const sessionError = useAccountStore((s) => s.sessionError);
  const clearSessionError = useAccountStore((s) => s.clearSessionError);
  const refreshAccount = useAccountStore((s) => s.refreshAccount);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const toast = useUiStore((s) => s.toast);

  const [sampleIdx, setSampleIdx] = useState(0);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('yearly');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const [featuredTemplates, setFeaturedTemplates] = useState<PublicTemplateRecord[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(true);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, true>>({});
  const galleryRequestSeqRef = useRef(0);

  const [accessGate, setAccessGate] = useState<AccessGateState | null>(null);
  const [gateSigningIn, setGateSigningIn] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const loadGallery = useCallback(async () => {
    const seq = ++galleryRequestSeqRef.current;
    setLoadingGallery(true);
    setGalleryError(null);
    try {
      const list = await listFeaturedPublicTemplates(12);
      if (seq !== galleryRequestSeqRef.current) return;
      const sorted = [...list].sort(
        (a, b) =>
          (safeNonNegativeNumber(b.usageCount) + safeNonNegativeNumber(b.purchaseCount)) -
          (safeNonNegativeNumber(a.usageCount) + safeNonNegativeNumber(a.purchaseCount))
      );
      setFeaturedTemplates(sorted.slice(0, 4));
      setFailedThumbIds({});
    } catch {
      if (seq !== galleryRequestSeqRef.current) return;
      setFeaturedTemplates([]);
      setGalleryError('Gagal memuat kurasi template publik. Periksa koneksi lalu coba lagi.');
    } finally {
      if (seq === galleryRequestSeqRef.current) {
        setLoadingGallery(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadGallery();
    return () => {
      // Invalidate any in-flight gallery request on unmount
      galleryRequestSeqRef.current += 1;
    };
  }, [loadGallery]);

  // Reset gate modal cleanly if user signs in externally (e.g. via header button)
  useEffect(() => {
    if (user && accessGate && !gateSigningIn) {
      setAccessGate(null);
      setGateError(null);
    }
  }, [user, accessGate, gateSigningIn]);

  const activeTier = getEffectiveTier();

  const handleFeatureNavigate = useCallback(
    (targetPath: string) => {
      const check = evaluateRouteAccess(targetPath, {
        authReady,
        user,
        isAdmin,
        tier: activeTier,
      });

      if (check.reason === 'loading') {
        toast(check.message ?? 'Sedang memeriksa sesi akun Anda.', 'info');
        return;
      }

      if (check.reason === 'unauthenticated') {
        setGateError(null);
        setGateSigningIn(false);
        setAccessGate({
          targetPath,
          policy: check.policy,
          requiredTier: check.requiredTier,
        });
        return;
      }

      if (!check.allowed) {
        toast(check.message ?? 'Anda tidak memiliki izin untuk membuka halaman ini.', 'error');
        return;
      }

      onNavigate(targetPath);
    },
    [authReady, user, isAdmin, activeTier, onNavigate, toast]
  );

  const closeAccessGate = useCallback(() => {
    if (gateSigningIn) return;
    setAccessGate(null);
    setGateError(null);
  }, [gateSigningIn]);

  const handleGateSignIn = useCallback(async () => {
    if (!accessGate || gateSigningIn || signingIn) return;
    setGateSigningIn(true);
    setGateError(null);
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser) {
        const destination = accessGate.targetPath;
        setAccessGate(null);
        setGateError(null);
        onNavigate(destination);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Terjadi kendala saat menghubungkan ke Google. Silakan coba lagi.';
      setGateError(message);
    } finally {
      setGateSigningIn(false);
    }
  }, [accessGate, gateSigningIn, signingIn, signInWithGoogle, onNavigate]);

  const handleBannerAction = useCallback(async () => {
    if (user) {
      await refreshAccount();
      return;
    }
    if (signingIn) return;
    try {
      await signInWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Login Google belum berhasil. Silakan coba kembali.';
      toast(message, 'error');
    }
  }, [user, refreshAccount, signingIn, signInWithGoogle, toast]);

  const currentSample = HERO_SAMPLES[sampleIdx] ?? HERO_SAMPLES[0];

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of PUBLIC_TEMPLATE_CATEGORIES) {
      map.set(cat.id, cat.label);
    }
    return map;
  }, []);

  const proMonthly = safeNonNegativeNumber(pricing.proMonthlyIdr);
  const proYearly = safeNonNegativeNumber(pricing.proYearlyIdr);
  const instMonthly = safeNonNegativeNumber(pricing.instMonthlyIdr);
  const instYearly = safeNonNegativeNumber(pricing.instYearlyIdr);
  const freeStorageMb = safeNonNegativeNumber(pricing.freeCloudStorageMb);
  const proStorageMb = safeNonNegativeNumber(pricing.proCloudStorageMb);
  const instStorageMb = safeNonNegativeNumber(pricing.instCloudStorageMb);
  const proMonthlyQuota = safeNonNegativeNumber(pricing.proMonthlyCertQuota);
  const instMonthlyQuota = safeNonNegativeNumber(pricing.instMonthlyCertQuota);

  const proPrice = billingCycle === 'yearly' ? proYearly : proMonthly;
  const instPrice = billingCycle === 'yearly' ? instYearly : instMonthly;
  const proYearlySavingsPct =
    proMonthly > 0
      ? Math.max(0, Math.round((1 - proYearly / (proMonthly * 12)) * 100))
      : 0;

  const isSignInBusy = gateSigningIn || signingIn;

  return (
    <div className="studio-page flex min-h-screen flex-col overflow-x-clip">
      <AppHeader currentPath="/" onNavigate={onNavigate} />

      <main className="flex-1">
        {/* Session / Auth Warning Banner (401 / 403 / Expired Session Recovery) */}
        {sessionError && (
          <div
            role="alert"
            className="border-b border-amber-200/90 bg-amber-50/90 dark:border-amber-900/60 dark:bg-amber-950/35"
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-start gap-2.5 text-[13px] text-amber-950 dark:text-amber-100">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="min-w-0 break-words leading-relaxed">{sessionError}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={loadingAccount || signingIn}
                  onClick={() => void handleBannerAction()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300/90 bg-white px-3 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100 dark:hover:bg-amber-900/50"
                >
                  {loadingAccount || signingIn ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{user ? 'Muat Ulang Sesi' : 'Masuk Ulang'}</span>
                </button>
                <button
                  type="button"
                  onClick={clearSessionError}
                  aria-label="Tutup pemberitahuan sesi"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-amber-700 transition-colors hover:bg-amber-100 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-900/50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 1: HERO EDITORIAL STUDIO + INTERACTIVE CERTIFICATE & QR PREVIEW */}
        <section className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 sm:pt-16 sm:pb-24 lg:px-8 lg:pt-20 lg:pb-28">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Column: Core Proposition */}
            <div className="flex min-w-0 flex-col justify-center lg:col-span-6">
              <p className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400">
                Studio Dokumen Digital{' '}
                <span aria-hidden="true" className="mx-1.5 text-zinc-300 dark:text-zinc-700">
                  ·
                </span>{' '}
                Verifikasi QR{' '}
                <span aria-hidden="true" className="mx-1.5 text-zinc-300 dark:text-zinc-700">
                  ·
                </span>{' '}
                Perangkat Percetakan
              </p>

              <h1 className="mt-4 max-w-xl text-[clamp(2rem,4vw,3.35rem)] leading-[1.09] font-extrabold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
                Rancang, terbitkan, dan verifikasi ribuan sertifikat dalam satu studio.
              </h1>

              <p className="mt-5 max-w-xl text-[15.5px] leading-[1.68] text-zinc-600 dark:text-zinc-400">
                Susun tata letak sertifikat presisi, impor data peserta dari CSV atau Excel,
                terbitkan kode QR verifikasi keaslian, hingga hitung estimasi cetak percetakan—langsung
                di peramban tanpa instalasi perangkat lunak.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/studio')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/80 whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Buka Studio Anda' : 'Mulai Desain Gratis'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/galeri')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-5 text-sm font-semibold text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 whitespace-nowrap shrink-0 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800/80"
                >
                  <span>Jelajahi Galeri Template</span>
                </button>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <span>Bisa langsung dipakai tanpa login</span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span>Ekspor PDF &amp; ZIP resolusi tinggi</span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span>Kesesuaian UU PDP</span>
              </div>
            </div>

            {/* Right Column: Interactive Certificate & QR Live Preview */}
            <div className="min-w-0 lg:col-span-6">
              <div className="studio-surface flex h-full flex-col justify-between rounded-2xl p-4 sm:p-6">
                {/* Interactive Data Merge Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 pb-4 dark:border-zinc-800/80">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Pratinjau Gabung Data &amp; Verifikasi QR
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                      Pilih baris peserta untuk melihat pembaruan otomatis
                    </div>
                  </div>
                  <div
                    role="tablist"
                    aria-label="Pilih contoh peserta sertifikat"
                    className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-xl bg-zinc-200/60 p-1 dark:bg-zinc-900"
                  >
                    {HERO_SAMPLES.map((sample, idx) => {
                      const active = sampleIdx === idx;
                      return (
                        <button
                          key={sample.id}
                          id={`hero-tab-${sample.id}`}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-controls={`hero-tabpanel-${sample.id}`}
                          onClick={() => setSampleIdx(idx)}
                          className={`h-9 shrink-0 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 sm:h-8 ${
                            active
                              ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                          }`}
                        >
                          {sample.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Realistic Editorial Certificate Document Preview */}
                <div
                  role="tabpanel"
                  id={`hero-tabpanel-${currentSample.id}`}
                  aria-labelledby={`hero-tab-${currentSample.id}`}
                  className="mt-5 rounded-xl border border-zinc-200/90 bg-[#FCFBF8] p-4 sm:p-6 dark:border-zinc-800 dark:bg-[#0F131B]"
                >
                  <div className="border border-zinc-300/75 p-4 sm:p-5 dark:border-zinc-700/70">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="break-words text-[11px] font-semibold tracking-[0.14em] text-indigo-700 uppercase dark:text-indigo-400">
                          {currentSample.issuer}
                        </div>
                        <div className="mt-1 break-all font-mono text-[10.5px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {currentSample.serialCode}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
                        A4 · 300 DPI
                      </span>
                    </div>

                    <div className="mt-5 border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
                      <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Sertifikat Penghargaan diberikan kepada
                      </div>
                      <div className="mt-1.5 break-words text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl dark:text-zinc-50">
                        {currentSample.name}
                      </div>
                      <div className="mt-1 break-words text-[13px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {currentSample.role}
                      </div>
                      <p className="mt-2 break-words text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                        Atas partisipasi dan kontribusi pada kegiatan{' '}
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          {currentSample.eventTitle}
                        </span>{' '}
                        yang diselenggarakan pada {currentSample.dateLabel}.
                      </p>
                    </div>

                    <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-zinc-200/80 pt-4 dark:border-zinc-800">
                      <div className="min-w-0">
                        <div className="h-5 w-24 border-b border-zinc-400/70 dark:border-zinc-600" />
                        <div className="mt-1.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                          Ketua Panitia Pelaksana
                        </div>
                        <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                          Tanda tangan digital tervalidasi
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="text-right">
                          <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Terverifikasi</span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            {currentSample.verifyCode}
                          </div>
                          <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                            Pindai QR untuk validasi
                          </div>
                        </div>
                        <div className="rounded-lg border border-zinc-200 bg-white p-1.5 dark:border-zinc-700 dark:bg-[#131720]">
                          <DeterministicQrSvg seed={currentSample.qrSeed} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Merge Token Footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  <span className="min-w-0 break-words font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                    {'{{nama}} · {{peran}} · {{nomor}} · {{qr_verifikasi}}'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/studio')}
                    className="inline-flex min-h-[36px] shrink-0 items-center font-semibold text-indigo-600 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-md px-1 dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    Coba di Kanvas →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: 3-STEP EDITORIAL WORKFLOW */}
        <section className="border-t border-zinc-200/80 py-16 sm:py-20 dark:border-zinc-800/80">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-[-0.025em] text-zinc-950 sm:text-3xl dark:text-zinc-50">
                Dari draf desain hingga ratusan sertifikat terverifikasi dalam tiga langkah.
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                Alur kerja dirancang ringkas agar panitia acara, admin akademik, maupun operator
                percetakan dapat menuntaskan produksi dokumen tanpa mengulang penyuntingan manual.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
              {WORKFLOW_STEPS.map((step) => (
                <div
                  key={step.number}
                  className="border-t border-zinc-200/90 pt-6 dark:border-zinc-800"
                >
                  <div className="font-mono text-sm font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
                    {step.number}
                  </div>
                  <h3 className="mt-2.5 text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[14px] leading-[1.65] text-zinc-600 dark:text-zinc-400">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 3: CORE CAPABILITIES (ASYMMETRIC BENTO GRID) */}
        <section className="border-t border-zinc-200/80 py-16 sm:py-24 dark:border-zinc-800/80">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-[-0.025em] text-zinc-950 sm:text-3xl dark:text-zinc-50">
                  Kapabilitas terpadu untuk produksi sertifikat dan percetakan modern.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Satu ruang kerja yang menyatukan desain dokumen massal, validasi keaslian online,
                  hingga perhitungan harga cetak di meja kasir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/studio')}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start text-[13.5px] font-semibold text-indigo-600 transition-colors hover:text-indigo-700 whitespace-nowrap sm:self-auto dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                <span>Masuk ke Studio</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Bento Card 1: Bulk CSV & Multi-page Precision (7 cols) */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-8 lg:col-span-7">
                <div>
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/45 dark:text-indigo-400">
                    <FileSpreadsheet className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
                    Cetak Massal CSV/Excel &amp; Kanvas Multi-Halaman
                  </h3>
                  <p className="mt-2 max-w-xl text-[14px] leading-[1.65] text-zinc-600 dark:text-zinc-400">
                    Hubungkan kolom tabel peserta langsung ke teks dinamis, nomor urut otomatis,
                    foto peserta, maupun tabel transkrip nilai di halaman kedua. Ekspor ke PDF siap
                    cetak atau bundel ZIP per penerima dengan ketajaman penuh.
                  </p>
                </div>

                {/* Responsive Data Preview: Stacked Cards on Mobile, Aligned Table on Tablet/Desktop */}
                <div className="mt-7 overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-[#0C0F14]/70">
                  {/* Mobile stacked card rows */}
                  <div className="divide-y divide-zinc-200/70 sm:hidden dark:divide-zinc-800/70">
                    {BULK_PREVIEW_ROWS.map((row) => (
                      <div key={row.nomor} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {row.nama}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            {row.nomor}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          {row.status}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Tablet/Desktop 12-column grid table */}
                  <div className="hidden sm:block">
                    <div className="grid grid-cols-12 gap-2 border-b border-zinc-200/80 px-4 py-2.5 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                      <span className="col-span-5">Nama Peserta</span>
                      <span className="col-span-4">Nomor Seri</span>
                      <span className="col-span-3 text-right">Status Ekspor</span>
                    </div>
                    <div className="divide-y divide-zinc-200/70 text-xs dark:divide-zinc-800/70">
                      {BULK_PREVIEW_ROWS.map((row) => (
                        <div key={row.nomor} className="grid grid-cols-12 items-center gap-2 px-4 py-2.5">
                          <span className="col-span-5 truncate font-medium text-zinc-900 dark:text-zinc-100">
                            {row.nama}
                          </span>
                          <span className="col-span-4 truncate font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            {row.nomor}
                          </span>
                          <span className="col-span-3 text-right font-medium text-emerald-700 dark:text-emerald-400">
                            {row.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bento Card 2: QR Verification & Claim Portal (5 cols) */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-8 lg:col-span-5">
                <div>
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                    <QrCode className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
                    Verifikasi QR &amp; Portal Klaim Peserta
                  </h3>
                  <p className="mt-2 text-[14px] leading-[1.65] text-zinc-600 dark:text-zinc-400">
                    Berikan keyakinan penuh kepada penerima dan instansi pemeriksa. Setiap dokumen
                    yang diterbitkan memperoleh halaman verifikasi permanen, mendukung revisi nama
                    maupun pencabutan sertifikat, serta subdomain resmi instansi Anda sendiri.
                  </p>
                </div>

                <div className="mt-7 space-y-2.5 border-t border-zinc-200/80 pt-5 text-[13px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                  <div className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Halaman cek keaslian publik lewat pindai QR</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Peserta dapat mencari &amp; mengunduh mandiri via Portal Klaim</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Dukungan Custom Domain CNAME khusus Paket Instansi</span>
                  </div>
                </div>
              </div>

              {/* Bento Card 3: Print Calculator & Print Tools (5 cols) */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-8 lg:col-span-5">
                <div>
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100">
                    <Calculator className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
                    Kalkulator Cetak, Kalender &amp; Pas Foto
                  </h3>
                  <p className="mt-2 text-[14px] leading-[1.65] text-zinc-600 dark:text-zinc-400">
                    Dirancang pula untuk operasional percetakan harian: hitung estimasi cetak N-up,
                    finishing, HPP mode pemilik, nota pelanggan, sekaligus susun Generator Kalender
                    dan Layout Pas Foto siap potong dalam hitungan detik.
                  </p>
                </div>

                <div className="mt-7 border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => handleFeatureNavigate('/kalkulator-cetak')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-[13px] font-semibold text-indigo-600 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-md dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    <span>Buka Kalkulator Cetak</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Bento Card 4: Distribution & Team Workspace (7 cols) */}
              <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-8 lg:col-span-7">
                <div>
                  <div className="flex items-center gap-2.5">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/45 dark:text-indigo-400">
                      <Send className="h-5 w-5" />
                    </div>
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                      <Users className="h-5 w-5" />
                    </div>
                  </div>
                  <h3 className="mt-5 text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
                    Distribusi Massal WA/Email &amp; Ruang Kerja Tim Instansi
                  </h3>
                  <p className="mt-2 max-w-xl text-[14px] leading-[1.65] text-zinc-600 dark:text-zinc-400">
                    Kirim tautan sertifikat langsung ke ratusan peserta menggunakan gateway WhatsApp
                    (Fonnte, Wablas, Meta Cloud) atau Email (SMTP, Resend, Brevo) milik sendiri
                    dengan enkripsi server AES-256-GCM. Bagi tugas Desainer, Operator Data, dan
                    Approver lengkap dengan Audit Log permanen.
                  </p>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-zinc-200/80 pt-5 text-[13px] dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => handleFeatureNavigate('/integrasi')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 font-semibold text-indigo-600 transition-colors hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-md dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    <span>Pengaturan Gateway WA &amp; Email</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFeatureNavigate('/tim')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 font-semibold text-zinc-700 transition-colors hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-md dark:text-zinc-300 dark:hover:text-zinc-50"
                  >
                    <span>Ruang Kerja Tim</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: LIVE PUBLIC GALLERY SPOTLIGHT */}
        <section className="border-t border-zinc-200/80 py-16 sm:py-24 dark:border-zinc-800/80">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-[-0.025em] text-zinc-950 sm:text-3xl dark:text-zinc-50">
                  Template siap pakai dari Galeri Publik.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Kurasi desain sertifikat dan piagam dari para kreator myCertiCraft yang siap
                  disesuaikan dengan identitas acara maupun lembaga Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/galeri')}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 whitespace-nowrap sm:self-auto dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Lihat Semua Galeri</span>
              </button>
            </div>

            {loadingGallery ? (
              <div
                aria-busy="true"
                aria-label="Memuat kurasi galeri template"
                className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4"
              >
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    className="studio-surface overflow-hidden rounded-2xl p-4"
                  >
                    <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70" />
                    <div className="mt-4 h-4 w-3/4 animate-pulse rounded bg-zinc-200/70 dark:bg-zinc-800/70" />
                    <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-zinc-200/60 dark:bg-zinc-800/60" />
                  </div>
                ))}
              </div>
            ) : galleryError ? (
              <div
                role="alert"
                className="studio-surface mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl p-6 sm:flex-row sm:items-center sm:p-8"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                      Kurasi galeri belum dapat ditampilkan
                    </h3>
                    <p className="mt-1 text-[13.5px] text-zinc-600 dark:text-zinc-400">
                      {galleryError}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void loadGallery()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Muat Ulang Galeri</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/galeri')}
                    className="inline-flex h-10 items-center rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-700/80 dark:bg-[#0C0F14] dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Buka Halaman Galeri
                  </button>
                </div>
              </div>
            ) : featuredTemplates.length > 0 ? (
              <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {featuredTemplates.map((tpl) => {
                  const categoryLabel = categoryLabelMap.get(tpl.category) ?? tpl.category;
                  const canShowThumb =
                    isSafeImageSrc(tpl.thumbnailDataUrl) && !failedThumbIds[tpl.id];
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onNavigate('/galeri')}
                      className="studio-surface group flex min-w-0 flex-col overflow-hidden rounded-2xl text-left transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden border-b border-zinc-200/75 bg-zinc-100/80 p-3 dark:border-zinc-800/80 dark:bg-[#0C0F14]">
                        {canShowThumb ? (
                          <img
                            src={tpl.thumbnailDataUrl}
                            alt={tpl.title || 'Pratinjau template sertifikat'}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedThumbIds((prev) =>
                                prev[tpl.id] ? prev : { ...prev, [tpl.id]: true }
                              )
                            }
                            className="h-full w-full rounded-lg object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-zinc-200/50 text-zinc-400 dark:bg-zinc-900">
                            <Layers className="h-6 w-6" />
                            <span className="text-xs font-medium">{tpl.paperLabel || 'A4'}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-between p-5">
                        <div className="min-w-0">
                          <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            {categoryLabel}
                            <span
                              aria-hidden="true"
                              className="mx-1.5 text-zinc-300 dark:text-zinc-700"
                            >
                              ·
                            </span>
                            {tpl.paperLabel || 'A4'}
                          </div>
                          <h3 className="mt-1.5 line-clamp-1 text-[15px] font-bold text-zinc-950 transition-colors group-hover:text-indigo-600 dark:text-zinc-50 dark:group-hover:text-indigo-400">
                            {tpl.title || 'Template Sertifikat'}
                          </h3>
                        </div>
                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-200/75 pt-3 text-xs dark:border-zinc-800/80">
                          <span className="min-w-0 truncate text-zinc-500 dark:text-zinc-400">
                            {tpl.creatorName || 'Kreator Komunitas'}
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            {tpl.accessType === 'paid'
                              ? formatIdr(safeNonNegativeNumber(tpl.priceIdr))
                              : 'Gratis'}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="studio-surface mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl p-6 sm:flex-row sm:items-center sm:p-8">
                <div>
                  <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                    Jelajahi katalog template komunitas atau terbitkan karya Anda sendiri
                  </h3>
                  <p className="mt-1 text-[13.5px] text-zinc-600 dark:text-zinc-400">
                    Kreator paket Pro &amp; Instansi dapat memublikasikan template sertifikat ke
                    Galeri Publik dan memperoleh komisi penjualan maupun insentif pemakaian.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/galeri')}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
                >
                  <span>Buka Galeri Publik</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* SECTION 5: LIVE PRICING SUMMARY */}
        <section className="border-t border-zinc-200/80 py-16 sm:py-24 dark:border-zinc-800/80">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-[-0.025em] text-zinc-950 sm:text-3xl dark:text-zinc-50">
                  Harga transparan sesuai skala acara dan instansi Anda.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Mulai gratis di peramban, lalu tingkatkan kapan saja saat membutuhkan kuota
                  penerbitan Cloud lebih besar, pengiriman otomatis, atau ruang kerja tim.
                </p>
              </div>

              {/* Billing Cycle Toggle (placed inside pricing section, never in top header) */}
              <div
                role="group"
                aria-label="Pilih siklus penagihan"
                className="inline-flex max-w-full flex-wrap self-start rounded-xl bg-zinc-200/60 p-1 sm:self-auto dark:bg-zinc-900"
              >
                <button
                  type="button"
                  aria-pressed={billingCycle === 'monthly'}
                  onClick={() => setBillingCycle('monthly')}
                  className={`h-10 rounded-lg px-4 text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 sm:h-9 ${
                    billingCycle === 'monthly'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  Bulanan
                </button>
                <button
                  type="button"
                  aria-pressed={billingCycle === 'yearly'}
                  onClick={() => setBillingCycle('yearly')}
                  className={`h-10 rounded-lg px-4 text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 sm:h-9 ${
                    billingCycle === 'yearly'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-50'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  Tahunan{proYearlySavingsPct > 0 ? ` · Hemat ${proYearlySavingsPct}%` : ''}
                </button>
              </div>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Tier 1: Gratis */}
              <div className="studio-surface flex flex-col justify-between rounded-2xl p-6 sm:p-7">
                <div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50">Gratis</div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Untuk panitia mandiri dan kebutuhan desain harian.
                  </p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="font-mono text-3xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
                      Rp0
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">/ selamanya</span>
                  </div>
                  <ul className="mt-6 space-y-2.5 border-t border-zinc-200/80 pt-5 text-[13.5px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Editor kanvas &amp; cetak massal CSV lokal tanpa batas</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Penyimpanan Cloud {formatMb(freeStorageMb)}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Akses template gratis dari Galeri Publik</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/studio')}
                  className="mt-7 h-11 w-full rounded-xl border border-zinc-200/90 bg-white text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 sm:h-10 dark:border-zinc-700/80 dark:bg-[#0C0F14] dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {user ? 'Lanjutkan di Studio' : 'Mulai Gratis di Studio'}
                </button>
              </div>

              {/* Tier 2: Pro (Highlighted Focus) */}
              <div className="studio-surface flex flex-col justify-between rounded-2xl border-indigo-600/80 p-6 ring-1 ring-indigo-600/15 sm:p-7 dark:border-indigo-500/70 dark:ring-indigo-500/20">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                      Pro (Individu &amp; Kreator)
                    </span>
                    <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      Paling Populer
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Untuk penyelenggara rutin, lembaga kursus, dan kreator.
                  </p>
                  <div className="mt-5 flex flex-wrap items-baseline gap-1">
                    <span className="font-mono text-3xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
                      {formatIdr(proPrice)}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      / {billingCycle === 'yearly' ? 'tahun' : 'bulan'}
                    </span>
                  </div>
                  <ul className="mt-6 space-y-2.5 border-t border-zinc-200/80 pt-5 text-[13.5px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>
                        Kuota Cloud {formatMb(proStorageMb)} &amp;{' '}
                        <span className="font-mono tabular-nums">
                          {proMonthlyQuota.toLocaleString('id-ID')}
                        </span>{' '}
                        sertifikat terbit/bulan
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Kirim massal Gateway WhatsApp &amp; Email (BYOK)</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Brand Kit instansi &amp; publikasi template ke Galeri Publik</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/paket')}
                  className="mt-7 h-11 w-full rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 sm:h-10"
                >
                  {user && activeTier === 'pro' ? 'Kelola Paket Pro (Aktif)' : 'Pilih Paket Pro'}
                </button>
              </div>

              {/* Tier 3: Instansi */}
              <div className="studio-surface flex flex-col justify-between rounded-2xl p-6 sm:p-7">
                <div>
                  <div className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                    Instansi &amp; Percetakan
                  </div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Untuk kampus, perusahaan, dinas, dan studio percetakan.
                  </p>
                  <div className="mt-5 flex flex-wrap items-baseline gap-1">
                    <span className="font-mono text-3xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
                      {formatIdr(instPrice)}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      / {billingCycle === 'yearly' ? 'tahun' : 'bulan'}
                    </span>
                  </div>
                  <ul className="mt-6 space-y-2.5 border-t border-zinc-200/80 pt-5 text-[13.5px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>
                        Kuota Cloud {formatMb(instStorageMb)} &amp;{' '}
                        <span className="font-mono tabular-nums">
                          {instMonthlyQuota.toLocaleString('id-ID')}
                        </span>{' '}
                        sertifikat terbit/bulan
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Ruang Kerja Tim multi-peran &amp; alur persetujuan batch</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span>Custom Domain verifikasi QR &amp; Audit Log permanen</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/paket')}
                  className="mt-7 h-11 w-full rounded-xl border border-zinc-200/90 bg-white text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 sm:h-10 dark:border-zinc-700/80 dark:bg-[#0C0F14] dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {user && activeTier === 'institution'
                    ? 'Kelola Paket Instansi (Aktif)'
                    : 'Lihat Paket Instansi'}
                </button>
              </div>
            </div>

            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => onNavigate('/paket')}
                className="inline-flex min-h-[40px] items-center text-[13px] font-semibold text-indigo-600 transition-colors hover:underline dark:text-indigo-400"
              >
                Bandingkan seluruh fitur, penukaran voucher &amp; add-on Cloud di halaman Paket →
              </button>
            </div>
          </div>
        </section>

        {/* SECTION 6: FAQ ACCORDION + CLOSING CTA */}
        <section className="border-t border-zinc-200/80 py-16 sm:py-24 dark:border-zinc-800/80">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-4">
                <h2 className="text-2xl font-bold tracking-[-0.025em] text-zinc-950 sm:text-3xl dark:text-zinc-50">
                  Pertanyaan yang sering diajukan.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Ringkasan informasi mengenai penggunaan gratis, verifikasi QR, metode pembayaran,
                  hingga keamanan data dokumen Anda.
                </p>
                <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-semibold">
                  <button
                    type="button"
                    onClick={() => onNavigate('/security')}
                    className="inline-flex min-h-[36px] items-center text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Keamanan Data →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/terms')}
                    className="inline-flex min-h-[36px] items-center text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    Syarat &amp; Ketentuan →
                  </button>
                </div>
              </div>

              <div className="divide-y divide-zinc-200/85 border-y border-zinc-200/85 lg:col-span-8 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  const triggerId = `home-faq-trigger-${idx}`;
                  const panelId = `home-faq-panel-${idx}`;
                  return (
                    <div key={item.q}>
                      <button
                        id={triggerId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        className="flex min-h-[48px] w-full items-center justify-between gap-4 py-4 text-left text-[15px] font-semibold text-zinc-950 transition-colors hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 rounded-lg sm:py-5 dark:text-zinc-50 dark:hover:text-indigo-400"
                      >
                        <span>{item.q}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div
                          id={panelId}
                          role="region"
                          aria-labelledby={triggerId}
                          className="pb-5 text-[14px] leading-[1.7] text-zinc-600 dark:text-zinc-400"
                        >
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Calm Closing CTA Band */}
            <div className="studio-surface mt-16 flex flex-col items-start justify-between gap-6 rounded-2xl p-6 sm:mt-20 sm:flex-row sm:items-center sm:p-10">
              <div className="max-w-xl">
                <h2 className="text-xl font-bold tracking-[-0.02em] text-zinc-950 sm:text-2xl dark:text-zinc-50">
                  Siap merapikan proses sertifikat dan cetak di acara Anda berikutnya?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Buka Studio sekarang untuk mencoba kanvas desain dan cetak massal secara gratis,
                  tanpa kartu kredit.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/studio')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-indigo-600 px-6 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 whitespace-nowrap"
                >
                  <span>{user ? 'Lanjutkan di Studio' : 'Buka Studio Gratis'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/paket')}
                  className="inline-flex h-11 items-center rounded-xl border border-zinc-200/90 bg-white px-5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-700/80 dark:bg-[#0C0F14] dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  Lihat Paket
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Auth / RBAC Access Gate Modal for Protected Feature CTAs on Home Page */}
      <Modal
        open={Boolean(accessGate)}
        onClose={closeAccessGate}
        disableClose={isSignInBusy}
        maxWidthClass="max-w-md"
        title={accessGate ? `Masuk untuk Membuka ${accessGate.policy.label}` : 'Akses Fitur'}
        subtitle="Autentikasi akun Google diperlukan agar data dan hak akses fitur Anda terverifikasi dengan aman."
        footer={
          <>
            <button
              type="button"
              disabled={isSignInBusy}
              onClick={closeAccessGate}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isSignInBusy}
              onClick={() => void handleGateSignIn()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSignInBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Menghubungkan...</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>Masuk dengan Google &amp; Lanjutkan</span>
                </>
              )}
            </button>
          </>
        }
      >
        {accessGate && (
          <div className="space-y-4 text-[13.5px] leading-relaxed text-zinc-600 dark:text-zinc-300">
            <div className="flex items-start gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                <Lock className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {accessGate.policy.label}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {accessGate.policy.description}
                </p>
              </div>
            </div>

            {accessGate.requiredTier && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <span>
                  {accessGate.requiredTier === 'institution'
                    ? 'Tersedia pada Paket Instansi & Percetakan.'
                    : 'Tersedia pada Paket Pro & Instansi.'}
                </span>
                <button
                  type="button"
                  disabled={isSignInBusy}
                  onClick={() => {
                    closeAccessGate();
                    onNavigate('/paket');
                  }}
                  className="font-semibold text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-400"
                >
                  Lihat rincian paket →
                </button>
              </div>
            )}

            {gateError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{gateError}</span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
