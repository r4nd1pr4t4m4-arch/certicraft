import { ArrowRight, Check, Crown, Lock } from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import {
  PRINT_FEATURE_META,
  type OfficeConversionQuotaStatus,
  type PrintCalculatorEntitlements,
  type PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';

interface PrintFeatureUpgradeModalProps {
  featureKey: PrintFeatureKey | null;
  entitlements: PrintCalculatorEntitlements;
  quotaStatus?: OfficeConversionQuotaStatus | null;
  contextDetail?: string | null;
  onClose: () => void;
  onNavigatePricing: () => void;
}

export function PrintFeatureUpgradeModal({
  featureKey,
  entitlements,
  quotaStatus,
  contextDetail,
  onClose,
  onNavigatePricing,
}: PrintFeatureUpgradeModalProps) {
  const { pricing } = useAccountStore();

  if (!featureKey) return null;

  const meta = PRINT_FEATURE_META[featureKey];
  const isInstitutionOnly = meta.requiredTier === 'institution';
  const requiredLabel = isInstitutionOnly
    ? 'Khusus Paket Instansi / Percetakan'
    : 'Tersedia di Paket Pro & Instansi';

  const resolvedContext =
    contextDetail ||
    (featureKey === 'office_conversion_quota' && quotaStatus && !quotaStatus.unlimited
      ? quotaStatus.exhaustedReason === 'monthly'
        ? `Kuota bulanan konversi DOCX/PPTX terpakai penuh (${quotaStatus.monthlyUsed}/${quotaStatus.monthlyLimit} bulan ini). Reset otomatis awal bulan depan.`
        : `Kuota harian konversi DOCX/PPTX terpakai penuh (${quotaStatus.dailyUsed}/${quotaStatus.dailyLimit} hari ini · ${quotaStatus.monthlyUsed}/${quotaStatus.monthlyLimit} bulan ini). Reset otomatis pukul 00:00.`
      : null);

  return (
    <Modal
      open={Boolean(featureKey)}
      onClose={onClose}
      title={meta.title}
      subtitle={`${requiredLabel} · Paket Anda saat ini: ${entitlements.tierLabel}`}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            Nanti Saja
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigatePricing();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0"
          >
            <Crown className="h-3.5 w-3.5" />
            <span>{meta.ctaLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {meta.subtitle}
            </p>
            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              {meta.mechanismSummary}
            </p>
            {resolvedContext && (
              <p className="pt-1 text-xs font-medium tabular-nums text-amber-700 dark:text-amber-400">
                {resolvedContext}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Manfaat utama yang langsung terbuka
          </div>
          <ul className="space-y-1.5">
            {meta.benefits.map((benefit) => (
              <li
                key={benefit}
                className="flex items-start gap-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
              >
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-zinc-200 pt-4 sm:grid-cols-2 dark:border-zinc-800">
          <div
            className={`rounded-lg border p-3 ${
              !isInstitutionOnly
                ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700/70 dark:bg-indigo-950/20'
                : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Paket Pro
              </span>
              {!isInstitutionOnly && (
                <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  Direkomendasikan
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
              {pricing.proMonthlyOriginalIdr > pricing.proMonthlyIdr && (
                <span className="text-[11px] text-zinc-400 line-through">
                  {formatIdr(pricing.proMonthlyOriginalIdr)}
                </span>
              )}
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {formatIdr(pricing.proMonthlyIdr)}
              </span>
              <span className="text-[11px] text-zinc-500">/bulan</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              Untuk kios & UMKM: multi-file & DOCX/PPTX tanpa batas, Smart Split PDF, Struk Thermal 58/80mm, Logo & QRIS, 50 pelanggan, dan Ringkasan Omzet.
            </p>
          </div>

          <div
            className={`rounded-lg border p-3 ${
              isInstitutionOnly
                ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700/70 dark:bg-indigo-950/20'
                : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Instansi / Percetakan
              </span>
              {isInstitutionOnly && (
                <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  Wajib untuk fitur ini
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
              {pricing.instMonthlyOriginalIdr > pricing.instMonthlyIdr && (
                <span className="text-[11px] text-zinc-400 line-through">
                  {formatIdr(pricing.instMonthlyOriginalIdr)}
                </span>
              )}
              <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {formatIdr(pricing.instMonthlyIdr)}
              </span>
              <span className="text-[11px] text-zinc-500">/bulan</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              Kontrol bisnis penuh: SPK Operator tanpa harga, PPN 11%, CRM & profil tanpa batas + auto-switch, Mode Pemilik ber-PIN (HPP & Laba), serta Ekspor Excel/CSV.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
