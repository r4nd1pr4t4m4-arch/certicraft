import React, { useEffect, useState } from 'react';
import {
  Plus,
  Copy,
  Trash2,
  Save,
  Star,
  Loader2,
  RotateCcw,
  Lock,
  Upload,
  KeyRound,
  ShieldCheck,
  Image as ImageIcon,
  QrCode,
  ArrowUpRight,
} from 'lucide-react';
import { createId } from '@/src/lib/utils/id';
import { compressBrandingImageToDataUrl } from '@/src/lib/print-calculator/analyzer';
import type {
  PrintCalculatorEntitlements,
  PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';
import {
  createDefaultCogsConfig,
  createDefaultPackagePresets,
  DEFAULT_COLOR_SETTINGS,
} from '@/src/lib/print-calculator/starters';
import type {
  NupLayoutId,
  PrintPriceProfile,
  PrintQualityId,
  PrintShopConfig,
  PrintSideMode,
  PrintUiVisibilityMap,
  RoundingMode,
  RoundingStepIdr,
  ThermalWidthMm,
  WholesaleScope,
} from '@/src/lib/print-calculator/types';
import type { PrintSettingsSection } from '@/src/lib/routing/app-routes';

interface PriceListSettingsTabProps {
  profiles: PrintPriceProfile[];
  activeProfileId: string;
  shopConfig: PrintShopConfig | null;
  ownerUnlocked: boolean;
  entitlements: PrintCalculatorEntitlements;
  uiVisibility?: PrintUiVisibilityMap;
  activeSection?: PrintSettingsSection;
  onSelectSection?: (section: PrintSettingsSection, options?: { replace?: boolean }) => void;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (profile: PrintPriceProfile) => Promise<void>;
  onCreateProfile: (basedOn: PrintPriceProfile) => Promise<void>;
  onSetDefaultProfile: (id: string) => Promise<void>;
  onDeleteProfile: (id: string) => Promise<void>;
  onSaveShopConfig: (config: PrintShopConfig) => Promise<void>;
  onRequestUnlockOwner: () => void;
  onRequestChangePin: () => void;
  onRequestUpgrade: (featureKey: PrintFeatureKey, detail?: string) => void;
  onToast: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

type SettingsSection = PrintSettingsSection;

function parseNum(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function PriceListSettingsTab({
  profiles,
  activeProfileId,
  shopConfig,
  ownerUnlocked,
  entitlements,
  uiVisibility,
  activeSection,
  onSelectSection,
  onSelectProfile,
  onSaveProfile,
  onCreateProfile,
  onSetDefaultProfile,
  onDeleteProfile,
  onSaveShopConfig,
  onRequestUnlockOwner,
  onRequestChangePin,
  onRequestUpgrade,
  onToast,
}: PriceListSettingsTabProps) {
  const selected = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const [draft, setDraft] = useState<PrintPriceProfile | null>(selected ?? null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localSection, setLocalSection] = useState<SettingsSection>(activeSection ?? 'general');
  const section: SettingsSection = activeSection ?? localSection;

  const setSection = (nextSection: SettingsSection, options?: { replace?: boolean }) => {
    if (onSelectSection) {
      onSelectSection(nextSection, options);
    } else {
      setLocalSection(nextSection);
    }
  };

  const showAdvancedSettingsTabs = uiVisibility ? uiVisibility.settings_advanced_tabs : true;

  const [shopDraft, setShopDraft] = useState<PrintShopConfig | null>(shopConfig ?? null);
  const [shopDirty, setShopDirty] = useState(false);
  const [savingShop, setSavingShop] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'qris' | null>(null);

  useEffect(() => {
    if (selected) {
      setDraft(structuredClone(selected));
      setDirty(false);
    }
  }, [selected]);

  useEffect(() => {
    if (shopConfig) {
      setShopDraft(structuredClone(shopConfig));
      setShopDirty(false);
    }
  }, [shopConfig]);

  useEffect(() => {
    if (
      !showAdvancedSettingsTabs &&
      section !== 'general' &&
      section !== 'papers' &&
      section !== 'cover_finishing'
    ) {
      if (onSelectSection) {
        onSelectSection('general', { replace: true });
      } else {
        setLocalSection('general');
      }
    }
  }, [showAdvancedSettingsTabs, section, onSelectSection]);

  if (!draft) return null;

  const updateDraft = (updater: (prev: PrintPriceProfile) => PrintPriceProfile) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setDirty(true);
  };

  const updateShopDraft = (updater: (prev: PrintShopConfig) => PrintShopConfig) => {
    setShopDraft((prev) => (prev ? updater(prev) : prev));
    setShopDirty(true);
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveProfile(draft);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveShop = async () => {
    if (!shopDraft) return;
    setSavingShop(true);
    try {
      await onSaveShopConfig(shopDraft);
      setShopDirty(false);
    } finally {
      setSavingShop(false);
    }
  };

  const handleUploadBrandingImage = async (kind: 'logo' | 'qris', file: File | undefined) => {
    if (!file) return;
    setUploadingAsset(kind);
    try {
      const dataUrl = await compressBrandingImageToDataUrl(
        file,
        kind === 'logo' ? 380 : 420,
        kind === 'logo'
      );
      updateShopDraft((prev) =>
        kind === 'logo'
          ? { ...prev, shopLogoDataUrl: dataUrl }
          : { ...prev, shopQrisDataUrl: dataUrl }
      );
      onToast(
        kind === 'logo'
          ? 'Logo toko siap. Tekan Simpan Pengaturan Toko untuk sinkron ke Cloud.'
          : 'Gambar QRIS siap. Tekan Simpan Pengaturan Toko untuk sinkron ke Cloud.',
        'info'
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Gagal memproses gambar.',
        'error'
      );
    } finally {
      setUploadingAsset(null);
    }
  };

  const maxProfiles = entitlements.maxPriceProfiles;
  const atProfileLimit = maxProfiles !== null && profiles.length >= maxProfiles;

  const allSectionTabs: Array<{ id: SettingsSection; label: string; locked?: boolean; advanced?: boolean }> = [
    { id: 'general', label: 'Umum, Minimal Order & Pembulatan' },
    { id: 'papers', label: 'Kertas & Cakupan Warna' },
    { id: 'quality_nup', label: 'Kualitas & N-up / Booklet', advanced: true },
    { id: 'cover_finishing', label: 'Cover Jilid & Finishing' },
    { id: 'cut_edit', label: 'Jasa Potong & Edit File', advanced: true },
    { id: 'color', label: 'Kalibrasi Deteksi Warna', advanced: true },
    {
      id: 'branding_pos',
      label: 'Branding, QRIS, Thermal & Preset',
      locked: !entitlements.canUseShopBranding,
      advanced: true,
    },
    {
      id: 'owner_hpp',
      label: 'Mode Pemilik: HPP & PIN',
      locked: !entitlements.canUseOwnerPinAndHpp,
      advanced: true,
    },
  ];
  const sectionTabs = showAdvancedSettingsTabs
    ? allSectionTabs
    : allSectionTabs.filter((t) => !t.advanced);

  return (
    <div className="space-y-5">
      {/* Multi-profile Switcher & Save Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          {profiles.map((p) => {
            const isCurrent = p.id === draft.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProfile(p.id)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                  isCurrent
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {p.isDefault && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />}
                <span>{p.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            disabled={!atProfileLimit && profiles.length >= 15}
            onClick={() => {
              if (atProfileLimit) {
                onRequestUpgrade(
                  'price_profile_limit',
                  `Paket ${entitlements.tierLabel} mendukung hingga ${maxProfiles} profil harga. Saat ini Anda memiliki ${profiles.length} profil.`
                );
                return;
              }
              void onCreateProfile(draft);
            }}
            title={
              atProfileLimit
                ? `Batas ${maxProfiles} profil harga tercapai pada paket ${entitlements.tierLabel}`
                : 'Duplikasi profil aktif menjadi profil harga baru'
            }
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed px-3 text-xs font-medium transition-colors disabled:opacity-40 ${
              atProfileLimit
                ? 'border-amber-300 bg-amber-50/70 text-amber-800 hover:border-amber-400 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
                : 'border-zinc-300 text-zinc-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-indigo-500 dark:hover:text-indigo-400'
            }`}
          >
            {atProfileLimit ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>
              Duplikasi Profil
              {maxProfiles !== null ? ` (${profiles.length}/${maxProfiles})` : ''}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!draft.isDefault && (
            <button
              type="button"
              onClick={() => void onSetDefaultProfile(draft.id)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Star className="h-3.5 w-3.5" />
              <span>Jadikan Default</span>
            </button>
          )}
          {profiles.length > 1 && (
            <button
              type="button"
              onClick={() => void onDeleteProfile(draft.id)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-zinc-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus Profil</span>
            </button>
          )}
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void handleSave()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{dirty ? 'Simpan Perubahan' : 'Tersimpan di Cloud'}</span>
          </button>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        {sectionTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${
              section === t.id
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'bg-white text-zinc-600 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            {t.locked && <Lock className="h-3 w-3 opacity-75" />}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* SECTION 1: General, Shop Identity, Minimum Order, Auto-Rounding, Wholesale */}
      {section === 'general' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Profile & Shop Identity */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Identitas Profil &amp; Kop Nota Percetakan
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Tampil otomatis pada header nota PDF dan ringkasan WhatsApp.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Nama Profil Harga
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => updateDraft((p) => ({ ...p, name: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Nama Percetakan / Toko
                </span>
                <input
                  type="text"
                  maxLength={120}
                  value={draft.shopName}
                  onChange={(e) => updateDraft((p) => ({ ...p, shopName: e.target.value }))}
                  placeholder="Contoh: PrintKu Digital"
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Deskripsi Profil
              </span>
              <input
                type="text"
                maxLength={240}
                value={draft.description}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, description: e.target.value }))
                }
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  No. WhatsApp / Telepon Toko
                </span>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.shopPhone}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, shopPhone: e.target.value }))
                  }
                  placeholder="0812-xxxx-xxxx"
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Alamat Percetakan
                </span>
                <input
                  type="text"
                  maxLength={240}
                  value={draft.shopAddress}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, shopAddress: e.target.value }))
                  }
                  placeholder="Jl. Merdeka No. 10, Bandung"
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Catatan Footer Nota
              </span>
              <textarea
                rows={2}
                maxLength={300}
                value={draft.shopFooterNote}
                onChange={(e) =>
                  updateDraft((p) => ({ ...p, shopFooterNote: e.target.value }))
                }
                className="w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </label>
          </div>

          {/* Minimum Order, Auto-Rounding & Wholesale */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Aturan Kasir: Minimal Order, Pembulatan &amp; Diskon Grosir
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Diterapkan otomatis saat menghitung total keranjang transaksi.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Minimal Order (Rp)
                </span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={draft.minOrderIdr}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      minOrderIdr: parseNum(e.target.value),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Pembulatan Otomatis
                </span>
                <select
                  value={draft.roundingStepIdr}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      roundingStepIdr: Number(e.target.value) as RoundingStepIdr,
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value={0}>Tanpa Pembulatan</option>
                  <option value={500}>Kelipatan Rp500</option>
                  <option value={1000}>Kelipatan Rp1.000</option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Arah Pembulatan
                </span>
                <select
                  disabled={draft.roundingStepIdr === 0}
                  value={draft.roundingMode}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      roundingMode: e.target.value as RoundingMode,
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 disabled:opacity-50 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="ceil">Ke Atas (Ceil)</option>
                  <option value="nearest">Terdekat (Round)</option>
                </select>
              </label>
            </div>

            {/* Wholesale Discounts */}
            <div className="space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Diskon Grosir Otomatis (Berdasarkan Total Lembar Fisik)
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Berlaku pada subtotal biaya cetak; tidak menggerus biaya cover/jasa edit.
                  </p>
                </div>
                <select
                  value={draft.wholesaleScope}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      wholesaleScope: e.target.value as WholesaleScope,
                    }))
                  }
                  className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  <option value="cart_total">Akumulasi Total Keranjang</option>
                  <option value="per_file">Hitung Per File</option>
                </select>
              </div>

              <div className="space-y-2">
                {draft.wholesaleTiers.map((tier, idx) => (
                  <div key={tier.id} className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500">Min.</span>
                    <input
                      type="number"
                      min={1}
                      value={tier.minSheets}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          wholesaleTiers: p.wholesaleTiers.map((w, i) =>
                            i === idx ? { ...w, minSheets: Math.max(1, parseNum(e.target.value)) } : w
                          ),
                        }))
                      }
                      className="h-8 w-24 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <span className="text-xs text-zinc-500">lembar → Diskon</span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      step={0.5}
                      value={tier.discountPct}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          wholesaleTiers: p.wholesaleTiers.map((w, i) =>
                            i === idx
                              ? { ...w, discountPct: Math.min(90, parseNum(e.target.value)) }
                              : w
                          ),
                        }))
                      }
                      className="h-8 w-20 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <span className="text-xs text-zinc-500">%</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          wholesaleTiers: p.wholesaleTiers.filter((_, i) => i !== idx),
                        }))
                      }
                      className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      aria-label="Hapus tingkat diskon"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={draft.wholesaleTiers.length >= 10}
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    wholesaleTiers: [
                      ...p.wholesaleTiers,
                      {
                        id: `ws_${createId().slice(0, 6)}`,
                        minSheets: 1000,
                        discountPct: 20,
                      },
                    ],
                  }))
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Tingkat Diskon</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Paper & Color Coverage Matrix */}
      {section === 'papers' && (
        <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Matriks Harga Kertas × Cakupan Warna (Rp per Sisi / Halaman Cetak)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Atur harga untuk mode <strong>Satu Sisi</strong> dan <strong>Dupleks (per muka bolak-balik)</strong> pada 4 kategori warna.
              </p>
            </div>
            <button
              type="button"
              disabled={draft.paperTypes.length >= 25}
              onClick={() =>
                updateDraft((p) => ({
                  ...p,
                  paperTypes: [
                    ...p.paperTypes,
                    {
                      id: `paper_${createId().slice(0, 6)}`,
                      name: 'Kertas Baru',
                      sizeLabel: 'A4',
                      simplex: { bw: 500, color_low: 1000, color_mid: 1500, color_high: 2000 },
                      duplex: { bw: 400, color_low: 850, color_mid: 1300, color_high: 1800 },
                    },
                  ],
                }))
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Jenis Kertas</span>
            </button>
          </div>

          <div className="space-y-4">
            {draft.paperTypes.map((paper, idx) => (
              <div
                key={paper.id}
                className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={80}
                    value={paper.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        paperTypes: p.paperTypes.map((pt, i) =>
                          i === idx ? { ...pt, name: e.target.value } : pt
                        ),
                      }))
                    }
                    placeholder="Nama Kertas (mis. HVS 70gsm)"
                    className="h-8 w-52 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    maxLength={40}
                    value={paper.sizeLabel}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        paperTypes: p.paperTypes.map((pt, i) =>
                          i === idx ? { ...pt, sizeLabel: e.target.value } : pt
                        ),
                      }))
                    }
                    placeholder="Ukuran (A4 / F4 / A3)"
                    className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                  />
                  {draft.paperTypes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          paperTypes: p.paperTypes.filter((_, i) => i !== idx),
                        }))
                      }
                      className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                        <th className="py-1.5 pr-3">Mode Sisi</th>
                        <th className="px-2 py-1.5">100% Hitam Putih</th>
                        <th className="px-2 py-1.5">Warna ≤ 30%</th>
                        <th className="px-2 py-1.5">Warna ≤ 60%</th>
                        <th className="px-2 py-1.5">Warna &gt; 60%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                      {(['simplex', 'duplex'] as const).map((mode) => (
                        <tr key={mode}>
                          <td className="py-2 pr-3 font-medium text-zinc-700 dark:text-zinc-300">
                            {mode === 'simplex' ? 'Satu Sisi (Rp/hal)' : 'Dupleks (Rp/muka)'}
                          </td>
                          {(['bw', 'color_low', 'color_mid', 'color_high'] as const).map(
                            (tier) => (
                              <td key={tier} className="px-2 py-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  step={50}
                                  value={paper[mode][tier]}
                                  onChange={(e) => {
                                    const val = parseNum(e.target.value);
                                    updateDraft((p) => ({
                                      ...p,
                                      paperTypes: p.paperTypes.map((pt, i) =>
                                        i === idx
                                          ? {
                                              ...pt,
                                              [mode]: { ...pt[mode], [tier]: val },
                                            }
                                          : pt
                                      ),
                                    }));
                                  }}
                                  className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs text-zinc-900 tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                                />
                              </td>
                            )
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3: Print Quality & N-up / Booklet */}
      {section === 'quality_nup' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Print Quality */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Opsi Kualitas Cetak (Standar / Foto / Borderless)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Tambahan tarif di atas harga cetak standar, bisa nominal tetap per sisi cetak atau persentase.
              </p>
            </div>
            <div className="space-y-3">
              {draft.printQualityOptions.map((q, idx) => (
                <div
                  key={q.id}
                  className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={q.label}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          printQualityOptions: p.printQualityOptions.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item
                          ),
                        }))
                      }
                      className="h-8 w-44 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <span className="font-mono text-[11px] text-zinc-400">{q.id}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={q.surchargeType}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          printQualityOptions: p.printQualityOptions.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  surchargeType: e.target.value as
                                    | 'fixed_per_side'
                                    | 'percent',
                                }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                    >
                      <option value="fixed_per_side">Tambah Rp / Sisi Cetak</option>
                      <option value="percent">Tambah Persentase (%)</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={q.surchargeType === 'percent' ? 5 : 100}
                      value={q.surchargeValue}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          printQualityOptions: p.printQualityOptions.map((item, i) =>
                            i === idx
                              ? { ...item, surchargeValue: parseNum(e.target.value) }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* N-up & Booklet */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Tata Letak N-up (1-in-1 / 2-in-1 / 4-in-1 / Booklet)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Sistem otomatis menghitung ulang jumlah sisi &amp; lembar fisik. Anda dapat menambahkan biaya setting/lipat N-up di bawah.
              </p>
            </div>
            <div className="space-y-3">
              {draft.nupOptions.map((n, idx) => (
                <div
                  key={n.id}
                  className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {n.label}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {n.description}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={n.extraFeeType}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          nupOptions: p.nupOptions.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  extraFeeType: e.target.value as
                                    | 'per_side'
                                    | 'per_document',
                                }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                    >
                      <option value="per_document">Biaya Tambahan / Dokumen</option>
                      <option value="per_side">Biaya Tambahan / Sisi Cetak</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={n.extraFeeIdr}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          nupOptions: p.nupOptions.map((item, i) =>
                            i === idx
                              ? { ...item, extraFeeIdr: parseNum(e.target.value) }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: Binding Covers & Finishing */}
      {section === 'cover_finishing' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Binding Covers */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Biaya Cover Jilid (Mika / Bufalo / Hardcover)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Tarif per dokumen/rangkap.
                </p>
              </div>
              <button
                type="button"
                disabled={draft.coverOptions.length >= 20}
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    coverOptions: [
                      ...p.coverOptions,
                      {
                        id: `cover_${createId().slice(0, 6)}`,
                        name: 'Cover Baru',
                        priceIdr: 3000,
                      },
                    ],
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2">
              {draft.coverOptions.map((c, idx) => (
                <div key={c.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={80}
                    value={c.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        coverOptions: p.coverOptions.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={c.priceIdr}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        coverOptions: p.coverOptions.map((item, i) =>
                          i === idx ? { ...item, priceIdr: parseNum(e.target.value) } : item
                        ),
                      }))
                    }
                    className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  {draft.coverOptions.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          coverOptions: p.coverOptions.filter((_, i) => i !== idx),
                        }))
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      aria-label="Hapus cover"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Finishing Options */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Jilid &amp; Finishing (Lakban, Spiral, Staples, Laminasi)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Dapat dihitung per dokumen/rangkap atau per lembar fisik.
                </p>
              </div>
              <button
                type="button"
                disabled={draft.finishingOptions.length >= 30}
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    finishingOptions: [
                      ...p.finishingOptions,
                      {
                        id: `fin_${createId().slice(0, 6)}`,
                        name: 'Finishing Baru',
                        unit: 'per_document',
                        priceIdr: 5000,
                      },
                    ],
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2">
              {draft.finishingOptions.map((f, idx) => (
                <div key={f.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    type="text"
                    maxLength={80}
                    value={f.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        finishingOptions: p.finishingOptions.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    className="h-8 min-w-[140px] flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <select
                    value={f.unit}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        finishingOptions: p.finishingOptions.map((item, i) =>
                          i === idx
                            ? { ...item, unit: e.target.value as 'per_document' | 'per_sheet' }
                            : item
                        ),
                      }))
                    }
                    className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="per_document">/ Dokumen</option>
                    <option value="per_sheet">/ Lembar</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={f.priceIdr}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        finishingOptions: p.finishingOptions.map((item, i) =>
                          i === idx ? { ...item, priceIdr: parseNum(e.target.value) } : item
                        ),
                      }))
                    }
                    className="h-8 w-24 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        finishingOptions: p.finishingOptions.filter((_, i) => i !== idx),
                      }))
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    aria-label="Hapus finishing"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: Cutting & Edit/Formatting Services */}
      {section === 'cut_edit' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Paper Cutting */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Daftar Tarif Jasa Potong Kertas
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Potong sisir, bagi 2/4, potong presisi per lembar, atau paket mesin potong.
                </p>
              </div>
              <button
                type="button"
                disabled={draft.cuttingOptions.length >= 20}
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    cuttingOptions: [
                      ...p.cuttingOptions,
                      {
                        id: `cut_${createId().slice(0, 6)}`,
                        name: 'Jasa Potong Baru',
                        unit: 'per_document',
                        priceIdr: 3000,
                      },
                    ],
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2">
              {draft.cuttingOptions.map((c, idx) => (
                <div key={c.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    type="text"
                    maxLength={80}
                    value={c.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        cuttingOptions: p.cuttingOptions.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    className="h-8 min-w-[140px] flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <select
                    value={c.unit}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        cuttingOptions: p.cuttingOptions.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                unit: e.target.value as
                                  | 'per_document'
                                  | 'per_sheet'
                                  | 'per_order',
                              }
                            : item
                        ),
                      }))
                    }
                    className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="per_document">/ Dokumen</option>
                    <option value="per_sheet">/ Lembar</option>
                    <option value="per_order">/ Order</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={c.priceIdr}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        cuttingOptions: p.cuttingOptions.map((item, i) =>
                          i === idx ? { ...item, priceIdr: parseNum(e.target.value) } : item
                        ),
                      }))
                    }
                    className="h-8 w-24 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        cuttingOptions: p.cuttingOptions.filter((_, i) => i !== idx),
                      }))
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    aria-label="Hapus jasa potong"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* File Edit / Formatting Services */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Daftar Tarif Jasa Edit / Rapikan File
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Tarif merapikan margin, format skripsi, konversi, atau setting layout pelanggan.
                </p>
              </div>
              <button
                type="button"
                disabled={draft.editServiceOptions.length >= 20}
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    editServiceOptions: [
                      ...p.editServiceOptions,
                      {
                        id: `edit_${createId().slice(0, 6)}`,
                        name: 'Jasa Edit Baru',
                        unit: 'per_file',
                        priceIdr: 10000,
                      },
                    ],
                  }))
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </div>

            <div className="space-y-2">
              {draft.editServiceOptions.map((ed, idx) => (
                <div key={ed.id} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    type="text"
                    maxLength={80}
                    value={ed.name}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        editServiceOptions: p.editServiceOptions.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    className="h-8 min-w-[140px] flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <select
                    value={ed.unit}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        editServiceOptions: p.editServiceOptions.map((item, i) =>
                          i === idx
                            ? { ...item, unit: e.target.value as 'per_file' | 'per_order' }
                            : item
                        ),
                      }))
                    }
                    className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="per_file">/ File</option>
                    <option value="per_order">/ Order</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={ed.priceIdr}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        editServiceOptions: p.editServiceOptions.map((item, i) =>
                          i === idx ? { ...item, priceIdr: parseNum(e.target.value) } : item
                        ),
                      }))
                    }
                    className="h-8 w-24 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        editServiceOptions: p.editServiceOptions.filter((_, i) => i !== idx),
                      }))
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    aria-label="Hapus jasa edit"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: Color Calibration */}
      {section === 'color' && (
        <div className="max-w-2xl space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Kalibrasi Ambang Deteksi Cakupan Warna
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Atur bagaimana sistem mengelompokkan persentase area piksel berwarna di tiap halaman.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                updateDraft((p) => ({
                  ...p,
                  colorSettings: { ...DEFAULT_COLOR_SETTINGS },
                }))
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Standar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Batas Kategori Hitam Putih
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <Lock className="h-3 w-3" />
                  <span>Terkunci Permanen</span>
                </span>
              </div>
              <div className="flex h-9 w-full items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs font-semibold text-zinc-800 tabular-nums dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-200">
                <span>&lt; 1% warna</span>
                <span className="font-sans text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                  PDF, DOCX, PPTX &amp; Gambar
                </span>
              </div>
              <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                Setiap halaman PDF, DOCX, PPTX, maupun Gambar dengan cakupan warna kurang dari 1% otomatis masuk kategori 100% Hitam Putih.
              </span>
            </div>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Toleransi Selisih Kanal RGB (4–80)
              </span>
              <input
                type="number"
                min={4}
                max={80}
                step={1}
                value={draft.colorSettings.rgbTolerance}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    colorSettings: {
                      ...p.colorSettings,
                      rgbTolerance: Math.max(4, Math.min(80, Math.round(parseNum(e.target.value)))),
                    },
                  }))
                }
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
              />
              <span className="block text-[11px] text-zinc-500">
                Semakin kecil semakin peka terhadap warna tipis; standar 18 cocok untuk teks &amp; grafik.
              </span>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Batas Atas Kategori Warna Ringan (%)
              </span>
              <input
                type="number"
                min={5}
                max={80}
                step={1}
                value={draft.colorSettings.lowMaxPct}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    colorSettings: {
                      ...p.colorSettings,
                      lowMaxPct: Math.max(5, Math.min(80, parseNum(e.target.value))),
                    },
                  }))
                }
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
              />
              <span className="block text-[11px] text-zinc-500">Standar: 30% (≤30% Berwarna).</span>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Batas Atas Kategori Warna Sedang (%)
              </span>
              <input
                type="number"
                min={10}
                max={95}
                step={1}
                value={draft.colorSettings.midMaxPct}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    colorSettings: {
                      ...p.colorSettings,
                      midMaxPct: Math.max(10, Math.min(95, parseNum(e.target.value))),
                    },
                  }))
                }
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
              />
              <span className="block text-[11px] text-zinc-500">
                Standar: 60% (≤60% Berwarna; di atas ini masuk &gt;60%).
              </span>
            </label>
          </div>
        </div>
      )}

      {/* SECTION 7: Shop Branding (Logo, QRIS, Bank), Thermal Width, Express, PPN & Package Presets */}
      {section === 'branding_pos' && shopDraft && (
        <div className="space-y-5">
          {!entitlements.canUseShopBranding && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-5 py-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <p className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                    Branding Toko (Logo, QRIS, Rekening), Struk Thermal &amp; Preset Kustom Tersedia Mulai Paket Pro
                  </p>
                  <p className="mt-0.5 text-[11px] text-indigo-800/80 dark:text-indigo-300/80">
                    Pada paket Gratis, Nota A4 PDF &amp; WhatsApp tampil tanpa logo/QRIS dan menyertakan catatan kecil myCertiCraft. Aset branding lama yang pernah diunggah tetap tersimpan aman.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRequestUpgrade('shop_branding')}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <span>Upgrade ke Pro</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Pengaturan Toko Global (Sinkron ke Semua Profil Harga &amp; Perangkat)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Logo, QRIS, Rekening Transfer, ukuran Struk Thermal, tarif Express/PPN, dan Preset Paket 1-Klik.
              </p>
            </div>
            <button
              type="button"
              disabled={entitlements.canUseShopBranding && (savingShop || !shopDirty)}
              onClick={() => {
                if (!entitlements.canUseShopBranding) {
                  onRequestUpgrade('shop_branding');
                  return;
                }
                void handleSaveShop();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {!entitlements.canUseShopBranding ? (
                <Lock className="h-3.5 w-3.5" />
              ) : savingShop ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>
                {!entitlements.canUseShopBranding
                  ? 'Aktifkan di Paket Pro'
                  : shopDirty
                    ? 'Simpan Pengaturan Toko'
                    : 'Tersimpan di Cloud'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Logo & QRIS Upload */}
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Logo Toko &amp; Gambar QRIS Pembayaran
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Otomatis dikompresi ringan dan muncul di Nota A4 PDF serta Struk Thermal 58/80mm.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Logo */}
                <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    <span className="inline-flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                      Logo Toko
                    </span>
                    {shopDraft.shopLogoDataUrl && entitlements.canUseShopBranding && (
                      <button
                        type="button"
                        onClick={() =>
                          updateShopDraft((p) => ({ ...p, shopLogoDataUrl: '' }))
                        }
                        className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-950">
                    {shopDraft.shopLogoDataUrl ? (
                      <img
                        src={shopDraft.shopLogoDataUrl}
                        alt="Logo Toko"
                        className="max-h-20 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] text-zinc-400">Belum ada logo</span>
                    )}
                  </div>
                  {entitlements.canUseShopBranding ? (
                    <label className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800">
                      {uploadingAsset === 'logo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>Unggah Logo</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadBrandingImage('logo', e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRequestUpgrade('shop_branding')}
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs font-medium text-zinc-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Unggah Logo (Pro)</span>
                    </button>
                  )}
                </div>

                {/* QRIS */}
                <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    <span className="inline-flex items-center gap-1.5">
                      <QrCode className="h-3.5 w-3.5 text-indigo-500" />
                      Gambar QRIS
                    </span>
                    {shopDraft.shopQrisDataUrl && entitlements.canUseShopBranding && (
                      <button
                        type="button"
                        onClick={() =>
                          updateShopDraft((p) => ({ ...p, shopQrisDataUrl: '' }))
                        }
                        className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-950">
                    {shopDraft.shopQrisDataUrl ? (
                      <img
                        src={shopDraft.shopQrisDataUrl}
                        alt="QRIS Pembayaran"
                        className="max-h-20 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] text-zinc-400">Belum ada QRIS</span>
                    )}
                  </div>
                  {entitlements.canUseShopBranding ? (
                    <label className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800">
                      {uploadingAsset === 'qris' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>Unggah QRIS</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadBrandingImage('qris', e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRequestUpgrade('shop_branding')}
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs font-medium text-zinc-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>Unggah QRIS (Pro)</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Bank Transfer Info */}
              <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Rekening Transfer Bank (Tampil di Nota A4, Thermal &amp; WhatsApp)
                </h4>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-400">Nama Bank</span>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={!entitlements.canUseShopBranding}
                      value={shopDraft.shopBankName}
                      onChange={(e) =>
                        updateShopDraft((p) => ({ ...p, shopBankName: e.target.value }))
                      }
                      placeholder="BCA / BRI / Mandiri"
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-400">No. Rekening</span>
                    <input
                      type="text"
                      maxLength={60}
                      disabled={!entitlements.canUseShopBranding}
                      value={shopDraft.shopBankAccount}
                      onChange={(e) =>
                        updateShopDraft((p) => ({ ...p, shopBankAccount: e.target.value }))
                      }
                      placeholder="1234567890"
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-400">Atas Nama</span>
                    <input
                      type="text"
                      maxLength={120}
                      disabled={!entitlements.canUseShopBranding}
                      value={shopDraft.shopBankHolder}
                      onChange={(e) =>
                        updateShopDraft((p) => ({ ...p, shopBankHolder: e.target.value }))
                      }
                      placeholder="CV PrintKu Digital"
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Thermal, Express & PPN Defaults */}
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Printer Struk Thermal, Biaya Express &amp; PPN
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Menjadi nilai default saat kasir mengaktifkan Express, PPN, atau mencetak struk.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Lebar Kertas Thermal Default
                  </span>
                  <select
                    disabled={!entitlements.canUseThermalReceipt}
                    value={shopDraft.defaultThermalWidthMm}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        defaultThermalWidthMm: Number(e.target.value) === 80 ? 80 : (58 as ThermalWidthMm),
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value={58}>58mm (Struk Mini Standar)</option>
                    <option value={80}>80mm (Struk Kasir Lebar)</option>
                  </select>
                </label>

                <div className="space-y-1 text-xs">
                  <span className="block font-medium text-zinc-700 dark:text-zinc-300">
                    Tarif PPN Default (%)
                  </span>
                  {entitlements.canUsePpnTax ? (
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      value={shopDraft.ppnRatePct}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          ppnRatePct: Math.min(30, parseNum(e.target.value)),
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRequestUpgrade('ppn_tax')}
                      className="flex h-9 w-full items-center justify-between rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 text-xs text-zinc-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400"
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        <Lock className="h-3.5 w-3.5" />
                        <span>{shopDraft.ppnRatePct}% · Khusus Instansi</span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Tarif Default Layanan Express / Kilat
                </h4>
                <label className="block space-y-1 text-xs">
                  <span className="text-zinc-600 dark:text-zinc-400">Label Biaya Express</span>
                  <input
                    type="text"
                    maxLength={80}
                    disabled={!entitlements.canUseExpressFee}
                    value={shopDraft.expressLabel}
                    onChange={(e) =>
                      updateShopDraft((p) => ({ ...p, expressLabel: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-400">Tipe Tambahan</span>
                    <select
                      disabled={!entitlements.canUseExpressFee}
                      value={shopDraft.expressFeeType}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          expressFeeType: e.target.value === 'fixed' ? 'fixed' : 'percent',
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="percent">Persentase (%)</option>
                      <option value="fixed">Nominal Tetap (Rp)</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      {shopDraft.expressFeeType === 'percent' ? 'Nilai (%)' : 'Nominal (Rp)'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      disabled={!entitlements.canUseExpressFee}
                      step={shopDraft.expressFeeType === 'percent' ? 5 : 1000}
                      value={shopDraft.expressFeeValue}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          expressFeeValue: parseNum(e.target.value),
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums disabled:opacity-55 dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* 1-Click Package Presets Editor */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Preset Paket Cepat 1-Klik di Meja Kasir
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {entitlements.canCustomizePresets
                    ? 'Klik satu tombol di Meja Kasir untuk langsung menerapkan kertas, dupleks, N-up, kualitas, cover, dan jilid ke semua file.'
                    : 'Paket Gratis dapat memakai 4 preset bawaan di Meja Kasir. Ubah atau tambah preset kustom tersedia mulai paket Pro.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!entitlements.canCustomizePresets) {
                      onRequestUpgrade('custom_presets');
                      return;
                    }
                    updateShopDraft((p) => ({
                      ...p,
                      packagePresets: createDefaultPackagePresets(),
                    }));
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {entitlements.canCustomizePresets ? (
                    <RotateCcw className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>Reset Preset</span>
                </button>
                <button
                  type="button"
                  disabled={
                    entitlements.canCustomizePresets &&
                    shopDraft.packagePresets.length >= 12
                  }
                  onClick={() => {
                    if (!entitlements.canCustomizePresets) {
                      onRequestUpgrade('custom_presets');
                      return;
                    }
                    updateShopDraft((p) => ({
                      ...p,
                      packagePresets: [
                        ...p.packagePresets,
                        {
                          id: `preset_${createId().slice(0, 6)}`,
                          name: 'Paket Baru',
                          description: 'Atur kertas & jilid cepat',
                          paperKeyword: draft.paperTypes[0]?.name || 'HVS 70gsm',
                          sideMode: 'simplex',
                          printQualityId: 'standard',
                          nupLayoutId: '1up',
                          coverOptionId: draft.coverOptions[0]?.id || 'cover_none',
                          finishingIds: [],
                        },
                      ],
                    }));
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  {entitlements.canCustomizePresets ? (
                    <Plus className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {entitlements.canCustomizePresets
                      ? 'Tambah Preset'
                      : 'Kustomisasi (Pro)'}
                  </span>
                </button>
              </div>
            </div>

            <div
              className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${
                !entitlements.canCustomizePresets ? 'pointer-events-none opacity-65' : ''
              }`}
            >
              {shopDraft.packagePresets.map((preset, idx) => (
                <div
                  key={preset.id}
                  className="space-y-2.5 rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={60}
                      value={preset.name}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="Nama Preset"
                      className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.filter((_, i) => i !== idx),
                        }))
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      aria-label="Hapus preset"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    maxLength={160}
                    value={preset.description}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        packagePresets: p.packagePresets.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Keterangan singkat paket..."
                    className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <input
                      type="text"
                      value={preset.paperKeyword}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx ? { ...item, paperKeyword: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="Kata kunci kertas (mis. HVS 80gsm)"
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <select
                      value={preset.sideMode}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx
                              ? { ...item, sideMode: e.target.value as PrintSideMode }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="simplex">Satu Sisi</option>
                      <option value="duplex">Dupleks (2 Sisi)</option>
                    </select>
                    <select
                      value={preset.printQualityId}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx
                              ? { ...item, printQualityId: e.target.value as PrintQualityId }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      {draft.printQualityOptions.map((q) => (
                        <option key={q.id} value={q.id}>
                          Kualitas: {q.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={preset.nupLayoutId}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx
                              ? { ...item, nupLayoutId: e.target.value as NupLayoutId }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      {draft.nupOptions.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    <select
                      value={preset.coverOptionId}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx ? { ...item, coverOptionId: e.target.value } : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      {draft.coverOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          Cover: {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={preset.finishingIds[0] || ''}
                      onChange={(e) =>
                        updateShopDraft((p) => ({
                          ...p,
                          packagePresets: p.packagePresets.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  finishingIds: e.target.value ? [e.target.value] : [],
                                }
                              : item
                          ),
                        }))
                      }
                      className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="">Tanpa Finishing Otomatis</option>
                      {draft.finishingOptions.map((f) => (
                        <option key={f.id} value={f.id}>
                          Finishing: {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 8: Owner Mode PIN-Protected HPP / COGS Matrix */}
      {section === 'owner_hpp' && shopDraft && (
        <div className="max-w-3xl space-y-4">
          {!entitlements.canUseOwnerPinAndHpp ? (
            <div className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
                <Lock className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Mode Pemilik ber-PIN &amp; Matriks HPP (Khusus Paket Instansi)
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Atur harga modal kertas, tinta per kategori cakupan warna, dan rasio modal jasa, lalu lihat estimasi margin bersih langsung di Meja Kasir dengan perlindungan PIN rahasia pemilik.
              </p>
              <button
                type="button"
                onClick={() => onRequestUpgrade('owner_pin_hpp')}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <span>Lihat Manfaat Paket Instansi</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>
          ) : !ownerUnlocked ? (
            <div className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
                <Lock className="h-5 w-5" />
              </div>
              <h2 className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Matriks HPP (Modal Kertas &amp; Tinta) Dilindungi PIN Pemilik
              </h2>
              <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500 dark:text-zinc-400">
                Buka Mode Pemilik untuk mengatur harga modal kertas, tinta per kategori warna, rasio modal jasa, dan mengubah PIN rahasia.
              </p>
              <button
                type="button"
                onClick={onRequestUnlockOwner}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {shopDraft.ownerPinHash
                    ? 'Buka Mode Pemilik (PIN)'
                    : 'Buat PIN & Buka Mode Pemilik'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Matriks HPP (Harga Pokok Produksi) &amp; Keamanan PIN
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Digunakan untuk menghitung estimasi modal &amp; margin bersih secara otomatis pada setiap transaksi baru.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onRequestChangePin}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{shopDraft.ownerPinHash ? 'Ubah PIN Pemilik' : 'Atur PIN Pemilik'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: createDefaultCogsConfig(),
                      }))
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset HPP</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingShop || !shopDirty}
                    onClick={() => void handleSaveShop()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingShop ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>{shopDirty ? 'Simpan HPP' : 'Tersimpan'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Modal Kertas / Lembar (Rp)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={shopDraft.cogsConfig.paperCostPerSheetIdr}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          paperCostPerSheetIdr: parseNum(e.target.value),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Modal Tinta BW / Sisi (Rp)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={shopDraft.cogsConfig.inkCostBwIdr}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          inkCostBwIdr: parseNum(e.target.value),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Modal Tinta ≤30% / Sisi (Rp)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={shopDraft.cogsConfig.inkCostLowIdr}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          inkCostLowIdr: parseNum(e.target.value),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Modal Tinta ≤60% / Sisi (Rp)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={shopDraft.cogsConfig.inkCostMidIdr}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          inkCostMidIdr: parseNum(e.target.value),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Modal Tinta &gt;60% / Sisi (Rp)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={shopDraft.cogsConfig.inkCostHighIdr}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          inkCostHighIdr: parseNum(e.target.value),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    Rasio Modal Jasa Cover/Jilid (%)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={shopDraft.cogsConfig.serviceCostRatioPct}
                    onChange={(e) =>
                      updateShopDraft((p) => ({
                        ...p,
                        cogsConfig: {
                          ...p.cogsConfig,
                          serviceCostRatioPct: Math.min(100, parseNum(e.target.value)),
                        },
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
