import React from 'react';
import { ShieldCheck, FileText, Lock, Mail, MapPin, Phone, CheckCircle2 } from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatIdr, formatMb } from '@/src/lib/cloud/pricing-engine';

export type LegalPageKind = 'terms' | 'privacy' | 'security';

interface LegalPagesProps {
  kind: LegalPageKind;
  onNavigate: (path: string) => void;
}

interface TocItem {
  id: string;
  label: string;
}

export function LegalPages({ kind, onNavigate }: LegalPagesProps) {
  const legal = useAccountStore((s) => s.legal);
  const pricing = useAccountStore((s) => s.pricing);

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
      { id: 'terms-2', label: '2. Akun & Kuota Harian' },
      { id: 'terms-3', label: '3. Paket, Kuota Cloud & Add-On' },
      { id: 'terms-4', label: '4. Galeri Publik & Komisi Kreator' },
      { id: 'terms-5', label: '5. Saldo Akun & Referral' },
      { id: 'terms-6', label: '6. Integrasi Google Workspace' },
      { id: 'terms-7', label: '7. Konten, Tanda Tangan & HKI' },
    ],
    privacy: [
      { id: 'privacy-1', label: '1. Dasar Hukum (UU PDP)' },
      { id: 'privacy-2', label: '2. Data yang Dikumpulkan' },
      { id: 'privacy-3', label: '3. Pemrosesan Lokal & PWA' },
      { id: 'privacy-4', label: '4. Google Workspace & Limited Use' },
      { id: 'privacy-5', label: '5. Retensi, Hak & Hapus Akun' },
    ],
    security: [
      { id: 'security-1', label: '1. Enkripsi Transport & Simpan' },
      { id: 'security-2', label: '2. Isolasi Akses Zero-Trust' },
      { id: 'security-3', label: '3. Anti-Scraping & IP Lock Hash' },
      { id: 'security-4', label: '4. Keamanan Google Workspace' },
      { id: 'security-5', label: '5. Pembayaran & Rahasia Server' },
      { id: 'security-6', label: '6. Penanganan Insiden (3×24 Jam)' },
    ],
  };

  const toc = tocByKind[kind];
  const platformSharePct = Math.max(0, 100 - pricing.paidTemplateCreatorSharePct);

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
                Berlaku efektif sejak <strong>{legal.effectiveDate}</strong> · Dikelola oleh{' '}
                <strong>{legal.operatorName}</strong> · Selaras dengan fitur terkini{' '}
                {legal.brandName} (Sertifikat, Kalender, Photo Layout &amp; AI Hapus Background
                Lokal, Cloud, Galeri Publik, PWA &amp; Google Workspace)
              </p>
            </div>

            <div className="mt-6 max-w-[72ch] space-y-6 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
              {kind === 'terms' && (
                <>
                  <Section id="terms-1" title="1. Ruang Lingkup & Penerimaan Ketentuan">
                    <p>
                      Dengan mengakses atau menggunakan aplikasi <strong>{legal.brandName}</strong>{' '}
                      — mencakup studio desain sertifikat &amp; piagam (termasuk Studio Pro,
                      tanda tangan/stempel digital, normalisasi nama &amp; gelar Indonesia, serta
                      alat percetakan Bleed 3 mm, Crop Marks, dan N-up),{' '}
                      <strong>Calendar Generator</strong> (kalender dinding/meja siap cetak dengan
                      hari libur nasional), <strong>Photo Layout Generator</strong> (susun cetak
                      pasfoto &amp; bingkai milimeter presisi, editor crop, serta fitur{' '}
                      <strong>AI Hapus Background &amp; Ganti Warna Latar</strong>), cetak massal
                      300 DPI, Galeri Template Publik, Verifikasi QR, Portal Peserta, mode PWA
                      Offline, serta integrasi Google Workspace (Sheets, Drive, dan Gmail) — Anda
                      menyatakan setuju untuk terikat oleh Syarat &amp; Ketentuan ini sesuai
                      peraturan perundang-undangan di Republik Indonesia, termasuk UU ITE, UU No. 27
                      Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP), UU No. 28 Tahun 2014
                      tentang Hak Cipta, dan UU No. 8 Tahun 1999 tentang Perlindungan Konsumen.
                    </p>
                  </Section>

                  <Section id="terms-2" title="2. Mode Penggunaan, Akun & Batas Harian Tanpa Langganan">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Pengguna Tamu (Tanpa Login)</strong> dapat mendesain sertifikat,
                        menguji pratinjau, memasang aplikasi sebagai PWA, dan mengunduh hingga{' '}
                        <strong>2 kali unduhan satuan per hari</strong> pada resolusi penuh{' '}
                        <strong>300 DPI</strong> tanpa watermark. Ekspor massal, Verifikasi QR,
                        Galeri Publik, serta integrasi Google Workspace tidak tersedia untuk Tamu.
                      </li>
                      <li>
                        <strong>Kewajiban Login Google untuk Kalender &amp; Photo Layout:</strong>{' '}
                        Akses editor <strong>Calendar Generator</strong> dan{' '}
                        <strong>Photo Layout Generator</strong> (termasuk saat mengklik kartu contoh
                        di Studio, tombol Buat Baru, maupun akses tautan langsung) mensyaratkan
                        pengguna masuk terlebih dahulu menggunakan akun <strong>Google</strong>.
                      </li>
                      <li>
                        Untuk unduhan ke-3 dan seterusnya pada hari yang sama, Tamu wajib masuk
                        dengan akun Google dan mengaktifkan paket berlangganan. Jatah harian 2/2
                        yang sudah terpakai pada sesi tamu langsung digabungkan ke akun tanpa reset
                        saat login maupun logout.
                      </li>
                      <li>
                        <strong>Akun Login Gratis</strong> memperoleh 2 unduhan satuan 300 DPI per
                        hari, akses editor Kalender &amp; Photo Layout (tanpa fitur AI Hapus
                        Background), Penyimpanan Cloud uji coba sebesar{' '}
                        <strong>{formatMb(pricing.freeCloudStorageMb)}</strong>, akses memakai
                        template publik di <code>/galeri</code>, serta hak ikut serta dalam Program
                        Referral.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-3"
                    title="3. Paket Langganan, Kuota Cloud, Kuota Hapus Background AI & Add-On Permanen"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Paket Pro (Individu):</strong> Ekspor satuan &amp; massal 300 DPI
                        tanpa batas, Penyimpanan Cloud{' '}
                        <strong>{formatMb(pricing.proCloudStorageMb)}</strong> (hingga{' '}
                        {pricing.proMaxCloudTemplates} template Cloud), Verifikasi QR &amp; Portal
                        Peserta hingga{' '}
                        <strong>
                          {pricing.proMonthlyCertQuota.toLocaleString('id-ID')} sertifikat/bulan
                        </strong>
                        , fitur <strong>AI Hapus Background &amp; Ganti Warna Pas Foto</strong>{' '}
                        dengan kuota <strong>{pricing.proDailyBgQuota ?? 5} kali/hari</strong> dan{' '}
                        <strong>{pricing.proMonthlyBgQuota ?? 100} kali/bulan</strong>, Studio
                        Desain Pro, hak publikasi karya di Galeri Template Publik, serta integrasi{' '}
                        <strong>Google Sheets</strong> dan <strong>Google Drive</strong>.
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
                        Logo Instansi pada halaman Verifikasi &amp; Portal, multi-halaman bebas
                        hingga <strong>12 halaman</strong> per template, Alat Percetakan (Bleed 3
                        mm, Crop Marks, imposisi N-up 1/2/4-up), serta{' '}
                        <strong>Kirim Massal PDF via Gmail</strong>.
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
                        kuota Cloud penuh, data Cloud pengguna <strong>tidak dihapus</strong> dan
                        beralih aman ke mode baca-saja (dapat diekspor sebagai{' '}
                        <code>.certpack</code> atau dihapus manual), sementara desain lokal di
                        browser tetap dapat disimpan. Kuota Add-On Cloud dan sisa saldo Add-On Hapus
                        Background permanen tetap tersimpan dan otomatis dapat digunakan kembali
                        saat paket Pro/Instansi diperpanjang.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="terms-4"
                    title="4. Galeri Template Publik, Program Komisi Kreator & Proteksi Remix"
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
                        <strong>Saldo Akun</strong> merupakan kredit internal non-tunai (tidak dapat
                        diuangkan atau ditarik ke rekening bank) yang menghimpun Top-Up resmi,
                        komisi Program Referral (<strong>{pricing.referralCommissionPct}%</strong>),
                        dan <strong>Komisi Kreator Galeri Publik</strong>. Saldo dapat digunakan
                        untuk membayar atau memotong biaya langganan, Add-On Kuota Cloud, Add-On
                        Kuota Hapus Background Pas Foto, maupun pembelian template premium di Galeri
                        Publik.
                      </li>
                      <li>
                        Segala bentuk penyalahgunaan seperti <em>self-referral</em>, pembuatan akun
                        fiktif, atau upaya <em>farming</em> komisi dilarang keras dan dapat
                        mengakibatkan pembatalan komisi maupun pembatasan akun.
                      </li>
                    </ul>
                  </Section>

                  <Section id="terms-6" title="6. Integrasi Google Workspace (Sheets, Drive & Gmail)">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        Penggunaan fitur impor <strong>Google Sheets</strong>, arsip &amp; tautan
                        berbagi <strong>Google Drive</strong>, serta pengiriman email massal{' '}
                        <strong>Gmail</strong> bersifat opsional dan hanya aktif setelah Anda
                        memberikan izin eksplisit melalui akun Google Anda.
                      </li>
                      <li>
                        Saat menggunakan fitur <strong>Kirim Massal PDF via Gmail</strong>, Anda
                        bertanggung jawab penuh memastikan seluruh penerima memiliki hubungan sah
                        dengan kegiatan/acara Anda, mematuhi batas kuota harian pengiriman Gmail,
                        dan tidak mengirimkan pesan spam atau melanggar hukum.
                      </li>
                      <li>
                        Saat mengaktifkan opsi tautan berbagi publik pada folder/file arsip Google
                        Drive untuk distribusi WhatsApp, Anda memahami bahwa siapa pun yang
                        menerima tautan tersebut dapat melihat dan mengunduh file PDF terkait.
                      </li>
                    </ul>
                  </Section>

                  <Section id="terms-7" title="7. Tanggung Jawab Konten Sertifikat, Tanda Tangan & HKI">
                    <p>
                      Pengguna bertanggung jawab penuh atas kebenaran data peserta (termasuk nama,
                      gelar akademik, dan nomor seri), izin penggunaan logo instansi, tanda tangan
                      digital dan stempel yang diunggah, serta keabsahan hukum sertifikat yang
                      diterbitkan. <strong>{legal.brandName}</strong> dilarang keras digunakan untuk
                      memalsukan ijazah, dokumen negara, surat keterangan resmi, atau sertifikat
                      tanpa wewenang penerbit yang sah.
                    </p>
                  </Section>
                </>
              )}

              {kind === 'privacy' && (
                <>
                  <Section id="privacy-1" title="1. Dasar Hukum & Komitmen Privasi (UU PDP No. 27/2022)">
                    <p>
                      {legal.operatorName} selaku Pengendali Data Pribadi untuk{' '}
                      <strong>{legal.brandName}</strong> berkomitmen memproses data pribadi secara
                      sah, terbatas, transparan, dan akurat sesuai Undang-Undang Nomor 27 Tahun 2022
                      tentang Pelindungan Data Pribadi (UU PDP), Peraturan Pemerintah Nomor 71 Tahun
                      2019 (PSTE), serta kebijakan data pengguna Google.
                    </p>
                  </Section>

                  <Section id="privacy-2" title="2. Data yang Kami Kumpulkan & Tujuan Pemrosesannya">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Data Identitas Akun Google:</strong> Nama tampilan, alamat email
                        terverifikasi, foto profil, dan identitas unik (UID) saat Anda masuk
                        menggunakan Google Sign-In untuk mengelola akun, langganan, dan sinkronisasi
                        Cloud.
                      </li>
                      <li>
                        <strong>Data Transaksi, Langganan, Kuota, Referral &amp; Kreator:</strong>{' '}
                        Status paket, kuota penyimpanan Cloud &amp; Add-On, pencatatan jumlah
                        pemakaian harian/bulanan &amp; saldo Add-On fitur Hapus Background Pas Foto,
                        riwayat pesanan, kode referral, mutasi Saldo Akun, serta statistik
                        penggunaan dan komisi karya di Galeri Template Publik. Kami{' '}
                        <strong>tidak</strong> menyimpan nomor kartu kredit/debit Anda karena
                        pembayaran daring diproses oleh Midtrans.
                      </li>
                      <li>
                        <strong>Data Desain Cloud, Galeri &amp; Verifikasi QR:</strong> Skema
                        template sertifikat, kalender, maupun proyek Photo Layout yang secara sadar
                        Anda sinkronkan ke Cloud atau ajukan ke Galeri Publik, metadata batch
                        penerbitan, kode verifikasi sertifikat, dan indeks hash satu arah{' '}
                        <strong>SHA-256</strong> untuk pencarian privat Portal Peserta.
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
                    title="3. Pemrosesan Lokal (Local-First), AI Hapus Background di Browser & Mode Offline PWA"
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
                      <strong>Arsip Google Drive</strong>, atau <strong>Kirim Massal Gmail</strong>.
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
                  </Section>

                  <Section
                    id="privacy-4"
                    title="4. Akses Google Workspace & Kepatuhan Google API Limited Use"
                  >
                    <p>
                      Ketika Anda memilih menghubungkan fitur Google Workspace pada Fase 3,{' '}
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
                        dihasilkan oleh {legal.brandName} beserta pengaturan tautan berbagi atas
                        konfirmasi Anda. Aplikasi tidak memiliki akses untuk melihat, membaca, atau
                        mengubah file pribadi Google Drive Anda lainnya.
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
                      memperbaiki, mengunduh salinan desain (<code>.certpack</code>), mencabut
                      persetujuan akses Google Workspace kapan saja (melalui tombol{' '}
                      <em>Putus Sesi</em> di aplikasi maupun halaman keamanan Akun Google Anda),
                      serta meminta penghapusan akun dan data Cloud Anda.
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
                        Workspace, dan database Cloud dilindungi enkripsi{' '}
                        <strong>HTTPS / TLS 1.3</strong>.
                      </li>
                      <li>
                        Data Cloud disimpan pada infrastruktur <strong>Google Cloud / Firebase</strong>{' '}
                        dengan enkripsi saat diam (<em>encryption at rest</em> standar AES-256),
                        sementara data lokal &amp; aset PWA offline tersimpan terisolasi di
                        penyimpanan asal (<em>same-origin</em>) browser perangkat Anda.
                      </li>
                    </ul>
                  </Section>

                  <Section id="security-2" title="2. Isolasi Akses & Kontrol Zero-Trust Database">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        Aturan keamanan database menggunakan prinsip <em>default-deny</em>: setiap
                        pengguna hanya dapat membaca dan mengelola template Cloud, profil, kuota,
                        saldo, dan riwayat miliknya sendiri.
                      </li>
                      <li>
                        Status paket langganan, Saldo Akun, kuota Add-On Cloud, kuota harian/bulanan
                        maupun batas saldo maksimal <strong>150 kuota</strong> Add-On Hapus
                        Background Pas Foto, pembelian template berbayar, serta kelayakan kreator
                        Galeri Publik divalidasi secara ketat melalui verifikasi token server dan
                        aturan keamanan database atomik untuk mencegah manipulasi di sisi browser.
                      </li>
                      <li>
                        Akses ke editor <strong>Calendar Generator</strong> dan{' '}
                        <strong>Photo Layout Generator</strong> dilindungi gerbang autentikasi
                        Google Sign-In, sedangkan fitur <strong>AI Hapus Background</strong>{' '}
                        memverifikasi status aktif paket Pro/Instansi serta ketersediaan kuota
                        secara server-side sebelum pemrosesan dimulai.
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
                    title="3. Isolasi Pemrosesan AI Lokal, Anti-Scraping Portal & IP Lock Privasi-Aman"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Isolasi Foto pada AI Hapus Background Lokal:</strong> Pemisahan
                        latar belakang pasfoto diproses terisolasi di dalam <em>sandbox</em> browser
                        pengguna tanpa mentransmisikan piksel foto mentah ke API AI eksternal,
                        meminimalkan risiko kebocoran data biometrik atau dokumen foto pribadi.
                      </li>
                      <li>
                        <strong>Portal Peserta Anti-Scraping (SHA-256):</strong> Halaman{' '}
                        <code>/portal/:slug</code> tidak pernah menampilkan daftar mentah seluruh
                        peserta ke publik. Pencocokan nama, email, atau nomor sertifikat dilakukan
                        menggunakan hash kriptografi satu arah <strong>SHA-256</strong>.
                      </li>
                      <li>
                        <strong>IP Lock Permanen Berbasis HMAC-SHA-256:</strong> Sidik jari anti-farming
                        untuk komisi template gratis dihitung di server Express menggunakan{' '}
                        <strong>HMAC-SHA-256</strong> dengan kunci pengacak rahasia sisi server (
                        <code>IP_LOCK_SALT</code>). Alamat IP mentah tidak pernah disimpan maupun
                        dapat direkonstruksi dari database.
                      </li>
                    </ul>
                  </Section>

                  <Section
                    id="security-4"
                    title="4. Keamanan Integrasi Google Workspace & Konfirmasi Eksplisit"
                  >
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong>Token Hanya di Memori (RAM):</strong> Access token Google Workspace
                        (Sheets, Drive, Gmail) disimpan eksklusif di memori sesi JavaScript, tidak
                        pernah ditulis ke <code>localStorage</code>/<code>sessionStorage</code>, dan
                        otomatis dibersihkan saat pengguna keluar akun.
                      </li>
                      <li>
                        <strong>Prinsip Izin Minimal:</strong> Aplikasi hanya meminta akses baca
                        Google Sheets, akses khusus file buatan aplikasi di Google Drive, dan akses
                        kirim saja pada Gmail tanpa membaca kotak masuk.
                      </li>
                      <li>
                        <strong>Gerbang Konfirmasi Wajib:</strong> Setiap aksi tulis atau kirim
                        (membuat folder &amp; mengunggah PDF ke Drive, mengaktifkan tautan berbagi,
                        serta mengirim email massal via Gmail) wajib melalui layar konfirmasi
                        eksplisit yang menampilkan akun pengirim, jumlah file/penerima, serta
                        pratinjau isi sebelum dieksekusi.
                      </li>
                    </ul>
                  </Section>

                  <Section id="security-5" title="5. Keamanan Pembayaran & Isolasi Rahasia Server">
                    <p>
                      Transaksi pembayaran online didelegasikan ke <strong>Midtrans</strong> yang
                      tersertifikasi <strong>PCI-DSS</strong>. Notifikasi status pembayaran
                      (webhook) diverifikasi menggunakan tanda tangan kriptografi{' '}
                      <strong>SHA-512</strong> dengan perbandingan <em>constant-time</em> di sisi
                      server. Seluruh kunci rahasia server (seperti kunci server Midtrans dan kunci
                      pengacak IP Lock) disimpan secara terisolasi pada variabel lingkungan server
                      dan tidak pernah dikirim ke browser.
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
