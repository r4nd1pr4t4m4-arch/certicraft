import { useState } from 'react';
import { Crown, Lock, LogIn, HardDrive, ArrowRight } from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { FREE_DAILY_DOWNLOAD_LIMIT, formatIdr } from '@/src/lib/cloud/pricing-engine';

export type UpgradeReason =
  | 'guest_daily_limit'
  | 'free_daily_limit'
  | 'bulk_locked'
  | 'cloud_full'
  | 'publish_locked';

interface QuotaUpgradeModalProps {
  reason: UpgradeReason | null;
  onClose: () => void;
  onNavigatePricing: () => void;
}

export function QuotaUpgradeModal({
  reason,
  onClose,
  onNavigatePricing,
}: QuotaUpgradeModalProps) {
  const { pricing, signInWithGoogle } = useAccountStore();
  const { toast } = useUiStore();
  const [signingIn, setSigningIn] = useState(false);

  if (!reason) return null;

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
      toast('Berhasil masuk. Pilih paket Pro atau Instansi untuk unduhan tanpa batas.', 'success');
      onClose();
    } catch {
      toast('Login Google dibatalkan atau gagal.', 'error');
    } finally {
      setSigningIn(false);
    }
  };

  const configMap: Record<
    UpgradeReason,
    { title: string; subtitle: string; body: string; showLogin: boolean; cta: string }
  > = {
    guest_daily_limit: {
      title: `Batas ${FREE_DAILY_DOWNLOAD_LIMIT} Unduhan Harian Tercapai`,
      subtitle: 'Tamu dibatasi maksimal 2 kali unduh satuan (300 DPI) per hari.',
      body: 'Untuk unduhan ke-3 dan seterusnya hari ini, silakan masuk dengan akun Google lalu aktifkan paket Pro atau Instansi/Percetakan. Jatah harian 2/2 hari ini tidak direset saat login akun Gratis — hanya reset otomatis keesokan harinya pukul 00:00 atau langsung tanpa batas setelah berlangganan.',
      showLogin: true,
      cta: 'Lihat Paket Langganan',
    },
    free_daily_limit: {
      title: `Kuota Gratis Hari Ini Habis (${FREE_DAILY_DOWNLOAD_LIMIT}/${FREE_DAILY_DOWNLOAD_LIMIT})`,
      subtitle: 'Akun Gratis mendapatkan 2 unduhan satuan 300 DPI setiap hari.',
      body: `Tingkatkan ke paket Pro mulai ${formatIdr(pricing.proMonthlyIdr)}/bulan untuk membuka unduhan satuan & massal tanpa batas, QR Verifikasi, Portal Peserta, dan Penyimpanan Cloud hingga ${pricing.proCloudStorageMb} MB.`,
      showLogin: false,
      cta: 'Tingkatkan ke Pro / Instansi',
    },
    bulk_locked: {
      title: 'Ekspor Massal Khusus Pelanggan Pro & Instansi',
      subtitle: 'Akun Tamu dan Gratis hanya dapat mengunduh sertifikat secara satuan.',
      body: 'Anda tetap dapat mengimpor file Excel untuk menguji pratinjau data. Untuk mengunduh ratusan lembar PDF Duplex atau PNG .zip per batch sekaligus, aktifkan paket Pro atau Instansi/Percetakan.',
      showLogin: false,
      cta: 'Buka Akses Ekspor Massal',
    },
    publish_locked: {
      title: 'Penerbitan QR Verifikasi & Portal Peserta',
      subtitle: 'Fitur verifikasi keaslian online tersedia untuk paket Pro & Instansi/Percetakan.',
      body: 'Terbitkan kode verifikasi unik MCC-YYYY-XXXXXXX, aktifkan halaman cek keaslian publik, dan sediakan Portal Peserta mandiri agar penerima bisa mengunduh PDF 300 DPI sendiri.',
      showLogin: false,
      cta: 'Aktifkan Paket Pro / Instansi',
    },
    cloud_full: {
      title: 'Kuota Penyimpanan Cloud Penuh atau Baca-Saja',
      subtitle: 'Data Anda tetap aman dan tidak dihapus.',
      body: 'Anda masih dapat mengedit template lokal di browser dan mengekspor cadangan .certpack. Untuk kembali menyimpan ke Cloud, hapus template/batch lama, perpanjang paket, atau beli Add-On Kuota Permanen.',
      showLogin: false,
      cta: 'Kelola Paket & Add-On Kuota',
    },
  };

  const cfg = configMap[reason];

  return (
    <Modal
      open={Boolean(reason)}
      onClose={onClose}
      title={cfg.title}
      subtitle={cfg.subtitle}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Nanti Saja
          </button>
          {cfg.showLogin && (
            <button
              type="button"
              disabled={signingIn}
              onClick={handleLogin}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-600 px-3.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-400 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{signingIn ? 'Memuat...' : 'Masuk Google'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigatePricing();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Crown className="h-3.5 w-3.5" />
            <span>{cfg.cta}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
          {reason === 'cloud_full' ? (
            <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : (
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          )}
          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">{cfg.body}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100">Pro (Individu)</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              {pricing.proMonthlyOriginalIdr > pricing.proMonthlyIdr && (
                <span className="font-mono text-[11px] text-zinc-400 line-through tabular-nums dark:text-zinc-500">
                  {formatIdr(pricing.proMonthlyOriginalIdr)}
                </span>
              )}
              <span className="font-mono text-sm font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
                {formatIdr(pricing.proMonthlyIdr)}
                <span className="text-[11px] font-normal text-zinc-500">/bln</span>
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Ekspor Massal · {pricing.proCloudStorageMb} MB Cloud · {pricing.proMonthlyCertQuota}{' '}
              QR/bln
            </div>
          </div>
          <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
              Instansi / Percetakan
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              {pricing.instMonthlyOriginalIdr > pricing.instMonthlyIdr && (
                <span className="font-mono text-[11px] text-zinc-400 line-through tabular-nums dark:text-zinc-500">
                  {formatIdr(pricing.instMonthlyOriginalIdr)}
                </span>
              )}
              <span className="font-mono text-sm font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
                {formatIdr(pricing.instMonthlyIdr)}
                <span className="text-[11px] font-normal text-zinc-500">/bln</span>
              </span>
            </div>
            <div className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Branding Logo · 1 GB Cloud · {pricing.instMonthlyCertQuota.toLocaleString('id-ID')}{' '}
              QR/bln
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
