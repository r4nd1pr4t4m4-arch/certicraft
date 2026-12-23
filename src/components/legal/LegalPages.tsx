import React from 'react';
import { ShieldCheck, FileText, Lock, Mail, MapPin, Phone, CheckCircle2 } from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatIdr, formatMb } from '@/src/lib/cloud/pricing-engine';
import {
  PAYOUT_MIN_INVITED_USERS,
  PAYOUT_MIN_PUBLISHED_TEMPLATES,
  PAYOUT_MIN_SUBSCRIBED_REFERRALS,
} from '@/src/lib/cloud/payout-eligibility';
import { resolvePrintCalculatorEntitlements } from '@/src/lib/print-calculator/entitlements';

export type LegalPageKind = 'terms' | 'privacy' | 'security';

interface LegalPagesProps {
  kind: LegalPageKind;
  onNavigate: (path: string) => void;
}

interface TocItem {
  id: string;
  label: string;
}

const LATEST_LEGAL_EFFECTIVE_DATE = '23 Desember 2026';
const LEGACY_DEFAULT_EFFECTIVE_DATE = '19 Desember 2026';

export function LegalPages({ kind, onNavigate }: LegalPagesProps) {
  const legal = useAccountStore((s) => s.legal);
  const pricing = useAccountStore((s) => s.pricing);

  const freePrint = resolvePrintCalculatorEntitlements('free');
  const proPrint = resolvePrintCalculatorEntitlements('pro');

  const effectiveDateDisplay =
    !legal.effectiveDate || legal.effectiveDate.trim() === LEGACY_DEFAULT_EFFECTIVE_DATE
      ? LATEST_LEGAL_EFFECTIVE_DATE
      : legal.effectiveDate;

  const tabs: Array<{
    id: LegalPageKind;
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'terms', path: '/terms', label: 'Syarat & Ketentuan', icon: FileText },
    { id: 'privacy', path: '/privacy', label: 'Kebijakan Privasi', icon: ShieldCheck },
    { id: 'security', path: '/security', label: 'Keamanan Data', icon: Lock },
  ];

  const tocByKind: Record<LegalPageKind, TocItem[]> = {
    terms: [
      { id: 'terms-1', label: '1. Ruang Lingkup & Hukum' },
      { id: 'terms-2', label: '2. Akun, Login & Kuota Gratis' },
      { id: 'terms-3', label: '3. Paket, Kalkulator Cetak & Add-On' },
      { id: 'terms-4', label: '4. Galeri Publik & Pencairan Komisi' },
      { id: 'terms-5', label: '5. Saldo Akun & Program Referral' },
      { id: 'terms-6', label: '6. Google Workspace & Gateway BYOK' },
      { id: 'terms-7', label: '7. Konten, Harga Cetak & HKI' },
    ],
    privacy: [
      { id: 'privacy-1', label: '1. Dasar Hukum (UU PDP)' },
      { id: 'privacy-2', label: '2. Data yang Dikumpulkan' },
      { id: 'privacy-3', label: '3. Pemrosesan Lokal, AI & Cetak' },
      { id: 'privacy-4', label: '4. Google Workspace & Gateway BYOK' },
      { id: 'privacy-5', label: '5. Retensi, Hak & Hapus Akun' },
    ],
    security: [
      { id: 'security-1', label: '1. Enkripsi Transport & Simpan' },
      { id: 'security-2', label: '2. Zero-Trust, RBAC & Audit Log' },
      { id: 'security-3', label: '3. AI Lokal, PIN SHA-256 & IP Lock' },
      { id: 'security-4', label: '4. Google Workspace & BYOK AES-256' },
      { id: 'security-5', label: '5. Pembayaran & Rahasia Server' },
      { id: 'security-6', label: '6. Penanganan Insiden (3×24 Jam)' },
    ],
  };

  const toc = tocByKind[kind];
  const platformSharePct = Math.max(0, 100 - pricing.paidTemplateCreatorSharePct);
  const minPayoutIdr = pricing.minCreatorPayoutIdr ?? 50000;

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader currentPath={`/${kind}`} onNavigate={onNavigate} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Document Switcher */}
        <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-4 dark:border-zinc-800">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = kind === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onNavigate(t.path)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Sticky Desktop Table of Contents */}
          <aside className="hidden lg:col-span-3 lg:block">
            <nav
              aria-label="Daftar Isi Dokumen"
              className="sticky top-20 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="text-[11px] font-bold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
                Daftar Isi
              </div>
              <ul className="mt-3 space-y-1.5 text-xs">
                {toc.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="block rounded-md px-2 py-1 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-indigo-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-300"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          {/* Main Editorial Document */}
          <article className="rounded-xl border border-zinc-200 bg-white p-6 sm:p-8 lg:col-span-9 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="border-b border-zinc-200 pb-5 dark:border-zinc-800">
              <h1 className="text-2xl font-bold tracking-tight">
                {kind === 'terms'
                  ? `Syarat & Ketentuan Layanan ${legal.brandName}`
                  : kind === 'privacy'
                    ? `Kebijakan Privasi ${legal.brandName}`
                    : `Keamanan & Perlindungan Data Pengguna ${legal.brandName}`}
              </h1>
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Berlaku efektif sejak <strong>{effectiveDateDisplay}</strong> · Dikelola oleh{' '}
                <strong>{legal.operatorName}</strong> · Selaras dengan seluruh modul terkini{' '}
                {legal.brandName} (Studio Sertifikat, Generator Kalender, Layout Pas Foto &amp; AI
                Hapus Background Lokal, Kalkulator Cetak &amp; POS, Brand Kit, Ruang Tim, Galeri
                Publik, PWA, Google Workspace &amp; Gateway BYOK)
              </p>
            </div>

            <div className="mt-6 max-w-[72ch] space-y-6 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
              {kind === 'terms' && (
                <>
                  <Section id="terms-1" title="1. Ruang Lingkup & Penerimaan Ketentuan">
                    <p>
                      Dengan mengakses atau menggunakan aplikasi <strong>{legal.brandName}</strong>{' '}
                      — mencakup studio desain sertifikat &amp; piagam (termasuk Studio Pro,
                      tanda tangan/stempel digital, Brand Kit, Riwayat Versi Template Cloud, Latar
                      Belakang Kustom Cloud, normalisasi nama &amp; gelar Indonesia, serta alat
                      percetakan Bleed 3 mm, Crop Marks, dan N-up),{' '}
                      <strong>Calendar Generator</strong> (kalender dinding/meja siap cetak dengan
                      sistem Masehi, Hijriah, dan Jawa beserta hari libur nasional),{' '}
                      <strong>Photo Layout Generator</strong> (susun cetak pasfoto &amp; bingkai
                      milimeter presisi, editor crop, serta fitur{' '}
                      <strong>AI Hapus Background &amp; Ganti Warna Latar Lokal</strong>),{' '}
                      <strong>Kalkulator Harga Cetak &amp; Kasir Percetakan (POS)</strong> (analisis
                      cakupan warna PDF/gambar, konversi DOCX/PPTX via Google Drive, Nota A4, Struk
                      Thermal 58/80mm, SPK Operator, Daftar Pelanggan CRM, Laporan Keuangan, serta
                      Mode Tampilan UI Adaptif), cetak massal 300 DPI, Galeri Template Publik &amp;
                      Pencairan Komisi Kreator, Verifikasi QR, Portal Peserta, Ruang Kerja Tim
                      Instansi &amp; Custom Domain, mode PWA Offline, integrasi Google Workspace
                      (Sheets, Drive, dan Gmail), serta integrasi Gateway BYOK WhatsApp &amp; Email
                      — Anda menyatakan setuju untuk terikat oleh Syarat &amp; Ketentuan ini sesuai
                      peraturan perundang-undangan di Republik Indonesia, termasuk UU ITE, UU No. 27
                      Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP), UU No. 28 Tahun 2014
                      tentang Hak Cipta, dan UU No. 8 Tahun 1999 tentang Perlindungan Konsumen.
                    </p>
                  </Section>

                  <Section id="terms-2" title="2. Mode Penggunaan, Akun & Batas Kuota Gratis">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Pengguna Tamu (Tanpa Login)</strong> dapat mendesain sertifikat,
                        menguji pratinjau, memasang aplikasi sebagai PWA, dan mengunduh hingga{' '}
                        <strong>2 kali unduhan satuan per hari</strong> pada resolusi penuh{' '}
                        <strong>300 DPI</strong> tanpa watermark. Ekspor massal, Verifikasi QR,
                        Galeri Publik, Brand Kit, Ruang Tim, Gateway BYOK, serta integrasi Google
                        Workspace tidak tersedia untuk Tamu.
                      </li>
                      <li>
                        <strong>
                          Kewajiban Login Google untuk Kalender, Photo Layout &amp; Kalkulator Cetak:
                        </strong>{' '}
                        Akses modul <strong>Calendar Generator</strong>,{' '}
                        <strong>Photo Layout Generator</strong>, dan{' '}
                        <strong>Kalkulator Harga Cetak</strong> (baik melalui halaman Studio, tombol
                        Buat Baru, maupun tautan URL langsung) mensyaratkan pengguna masuk terlebih
                        dahulu menggunakan akun <strong>Google</strong> agar pengaturan, profil
                        harga, kuota, dan arsip proyek tersinkronisasi aman di Cloud.
                      </li>
                      <li>
                        Untuk unduhan sertifikat ke-3 dan seterusnya pada hari yang sama, Tamu wajib
                        masuk dengan akun Google dan mengaktifkan paket berlangganan. Jatah harian
                        2/2 yang sudah terpakai pada sesi tamu langsung digabungkan ke akun tanpa
                        reset saat login maupun logout.
                      </li>
                      <li>
                        <strong>Akun Login Gratis</strong> memperoleh 2 unduhan satuan 300 DPI per
                        hari, akses editor Kalender &amp; Photo Layout (tanpa fitur AI Hapus
                        Background), akses <strong>Kalkulator Cetak dalam Mode Sederhana</strong>{' '}
                        (maksimal <strong>{freePrint.maxCartFiles ?? 2} file</strong> per keranjang
                        transaksi, kuota konversi otomatis DOCX/PPTX via Google Drive sebesar{' '}
                        <strong>
                          {freePrint.officeConversionDailyLimit ?? 2} kali/hari (maks.{' '}
                          {freePrint.officeConversionMonthlyLimit ?? 50} kali/bulan)
                        </strong>
                        , <strong>{freePrint.maxPriceProfiles ?? 1} profil daftar harga</strong>,
                        serta penyimpanan hingga{' '}
                        <strong>{freePrint.maxSavedQuotes ?? 15} arsip transaksi Cloud</strong>),
                        Penyimpanan Cloud uji coba sebesar{' '}
                        <strong>{formatMb(pricing.freeCloudStorageMb)}</strong>, akses memakai
                        template publik di <code>/galeri</code>, serta hak ikut serta dalam Program
                        Referral.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-3"
                    title="3. Paket Langganan, Fitur Kalkulator Cetak, Kuota & Add-On Permanen"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Paket Pro (Individu):</strong> Ekspor satuan &amp; massal 300 DPI
                        tanpa batas, Penyimpanan Cloud{' '}
                        <strong>{formatMb(pricing.proCloudStorageMb)}</strong> (hingga{' '}
                        {pricing.proMaxCloudTemplates} template Cloud, termasuk Latar Belakang
                        Kustom), <strong>Brand Kit</strong> &amp;{' '}
                        <strong>Riwayat Versi Template Cloud</strong>, Verifikasi QR &amp; Portal
                        Peserta hingga{' '}
                        <strong>
                          {pricing.proMonthlyCertQuota.toLocaleString('id-ID')} sertifikat/bulan
                        </strong>
                        , fitur <strong>AI Hapus Background &amp; Ganti Warna Pas Foto</strong>{' '}
                        dengan kuota <strong>{pricing.proDailyBgQuota ?? 5} kali/hari</strong> dan{' '}
                        <strong>{pricing.proMonthlyBgQuota ?? 100} kali/bulan</strong>, hak
                        publikasi karya di Galeri Template Publik, integrasi{' '}
                        <strong>Google Sheets</strong>, <strong>Google Drive</strong>, serta{' '}
                        <strong>Gateway BYOK WhatsApp &amp; Email</strong> milik akun pribadi. Pada
                        modul <strong>Kalkulator Cetak</strong>, Paket Pro membuka{' '}
                        <strong>Mode Tampilan Lengkap</strong> (dan bebas beralih ke Mode
                        Sederhana), antrean file &amp; konversi DOCX/PPTX tanpa batas, Smart Split
                        PDF (BW vs Warna), Preflight kertas campuran, Preset 1-klik kustom, Terapkan
                        ke Semua, hingga{' '}
                        <strong>{proPrint.maxPriceProfiles ?? 3} profil daftar harga</strong>,
                        Branding Toko (Logo, QRIS, rekening), Struk Thermal 58/80mm, pelacakan
                        DP/Lunas &amp; Biaya Express, hingga{' '}
                        <strong>{proPrint.maxSavedQuotes ?? 300} arsip transaksi Cloud</strong>,
                        Order Ulang 1-klik, Daftar Pelanggan (CRM) hingga{' '}
                        <strong>{proPrint.maxCustomers ?? 50} pelanggan</strong>, serta Tab Laporan
                        Keuangan (Ringkasan Omzet &amp; Piutang).
                      </li>
                      <li>
                        <strong>Paket Instansi / Percetakan:</strong> Seluruh fitur Pro ditambah
                        Penyimpanan Cloud{' '}
                        <strong>{formatMb(pricing.instCloudStorageMb)}</strong> dengan template
                        Cloud tanpa batas praktis,{' '}
                        <strong>
                          {pricing.instMonthlyCertQuota.toLocaleString('id-ID')} sertifikat QR/bulan
                        </strong>
                        , fitur <strong>AI Hapus Background &amp; Ganti Warna Pas Foto</strong>{' '}
                        dengan kuota <strong>{pricing.instDailyBgQuota ?? 12} kali/hari</strong> dan{' '}
                        <strong>{pricing.instMonthlyBgQuota ?? 250} kali/bulan</strong>, Branding
                        Logo Instansi &amp; <strong>Custom Domain Verifikasi (DNS/HTTPS)</strong>,
                        multi-halaman hingga <strong>12 halaman</strong> per template, Alat
                        Percetakan (Bleed 3 mm, Crop Marks, imposisi N-up 1/2/4-up),{' '}
                        <strong>Ruang Kerja Tim (RBAC 5 Peran)</strong> lengkap dengan alur
                        Persetujuan Batch, Log Audit, dan Gateway BYOK WhatsApp/Email bersama tim,
                        serta <strong>Kirim Massal PDF via Gmail</strong>. Pada modul{' '}
                        <strong>Kalkulator Cetak &amp; POS</strong>, Paket Instansi membuka profil
                        daftar harga, arsip transaksi Cloud, dan Daftar Pelanggan (CRM) tanpa batas
                        plus <strong>Auto-Switch Profil Harga</strong>,{' '}
                        <strong>SPK Operator tanpa harga</strong>, perhitungan otomatis{' '}
                        <strong>Pajak PPN 11%</strong>,{' '}
                        <strong>Mode Pemilik Ber-PIN (SHA-256)</strong> beserta Matriks HPP &amp;
                        Margin Live, Laporan Laba Bersih &amp; Ekspor pembukuan Excel/CSV, serta{' '}
                        <strong>Mode Tampilan Kustom</strong> (pilih sendiri 30+ tombol/fitur yang
                        tampil, tersinkron di Cloud, dengan opsi kunci PIN Pemilik).
                      </li>
                      <li>
                        <strong>Aturan Kuota &amp; Add-On Hapus Background Pas Foto:</strong> Kuota
                        bawaan paket Pro dan Instansi direset mengikuti pergantian hari dan bulan
                        kalender waktu <strong>WIB (UTC+7)</strong>. Penggantian warna latar
                        (Merah, Biru, Putih, Abu, Transparan, atau warna kustom) pada foto yang
                        sudah dihapus latarnya bersifat instan tanpa memotong kuota ulang. Khusus
                        pelanggan Pro/Instansi aktif, tersedia pembelian{' '}
                        <strong>Add-On Kuota Hapus Background Permanen</strong> seharga{' '}
                        <strong>{formatIdr(pricing.bgAddonPricePerQuotaIdr ?? 1000)}/kuota</strong>{' '}
                        serta blok hemat (+10 kuota{' '}
                        {formatIdr(pricing.bgAddonBlock10Idr ?? 7500)}, +50 kuota{' '}
                        {formatIdr(pricing.bgAddonBlock50Idr ?? 40000)}, +100 kuota{' '}
                        {formatIdr(pricing.bgAddonBlock100Idr ?? 85000)}). Saldo Add-On otomatis
                        digunakan ketika kuota harian atau bulanan paket habis,{' '}
                        <strong>berlaku permanen (tidak hangus saat ganti bulan)</strong>, dan{' '}
                        <strong>tidak terkena batas harian</strong>. Pembelian dibatasi maksimal{' '}
                        <strong>+{pricing.bgAddonMaxPurchaseQuota ?? 150} kuota</strong> per
                        transaksi serta total saldo aktif akun maksimal{' '}
                        <strong>{pricing.bgAddonMaxPurchaseQuota ?? 150} kuota</strong>.
                      </li>
                      <li>
                        <strong>Pembayaran &amp; Diskon Gabungan:</strong> Pembayaran tersedia
                        melalui Midtrans (QRIS, Virtual Account, E-Wallet, Kartu), Transfer Manual
                        dengan verifikasi Admin, Voucher Aktivasi atomik, atau Saldo Akun. Diskon
                        perpanjangan otomatis atau diskon referral pengguna baru dapat digabung
                        dengan Kupon Promo hingga plafon maksimal{' '}
                        <strong>{pricing.maxCombinedDiscountPct}%</strong>.
                      </li>
                      <li>
                        <strong>Add-On Kuota Cloud Permanen:</strong> Khusus pelanggan Pro dan
                        Instansi aktif, tersedia pembelian tambahan kapasitas Cloud melalui paket
                        blok cepat maupun kelipatan bebas <strong>1 MB</strong> (tarif acuan{' '}
                        {formatIdr(pricing.addonPricePerMbIdr)}/MB) yang berlaku{' '}
                        <strong>permanen selama langganan Pro/Instansi aktif</strong>.
                      </li>
                      <li>
                        <strong>Graceful Downgrade:</strong> Apabila masa aktif paket berakhir atau
                        kuota Cloud penuh, data Cloud pengguna — termasuk template, riwayat
                        sertifikat, profil harga, arsip transaksi Kalkulator Cetak, daftar pelanggan
                        CRM, dan preferensi Mode Kustom — <strong>tidak dihapus</strong> dan beralih
                        aman ke mode baca-saja/batas paket aktif. Kuota Add-On Cloud, sisa saldo
                        Add-On Hapus Background permanen, serta seluruh fitur berbayar otomatis
                        aktif kembali saat paket Pro/Instansi diperpanjang.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-4"
                    title="4. Galeri Template Publik, Komisi Kreator, Pencairan & Proteksi Remix"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Syarat Kreator &amp; Kurasi Wajib:</strong> Pengajuan publikasi
                        template baru ke Galeri Publik (<code>/galeri</code>) hanya dibuka bagi
                        pelanggan aktif paket <strong>Pro</strong> atau{' '}
                        <strong>Instansi/Percetakan</strong>. Setiap pengajuan masuk antrean{' '}
                        <em>Menunggu Review</em> dan wajib disetujui Admin sebelum ditayangkan.
                      </li>
                      <li>
                        <strong>Template Publik Gratis (Insentif Platform):</strong> Pengguna login
                        dapat menggunakan template gratis tanpa biaya. Kreator menerima insentif
                        platform sebesar{' '}
                        <strong>{formatIdr(pricing.freeTemplateCommissionIdr)}</strong> per pengguna
                        unik berstatus pelanggan aktif Pro/Instansi yang menyelesaikan ekspor
                        pertama, dengan batas plafon maksimal{' '}
                        <strong>{formatIdr(pricing.freeTemplateMonthlyCapIdr)}</strong> per template
                        per bulan kalender.
                      </li>
                      <li>
                        <strong>Template Publik Berbayar / Premium:</strong> Kreator dapat
                        menetapkan harga jual pada rentang{' '}
                        <strong>
                          {formatIdr(pricing.paidTemplateMinPriceIdr)} –{' '}
                          {formatIdr(pricing.paidTemplateMaxPriceIdr)}
                        </strong>
                        . Pembeli memperoleh akses pakai selamanya setelah pembayaran lunas (via
                        Saldo Akun atau Midtrans), dan bagi hasil{' '}
                        <strong>
                          {pricing.paidTemplateCreatorSharePct}% Kreator : {platformSharePct}%
                          Platform
                        </strong>{' '}
                        dikreditkan otomatis ke Saldo Akun kreator.
                      </li>
                      <li>
                        <strong>Syarat Pencairan Komisi Kreator ke Rekening Bank / E-Wallet:</strong>{' '}
                        Penghasilan komisi kreator yang terkumpul dapat digunakan untuk transaksi di
                        dalam aplikasi maupun diajukan pencairannya melalui halaman{' '}
                        <code>/kreator</code> apabila kreator telah memenuhi seluruh persyaratan
                        berikut: (1) minimal{' '}
                        <strong>{PAYOUT_MIN_PUBLISHED_TEMPLATES} template</strong> berstatus
                        disetujui/tayang di Galeri Publik, (2) minimal{' '}
                        <strong>{PAYOUT_MIN_INVITED_USERS} pengguna baru unik</strong> yang
                        mendaftar lewat kode referral kreator, (3) minimal{' '}
                        <strong>{PAYOUT_MIN_SUBSCRIBED_REFERRALS} pengguna undangan</strong> yang
                        telah berlangganan aktif Pro/Instansi, serta (4) nominal pencairan minimal{' '}
                        <strong>{formatIdr(minPayoutIdr)}</strong>. Pengajuan diproses dan
                        diverifikasi Admin sesuai jadwal kliring operasional.
                      </li>
                      <li>
                        <strong>Status Tayang &amp; Komisi Saat Langganan Berakhir:</strong>{' '}
                        Template publik yang telah disetujui tetap tayang dan tetap menghasilkan
                        komisi ke Saldo Akun meskipun langganan kreator sempat kedaluwarsa.
                      </li>
                      <li>
                        <strong>Anti-Farming &amp; IP Lock Permanen:</strong> Pemilik dilarang
                        mengklaim komisi atas templatenya sendiri. Klaim insentif gratis dibatasi
                        satu kali per akun unik dan satu kali secara permanen per pasangan sidik
                        jari jaringan (IP Lock) &amp; template untuk mencegah manipulasi lintas
                        cookie atau kloning akun.
                      </li>
                      <li>
                        <strong>Proteksi Remix (Anti-Reupload) &amp; Hak Cipta:</strong> Salinan
                        template yang diunduh dari Galeri Publik bebas diedit dan diekspor untuk
                        kebutuhan penerbitan sertifikat, namun terkunci secara teknis agar{' '}
                        <strong>tidak dapat dipublikasikan ulang</strong> sebagai karya sendiri.
                        Kreator menjamin karya yang diajukan adalah desain asli atau berlisensi sah;
                        Admin berhak menyembunyikan atau menghapus template yang terbukti melanggar
                        hak cipta.
                      </li>
                    </ul>
                  </Section>

                  <Section id="terms-5" title="5. Saldo Akun & Program Referral">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Saldo Akun</strong> menghimpun Top-Up resmi, komisi Program Referral
                        (<strong>{pricing.referralCommissionPct}%</strong>),{' '}
                        <strong>Pengembalian Kode Unik Pembayaran</strong> (otomatis dikreditkan
                        setelah pesanan disetujui), dan{' '}
                        <strong>Komisi Kreator Galeri Publik</strong>. Saldo dapat digunakan untuk
                        membayar atau memotong biaya langganan, Add-On Kuota Cloud, Add-On Kuota
                        Hapus Background Pas Foto, maupun pembelian template premium di Galeri
                        Publik.
                      </li>
                      <li>
                        Saldo yang bersumber dari <strong>Top-Up</strong>,{' '}
                        <strong>komisi Referral</strong>, dan{' '}
                        <strong>Pengembalian Kode Unik Pembayaran</strong> merupakan kredit internal
                        non-tunai yang tidak dapat dicairkan dan khusus digunakan untuk pembayaran
                        layanan {legal.brandName}, sedangkan{' '}
                        <strong>Komisi Kreator</strong> dapat dicairkan ke rekening Bank/E-Wallet
                        setelah memenuhi ketentuan kelayakan pencairan pada Bagian 4.
                      </li>
                      <li>
                        Segala bentuk penyalahgunaan seperti <em>self-referral</em>, pembuatan akun
                        fiktif, atau upaya <em>farming</em> komisi dilarang keras dan dapat
                        mengakibatkan pembatalan komisi maupun pembatasan akun.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-6"
                    title="6. Integrasi Google Workspace & Gateway BYOK (WhatsApp / Email)"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        Penggunaan fitur impor <strong>Google Sheets</strong>, arsip &amp; tautan
                        berbagi <strong>Google Drive</strong>, konversi sementara dokumen{' '}
                        <strong>DOCX/PPTX ke PDF via Google Drive</strong> pada Kalkulator Cetak,
                        serta pengiriman email massal <strong>Gmail</strong> bersifat opsional dan
                        hanya aktif setelah Anda memberikan izin eksplisit melalui akun Google Anda.
                      </li>
                      <li>
                        Saat menggunakan fitur <strong>Kirim Massal PDF via Gmail</strong> maupun{' '}
                        <strong>Gateway BYOK WhatsApp</strong> (Fonnte, Wablas, Meta Cloud API) dan{' '}
                        <strong>Gateway BYOK Email</strong> (SMTP, Resend, Brevo), Anda bertanggung
                        jawab penuh atas keabsahan akun/token penyedia pihak ketiga, biaya kuota
                        pihak ketiga, persetujuan penerima, kepatuhan batas pengiriman, serta
                        larangan pengiriman spam atau pesan melanggar hukum.
                      </li>
                      <li>
                        Saat mengaktifkan opsi tautan berbagi publik pada folder/file arsip Google
                        Drive untuk distribusi WhatsApp, Anda memahami bahwa siapa pun yang
                        menerima tautan tersebut dapat melihat dan mengunduh file PDF terkait.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-7"
                    title="7. Tanggung Jawab Konten, Tanda Tangan, Harga Cetak & HKI"
                  >
                    <p>
                      Pengguna bertanggung jawab penuh atas kebenaran data peserta (termasuk nama,
                      gelar akademik, dan nomor seri), izin penggunaan logo instansi, tanda tangan
                      digital dan stempel yang diunggah, serta keabsahan hukum sertifikat yang
                      diterbitkan. <strong>{legal.brandName}</strong> dilarang keras digunakan untuk
                      memalsukan ijazah, dokumen negara, surat keterangan resmi, atau sertifikat
                      tanpa wewenang penerbit yang sah.
                    </p>
                    <p>
                      Pada modul <strong>Kalkulator Harga Cetak &amp; POS</strong>, pengguna
                      bertanggung jawab penuh atas akurasi konfigurasi tarif kertas, kalibrasi
                      cakupan warna, HPP, diskon, persentase PPN, data pelanggan CRM, serta pelaporan
                      pajak atau pembukuan usahanya. {legal.brandName} menyediakan alat bantu
                      perhitungan dan operasional percetakan, bukan konsultan akuntansi atau
                      perpajakan resmi.
                    </p>
                  </Section>
                </>
              )}

              {kind === 'privacy' && (
                <>
                  <Section
                    id="privacy-1"
                    title="1. Dasar Hukum & Komitmen Privasi (UU PDP No. 27/2022)"
                  >
                    <p>
                      {legal.operatorName} selaku Pengendali Data Pribadi untuk{' '}
                      <strong>{legal.brandName}</strong> berkomitmen memproses data pribadi secara
                      sah, terbatas, transparan, dan akurat sesuai Undang-Undang Nomor 27 Tahun 2022
                      tentang Pelindungan Data Pribadi (UU PDP), Peraturan Pemerintah Nomor 71 Tahun
                      2019 (PSTE), serta kebijakan data pengguna Google.
                    </p>
                  </Section>

                  <Section
                    id="privacy-2"
                    title="2. Data yang Kami Kumpulkan & Tujuan Pemrosesannya"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Data Identitas Akun Google:</strong> Nama tampilan, alamat email
                        terverifikasi, foto profil, dan identitas unik (UID) saat Anda masuk
                        menggunakan Google Sign-In untuk mengelola akun, langganan, dan sinkronisasi
                        Cloud.
                      </li>
                      <li>
                        <strong>
                          Data Transaksi, Langganan, Kuota, Referral, Kreator &amp; Pencairan:
                        </strong>{' '}
                        Status paket, kuota penyimpanan Cloud &amp; Add-On, pencatatan jumlah
                        pemakaian harian/bulanan &amp; saldo Add-On fitur Hapus Background Pas Foto,
                        kuota harian/bulanan konversi DOCX/PPTX Kalkulator Cetak, riwayat pesanan,
                        kode referral, mutasi Saldo Akun, statistik karya Galeri Publik, serta data
                        tujuan pencairan (nama bank/e-wallet, nomor dan nama pemilik rekening) yang
                        Anda masukkan khusus saat mengajukan pencairan Komisi Kreator. Kami{' '}
                        <strong>tidak</strong> menyimpan nomor kartu kredit/debit Anda karena
                        pembayaran daring diproses oleh Midtrans.
                      </li>
                      <li>
                        <strong>Data Desain Cloud, Brand Kit, Tim &amp; Verifikasi QR:</strong>{' '}
                        Skema template sertifikat, riwayat versi template, kalender, proyek Photo
                        Layout, Latar Belakang Kustom Cloud, aset Brand Kit (logo, stempel, tanda
                        tangan), daftar anggota Ruang Kerja Tim beserta peran RBAC, catatan
                        persetujuan batch, konfigurasi Custom Domain, log audit aktivitas tim,
                        metadata batch penerbitan, kode verifikasi sertifikat, dan indeks hash satu
                        arah <strong>SHA-256</strong> untuk pencarian privat Portal Peserta.
                      </li>
                      <li>
                        <strong>Data Operasional Kalkulator Cetak &amp; POS:</strong> Profil daftar
                        harga percetakan, informasi branding toko (nama usaha, alamat, logo, gambar
                        QRIS, nomor rekening), arsip penawaran &amp; transaksi cetak, daftar
                        pelanggan CRM (nama, nomor WhatsApp, kategori, catatan), konfigurasi Mode
                        Tampilan UI (Sederhana/Lengkap/Kustom), serta nilai hash{' '}
                        <strong>SHA-256</strong> untuk PIN Mode Pemilik (apabila Anda mengaktifkan
                        kunci HPP/Mode Kustom).
                      </li>
                      <li>
                        <strong>Kredensial Gateway BYOK (Terenkripsi):</strong> Apabila Anda
                        menghubungkan gateway mandiri WhatsApp (Fonnte, Wablas, Meta Cloud) atau
                        Email (SMTP, Resend, Brevo), token/kata sandi dienkripsi dengan{' '}
                        <strong>AES-256-GCM</strong> di server sebelum disimpan dan hanya digunakan
                        sesaat saat Anda memicu pengiriman pesan/email.
                      </li>
                      <li>
                        <strong>Sidik Jari Jaringan Anti-Farming (IP Lock Ter-Hash):</strong> Ketika
                        sistem memverifikasi kelayakan komisi insentif template publik gratis,
                        server menghitung nilai hash satu arah (<strong>HMAC-SHA-256</strong> dengan
                        kunci rahasia server) dari kombinasi ID template dan alamat jaringan.{' '}
                        <strong>
                          Alamat IP mentah pengguna tidak pernah dicatat atau disimpan
                        </strong>{' '}
                        di database, selaras dengan prinsip minimisasi data UU PDP.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="privacy-3"
                    title="3. Pemrosesan Lokal, AI Hapus Background di Browser & Analisis Dokumen Cetak"
                  >
                    <p>
                      Pada alur desain dan ekspor standar di browser (termasuk saat bekerja secara
                      offline melalui aplikasi PWA terpasang), file Excel peserta, arsip ZIP foto
                      peserta, proyek Kalender &amp; Photo Layout lokal, pemrosesan tanda
                      tangan/stempel digital, serta proses render PDF/PNG 300 DPI dijalankan
                      sepenuhnya secara lokal di perangkat Anda (IndexedDB &amp; memori browser).
                      Data penerima hanya dikirim ke Cloud apabila Anda secara sadar menggunakan
                      fitur <strong>Simpan ke Cloud</strong>,{' '}
                      <strong>Terbitkan ke Cloud &amp; Verifikasi QR</strong>,{' '}
                      <strong>Arsip Google Drive</strong>, <strong>Kirim Massal Gmail</strong>,
                      atau <strong>Gateway BYOK WhatsApp/Email</strong>.
                    </p>
                    <p>
                      Khusus fitur <strong>AI Hapus Background &amp; Ganti Warna Pas Foto</strong>,
                      model segmentasi AI dijalankan <strong>100% secara lokal di browser</strong>{' '}
                      perangkat Anda (memanfaatkan komputasi WebAssembly/ONNX pada memori browser
                      dengan cache model lokal). Foto wajah atau pasfoto pribadi Anda{' '}
                      <strong>tidak pernah diunggah ke server AI pihak ketiga</strong> dan tidak
                      digunakan untuk melatih model AI mana pun. Server hanya memverifikasi hak
                      akses paket Pro/Instansi serta mencatat pengurangan angka kuota penggunaan.
                    </p>
                    <p>
                      Pada modul <strong>Kalkulator Harga Cetak</strong>, pembacaan file PDF/gambar
                      pelanggan, perhitungan persentase cakupan warna piksel tiap halaman, inspeksi
                      halaman, serta pemisahan <strong>Smart Split PDF (BW vs Warna)</strong>{' '}
                      dijalankan <strong>100% secara lokal di memori browser</strong> Anda—isi
                      dokumen pelanggan (skripsi, laporan kantor, berkas pribadi) tidak pernah
                      diunggah ke server {legal.brandName}. Hanya metadata transaksi (nama file,
                      ringkasan jumlah halaman, rincian harga, dan data nota) yang disimpan ke Cloud
                      saat Anda menekan tombol simpan transaksi. Pengecualian berlaku khusus saat
                      Anda memilih konversi <strong>DOCX/PPTX ke PDF via Google Drive</strong>, di
                      mana file diproses sementara melalui akun Google Drive milik Anda sendiri dan
                      langsung dibersihkan kembali setelah PDF selesai diunduh ke browser.
                    </p>
                  </Section>

                  <Section
                    id="privacy-4"
                    title="4. Akses Google Workspace, Limited Use & Gateway BYOK"
                  >
                    <p>
                      Ketika Anda memilih menghubungkan fitur Google Workspace,{' '}
                      <strong>{legal.brandName}</strong> hanya meminta izin paling minimal (
                      <em>least privilege</em>) sesuai kebutuhan fitur yang Anda pakai:
                    </p>
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Google Sheets (Baca-Saja):</strong> Digunakan semata-mata untuk
                        membaca daftar baris peserta dari tab spreadsheet yang tautan atau ID-nya
                        Anda masukkan ke Column Mapper. Aplikasi tidak pernah mengubah atau
                        menghapus spreadsheet Anda.
                      </li>
                      <li>
                        <strong>Google Drive (Khusus File Buatan Aplikasi):</strong> Digunakan hanya
                        untuk membuat folder arsip baru dan mengunggah file PDF sertifikat yang
                        dihasilkan oleh {legal.brandName} (beserta pengaturan tautan berbagi atas
                        konfirmasi Anda), serta untuk konversi sementara dokumen{' '}
                        <strong>DOCX/PPTX menjadi PDF</strong> pada modul Kalkulator Cetak (file
                        sementara otomatis dihapus kembali setelah selesai dikonversi). Aplikasi
                        tidak memiliki akses untuk melihat, membaca, atau mengubah file pribadi
                        Google Drive Anda lainnya.
                      </li>
                      <li>
                        <strong>Gmail (Khusus Kirim Email):</strong> Digunakan hanya untuk mengirim
                        email sertifikat berlampiran PDF setelah Anda meninjau dan menekan tombol
                        konfirmasi eksplisit. Aplikasi tidak dapat membaca, mencari, atau menghapus
                        isi kotak masuk Gmail Anda.
                      </li>
                    </ul>
                    <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                      <p className="font-semibold">
                        Pernyataan Kepatuhan Google API Services User Data Policy (Limited Use):
                      </p>
                      <p className="mt-1 leading-relaxed">
                        Penggunaan dan transfer informasi yang diterima dari Google API oleh{' '}
                        <strong>{legal.brandName}</strong> ke aplikasi lain akan selalu mematuhi{' '}
                        <strong>Google API Services User Data Policy</strong>, termasuk seluruh
                        persyaratan <em>Limited Use</em>. Data Google Workspace tidak pernah dijual
                        kepada pihak ketiga, tidak digunakan untuk iklan tertarget, dan{' '}
                        <strong>
                          tidak pernah digunakan untuk melatih model kecerdasan buatan (AI/ML)
                        </strong>
                        . Token akses Google Workspace hanya disimpan sementara di memori sesi (RAM)
                        browser dan dihapus otomatis saat sesi berakhir atau Anda menekan tombol{' '}
                        <em>Putus Sesi</em>.
                      </p>
                    </div>
                  </Section>

                  <Section
                    id="privacy-5"
                    title="5. Retensi Data, Pencabutan Izin & Penghapusan Akun (1×24 Jam)"
                  >
                    <p>
                      Sesuai hak Subjek Data dalam UU PDP Indonesia, Anda berhak mengakses,
                      memperbaiki, mengunduh salinan desain (<code>.certpack</code>) atau ekspor
                      pembukuan Kalkulator Cetak, menghapus kredensial Gateway BYOK kapan saja di
                      halaman <code>/integrasi</code>, mencabut persetujuan akses Google Workspace
                      (melalui tombol <em>Putus Sesi</em> di aplikasi maupun halaman keamanan Akun
                      Google Anda), serta meminta penghapusan akun beserta seluruh data Cloud
                      (template, Brand Kit, latar kustom, riwayat transaksi, profil harga, dan CRM
                      Kalkulator Cetak).
                    </p>
                    <p>
                      Pengajuan penghapusan akun dapat dilakukan langsung melalui{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate('/dompet')}
                        className="font-semibold text-indigo-600 underline dark:text-indigo-400"
                      >
                        Dompet &amp; Referral → Ajukan Hapus Akun
                      </button>
                      . Tim Admin akan memverifikasi identitas pemohon dan mengeksekusi pembersihan
                      data Cloud maksimal dalam <strong>1×24 jam kerja</strong>.
                    </p>
                  </Section>
                </>
              )}

              {kind === 'security' && (
                <>
                  <Section id="security-1" title="1. Enkripsi Transport & Penyimpanan">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        Seluruh komunikasi antara browser Anda, server aplikasi, layanan Google
                        Workspace, gateway BYOK, dan database Cloud dilindungi enkripsi{' '}
                        <strong>HTTPS / TLS 1.3</strong>.
                      </li>
                      <li>
                        Data Cloud disimpan pada infrastruktur <strong>Google Cloud / Firebase</strong>{' '}
                        dengan enkripsi saat diam (<em>encryption at rest</em> standar AES-256),
                        sementara data lokal, file PDF/gambar yang dianalisis di Kalkulator Cetak,
                        dan aset PWA offline tersimpan terisolasi di penyimpanan asal (
                        <em>same-origin</em>) browser perangkat Anda.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="security-2"
                    title="2. Isolasi Akses Zero-Trust, RBAC Tim & Log Audit"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        Aturan keamanan database menggunakan prinsip <em>default-deny</em>: setiap
                        pengguna hanya dapat membaca dan mengelola template Cloud, Brand Kit, latar
                        kustom, profil harga, arsip transaksi, daftar pelanggan CRM, konfigurasi
                        tampilan Kalkulator Cetak, kuota, dan saldo miliknya sendiri.
                      </li>
                      <li>
                        Status paket langganan, Saldo Akun, kuota Add-On Cloud, kuota harian/bulanan
                        maupun batas saldo maksimal <strong>150 kuota</strong> Add-On Hapus
                        Background Pas Foto, kuota konversi DOCX/PPTX Kalkulator Cetak, pembelian
                        template berbayar, syarat kelayakan pencairan komisi kreator, serta status
                        publikasi Galeri Publik divalidasi secara ketat melalui verifikasi token
                        server dan aturan keamanan database atomik.
                      </li>
                      <li>
                        Akses ke modul <strong>Calendar Generator</strong>,{' '}
                        <strong>Photo Layout Generator</strong>, dan{' '}
                        <strong>Kalkulator Harga Cetak</strong> dilindungi gerbang autentikasi
                        Google Sign-In.
                      </li>
                      <li>
                        <strong>Kontrol Akses Tim (RBAC 5 Peran) &amp; Log Audit:</strong> Pada
                        Ruang Kerja Tim paket Instansi, hak akses dibatasi sesuai peran (Pemilik,
                        Admin Tim, Desainer, Operator, dan Penyetuju) dilengkapi catatan{' '}
                        <strong>Log Audit Append-Only</strong> (tidak dapat diubah atau dihapus
                        sepihak) untuk setiap aksi penting seperti persetujuan batch, pencabutan
                        sertifikat, perubahan gateway, dan verifikasi domain.
                      </li>
                      <li>
                        Pengajuan publikasi Galeri Publik memvalidasi penanda{' '}
                        <strong>Proteksi Remix</strong> dan status paket Pro/Instansi secara
                        otomatis sehingga template salinan tidak dapat diunggah ulang.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="security-3"
                    title="3. Isolasi Pemrosesan Lokal, PIN Mode Pemilik (SHA-256) & IP Lock"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Isolasi Foto pada AI Hapus Background Lokal:</strong> Pemisahan
                        latar belakang pasfoto diproses terisolasi di dalam <em>sandbox</em> browser
                        pengguna tanpa mentransmisikan piksel foto mentah ke API AI eksternal,
                        meminimalkan risiko kebocoran data biometrik atau dokumen foto pribadi.
                      </li>
                      <li>
                        <strong>Isolasi Dokumen Cetak di Browser:</strong> Analisis piksel BW/Warna
                        halaman PDF/gambar serta pemisahan Smart Split PDF pada Kalkulator Cetak
                        berjalan sepenuhnya di memori browser lokal sehingga isi berkas rahasia
                        pelanggan tidak pernah melewati server {legal.brandName}.
                      </li>
                      <li>
                        <strong>Proteksi PIN Mode Pemilik (SHA-256):</strong> Pada Kalkulator Cetak
                        paket Instansi, PIN rahasia 4–6 digit yang melindungi Matriks HPP, margin
                        laba bersih, dan penguncian Mode Tampilan Kustom dari layar kasir tidak
                        pernah disimpan dalam bentuk teks polos—hanya hash kriptografi satu arah{' '}
                        <strong>SHA-256</strong> yang tersimpan di pengaturan toko.
                      </li>
                      <li>
                        <strong>Portal Peserta Anti-Scraping (SHA-256):</strong> Halaman{' '}
                        <code>/portal/:slug</code> tidak pernah menampilkan daftar mentah seluruh
                        peserta ke publik. Pencocokan nama, email, atau nomor sertifikat dilakukan
                        menggunakan hash kriptografi satu arah <strong>SHA-256</strong>.
                      </li>
                      <li>
                        <strong>IP Lock Permanen Berbasis HMAC-SHA-256:</strong> Sidik jari
                        anti-farming untuk komisi template gratis dihitung di server menggunakan{' '}
                        <strong>HMAC-SHA-256</strong> dengan kunci pengacak rahasia sisi server (
                        <code>IP_LOCK_SALT</code>). Alamat IP mentah tidak pernah disimpan maupun
                        dapat direkonstruksi dari database.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="security-4"
                    title="4. Keamanan Google Workspace & Enkripsi Kredensial BYOK (AES-256-GCM)"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Token Google Workspace Hanya di Memori (RAM):</strong> Access token
                        Google Workspace (Sheets, Drive, Gmail) disimpan eksklusif di memori sesi
                        JavaScript, tidak pernah ditulis ke <code>localStorage</code>/
                        <code>sessionStorage</code>, dan otomatis dibersihkan saat pengguna keluar
                        akun.
                      </li>
                      <li>
                        <strong>Prinsip Izin Minimal &amp; Gerbang Konfirmasi Wajib:</strong>{' '}
                        Aplikasi hanya meminta akses baca Sheets, akses khusus file buatan aplikasi
                        di Drive (arsip PDF &amp; konversi sementara DOCX/PPTX), serta akses kirim
                        saja pada Gmail. Setiap aksi tulis atau kirim massal wajib melalui layar
                        konfirmasi eksplisit terlebih dahulu.
                      </li>
                      <li>
                        <strong>Enkripsi Server-Side AES-256-GCM untuk Gateway BYOK:</strong> Token
                        WhatsApp Gateway (Fonnte, Wablas, Meta Cloud) serta kredensial Email Gateway
                        (SMTP, Resend, Brevo) dienkripsi terautentikasi menggunakan{' '}
                        <strong>AES-256-GCM</strong> di sisi server dengan kunci rahasia terisolasi.
                        Browser tidak pernah menerima kembali token mentah setelah disimpan—hanya
                        petunjuk tersamar (<em>masked hint</em>) yang ditampilkan di antarmuka.
                      </li>
                    </ul>
                  </Section>

                  <Section id="security-5" title="5. Keamanan Pembayaran & Isolasi Rahasia Server">
                    <p>
                      Transaksi pembayaran online didelegasikan ke <strong>Midtrans</strong> yang
                      tersertifikasi <strong>PCI-DSS</strong>. Notifikasi status pembayaran
                      (webhook) diverifikasi menggunakan tanda tangan kriptografi{' '}
                      <strong>SHA-512</strong> dengan perbandingan <em>constant-time</em> di sisi
                      server. Seluruh kunci rahasia server (seperti kunci server Midtrans, kunci
                      enkripsi BYOK AES-256-GCM, dan kunci pengacak IP Lock) disimpan secara
                      terisolasi pada variabel lingkungan server dan tidak pernah dikirim ke
                      browser.
                    </p>
                  </Section>

                  <Section id="security-6" title="6. Prosedur Penanganan Insiden & Pemberitahuan">
                    <p>
                      Apabila terjadi insiden keamanan yang berdampak pada data pribadi pengguna,{' '}
                      {legal.operatorName} berkomitmen segera melakukan isolasi dan mitigasi teknis,
                      melakukan audit log, serta menyampaikan pemberitahuan tertulis kepada pengguna
                      terdampak dan otoritas pelindungan data terkait maksimal dalam{' '}
                      <strong>3×24 jam</strong> sesuai ketentuan Pasal 46 UU PDP Indonesia.
                    </p>
                  </Section>
                </>
              )}

              {/* Quick Compliance Summary Strip */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-200 pt-5 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  UU PDP No. 27/2022 &amp; UU ITE
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Google API Limited Use
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Local-First &amp; Zero-Trust Cloud
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  BYOK AES-256-GCM &amp; PIN SHA-256
                </span>
              </div>

              {/* Official Operator & DPO Contact Card */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <h2 className="text-xs font-bold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
                  Kontak Resmi Pengelola &amp; Petugas Pelindungan Data (DPO)
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs text-zinc-600 sm:grid-cols-2 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span>Bantuan: {legal.supportEmail}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Privasi / DPO: {legal.privacyEmail}</span>
                  </div>
                  {legal.whatsappSupport && (
                    <div className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span>WhatsApp: {legal.whatsappSupport}</span>
                    </div>
                  )}
                  {legal.businessAddress && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span>{legal.businessAddress}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </article>
        </div>
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-2">
      <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">{title}</h2>
      <div className="space-y-2 text-xs leading-relaxed text-zinc-600 sm:text-sm dark:text-zinc-300">
        {children}
      </div>
    </section>
  );
}
