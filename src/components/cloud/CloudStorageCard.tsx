import { Cloud, AlertTriangle, PlusCircle, LogIn, Loader2 } from 'lucide-react';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatMb } from '@/src/lib/cloud/pricing-engine';
import { formatBytes } from '@/src/lib/storage';

interface CloudStorageCardProps {
  onOpenPricing: () => void;
  onOpenCloudDrawer?: () => void;
  onSignIn?: () => void;
}

export function CloudStorageCard({
  onOpenPricing,
  onOpenCloudDrawer,
  onSignIn,
}: CloudStorageCardProps) {
  const user = useAccountStore((s) => s.user);
  const subscription = useAccountStore((s) => s.subscription);
  const cloudUsage = useAccountStore((s) => s.cloudUsage);
  const pricing = useAccountStore((s) => s.pricing);
  const signingIn = useAccountStore((s) => s.signingIn);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const getEffectiveCloudQuotaMb = useAccountStore((s) => s.getEffectiveCloudQuotaMb);
  const isGracefulCloudReadOnly = useAccountStore((s) => s.isGracefulCloudReadOnly);

  const tier = getEffectiveTier();
  const quotaMb = Math.max(0, Number.isFinite(getEffectiveCloudQuotaMb()) ? getEffectiveCloudQuotaMb() : 0);
  const freeQuotaMb = Math.max(
    0,
    Number.isFinite(pricing.freeCloudStorageMb) ? pricing.freeCloudStorageMb : 5
  );
  const usedBytes = Math.max(0, Number.isFinite(cloudUsage?.totalBytes) ? (cloudUsage?.totalBytes ?? 0) : 0);
  const usedMb = usedBytes / (1024 * 1024);
  const pct = quotaMb > 0 ? Math.min(100, (usedMb / quotaMb) * 100) : 0;
  const isReadOnly = isGracefulCloudReadOnly();
  const isNearFull = pct >= 80;
  const isCritical = pct >= 95;

  if (!user) {
    return (
      <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="flex min-w-0 items-center gap-2 font-semibold text-zinc-800 dark:text-zinc-200">
              <Cloud className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="truncate">Penyimpanan Cloud myCertiCraft</span>
            </span>
            <span className="shrink-0 font-mono text-xs font-medium text-zinc-500">Mode Tamu</span>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Masuk dengan Google untuk memperoleh kuota Cloud gratis {formatMb(freeQuotaMb)},
            sinkronisasi lintas perangkat, dan akses paket Pro/Instansi.
          </p>
        </div>
        {onSignIn && (
          <button
            type="button"
            disabled={signingIn}
            onClick={onSignIn}
            className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200/90 bg-zinc-50 px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            {signingIn ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
            ) : (
              <LogIn className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            )}
            <span>{signingIn ? 'Menghubungkan Google...' : 'Masuk untuk Aktifkan Cloud'}</span>
          </button>
        )}
      </div>
    );
  }

  const barColor = isCritical
    ? 'bg-red-600'
    : isNearFull
      ? 'bg-amber-500'
      : 'bg-indigo-600';

  return (
    <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <span className="flex min-w-0 items-center gap-2 font-semibold text-zinc-800 dark:text-zinc-200">
            <Cloud className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="truncate">
              Penyimpanan Cloud ({tier === 'institution' ? 'Instansi' : tier === 'pro' ? 'Pro' : 'Gratis'})
            </span>
          </span>
          <span className="shrink-0 font-mono text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
            {formatBytes(usedBytes)} / {formatMb(quotaMb)}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Penggunaan kuota penyimpanan Cloud"
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${Math.max(usedBytes > 0 ? 3 : 0, pct)}%` }}
          />
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>Template {formatBytes(cloudUsage?.templatesBytes ?? 0)}</span>
          {(cloudUsage?.assetsBytes ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>Aset {formatBytes(cloudUsage?.assetsBytes ?? 0)}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>Batch {formatBytes(cloudUsage?.batchesBytes ?? 0)}</span>
          {(subscription?.permanentAddonMb ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-indigo-600 dark:text-indigo-400">
                Add-On +{subscription?.permanentAddonMb} MB
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          {onOpenCloudDrawer && (
            <button
              type="button"
              onClick={onOpenCloudDrawer}
              className="inline-flex min-h-[36px] items-center font-semibold text-zinc-700 transition-colors hover:text-zinc-950 hover:underline dark:text-zinc-300 dark:hover:text-white"
            >
              Kelola Cloud
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPricing}
            className="inline-flex min-h-[36px] items-center gap-1 font-semibold text-indigo-600 transition-colors hover:text-indigo-700 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>{tier === 'free' ? 'Upgrade' : 'Add-On'}</span>
          </button>
        </div>
      </div>

      {isReadOnly && (
        <div className="mt-3.5 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Mode Cloud baca-saja (penuh atau paket kedaluwarsa). Data Anda tetap aman &amp; editor
            lokal tetap berfungsi normal.
          </span>
        </div>
      )}
    </div>
  );
}
