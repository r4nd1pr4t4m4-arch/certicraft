import { Cloud, AlertTriangle, PlusCircle, LogIn } from 'lucide-react';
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
  const {
    user,
    subscription,
    cloudUsage,
    getEffectiveTier,
    getEffectiveCloudQuotaMb,
    isGracefulCloudReadOnly,
  } = useAccountStore();

  const tier = getEffectiveTier();
  const quotaMb = getEffectiveCloudQuotaMb();
  const usedBytes = cloudUsage?.totalBytes ?? 0;
  const usedMb = usedBytes / (1024 * 1024);
  const pct = quotaMb > 0 ? Math.min(100, (usedMb / quotaMb) * 100) : 0;
  const isReadOnly = isGracefulCloudReadOnly();
  const isNearFull = pct >= 80;
  const isCritical = pct >= 95;

  if (!user) {
    return (
      <div className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
              <Cloud className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Penyimpanan Cloud myCertiCraft
            </span>
            <span className="font-mono text-[11px] font-medium text-zinc-500">Mode Tamu</span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Masuk dengan Google untuk memperoleh kuota Cloud gratis 5 MB, sinkronisasi lintas
            perangkat, dan akses paket Pro/Instansi.
          </p>
        </div>
        {onSignIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="mt-3 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          >
            <LogIn className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Masuk untuk Aktifkan Cloud</span>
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
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
          <Cloud className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          Penyimpanan Cloud ({tier === 'institution' ? 'Instansi' : tier === 'pro' ? 'Pro' : 'Gratis'})
        </span>
        <span className="font-mono font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
          {formatBytes(usedBytes)} / {formatMb(quotaMb)}
        </span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${Math.max(usedBytes > 0 ? 3 : 0, pct)}%` }}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
        <div className="flex flex-wrap items-center gap-x-2">
          <span>Template {formatBytes(cloudUsage?.templatesBytes ?? 0)}</span>
          {(cloudUsage?.assetsBytes ?? 0) > 0 && (
            <>
              <span>·</span>
              <span>Aset {formatBytes(cloudUsage?.assetsBytes ?? 0)}</span>
            </>
          )}
          <span>·</span>
          <span>Batch {formatBytes(cloudUsage?.batchesBytes ?? 0)}</span>
          {(subscription?.permanentAddonMb ?? 0) > 0 && (
            <>
              <span>·</span>
              <span className="text-indigo-600 dark:text-indigo-400">
                Add-On +{subscription?.permanentAddonMb} MB
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onOpenCloudDrawer && (
            <button
              type="button"
              onClick={onOpenCloudDrawer}
              className="font-semibold text-zinc-700 hover:underline dark:text-zinc-300"
            >
              Kelola Cloud
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPricing}
            className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            <PlusCircle className="h-3 w-3" />
            <span>{tier === 'free' ? 'Upgrade' : 'Add-On'}</span>
          </button>
        </div>
      </div>

      {isReadOnly && (
        <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Mode Cloud baca-saja (penuh atau paket kedaluwarsa). Data Anda tetap aman &amp; editor
            lokal tetap berfungsi normal.
          </span>
        </div>
      )}
    </div>
  );
}
