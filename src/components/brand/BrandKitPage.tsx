import React, { useEffect, useState } from 'react';
import {
  Palette,
  Upload,
  Trash2,
  Save,
  Loader2,
  Crown,
  Sparkles,
  LogIn,
  Stamp,
  PenTool,
  Image as ImageIcon,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { fetchMyBrandKit, saveBrandKit } from '@/src/lib/cloud/v3-service';
import { cleanSignatureBackground } from '@/src/lib/canvas/signature-clean';
import type { BrandKitAsset, BrandKitAssetKind, BrandKitRecord } from '@/src/types/cloud';

interface BrandKitPageProps {
  onNavigate: (path: string) => void;
}

const FONT_OPTIONS = [
  'Plus Jakarta Sans',
  'Playfair Display',
  'Cinzel',
  'Merriweather',
  'Montserrat',
  'Lora',
  'Poppins',
  'Inter',
  'Cormorant Garamond',
];

const ASSET_KIND_META: Record<
  BrandKitAssetKind,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  logo: { label: 'Logo Resmi', icon: ImageIcon },
  stamp: { label: 'Stempel Instansi', icon: Stamp },
  signature: { label: 'Tanda Tangan', icon: PenTool },
};

export function BrandKitPage({ onNavigate }: BrandKitPageProps) {
  const { user, profile, signInWithGoogle, isPaidActive } = useAccountStore();
  const { toast } = useUiStore();

  const paidActive = isPaidActive();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1E3A8A');
  const [secondaryColor, setSecondaryColor] = useState('#0F172A');
  const [accentColor, setAccentColor] = useState('#D97706');
  const [headingFont, setHeadingFont] = useState('Playfair Display');
  const [bodyFont, setBodyFont] = useState('Plus Jakarta Sans');
  const [assets, setAssets] = useState<BrandKitAsset[]>([]);
  const [uploadKind, setUploadKind] = useState<BrandKitAssetKind>('logo');
  const [uploadLabel, setUploadLabel] = useState('');
  const [autoCleanWhite, setAutoCleanWhite] = useState(true);
  const [processingUpload, setProcessingUpload] = useState(false);

  useEffect(() => {
    if (!user || !paidActive) return;
    let active = true;
    setLoading(true);
    void fetchMyBrandKit(user.uid)
      .then((kit) => {
        if (!active) return;
        if (kit) {
          setOrgName(kit.orgName);
          setPrimaryColor(kit.primaryColor);
          setSecondaryColor(kit.secondaryColor);
          setAccentColor(kit.accentColor);
          setHeadingFont(kit.headingFont);
          setBodyFont(kit.bodyFont);
          setAssets(kit.assets || []);
        } else {
          setOrgName(profile?.displayName || user.displayName || 'Instansi Saya');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, paidActive, profile?.displayName]);

  const handleSave = async () => {
    if (!user || !paidActive) return;
    setSaving(true);
    try {
      const payload: BrandKitRecord = {
        id: `kit_${user.uid}`,
        ownerUid: user.uid,
        orgName: orgName.trim() || 'Instansi Saya',
        primaryColor,
        secondaryColor,
        accentColor,
        headingFont,
        bodyFont,
        assets,
        updatedAt: new Date().toISOString(),
      };
      await saveBrandKit(payload);
      toast('Brand Kit tersimpan dan langsung siap dipakai di Editor!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan Brand Kit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (assets.length >= 24) {
      toast('Maksimal 24 aset per Brand Kit.', 'error');
      return;
    }

    setProcessingUpload(true);
    try {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });

      let finalDataUrl = rawDataUrl;
      if (autoCleanWhite && (uploadKind === 'signature' || uploadKind === 'stamp')) {
        const cleaned = await cleanSignatureBackground(rawDataUrl, 34, 480);
        finalDataUrl = cleaned.dataUrl;
      } else {
        // Resize cleanly so Firestore Brand Kit stays lightweight (< 80KB per asset)
        finalDataUrl = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.min(1, 420 / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(rawDataUrl);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png'));
          };
          img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
          img.src = rawDataUrl;
        });
      }

      const newAsset: BrandKitAsset = {
        id: `ast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        kind: uploadKind,
        label:
          uploadLabel.trim().slice(0, 60) ||
          file.name.replace(/\.[^.]+$/, '').slice(0, 60) ||
          ASSET_KIND_META[uploadKind].label,
        dataUrl: finalDataUrl,
        createdAt: new Date().toISOString(),
      };

      setAssets((prev) => [newAsset, ...prev]);
      setUploadLabel('');
      toast('Aset ditambahkan ke daftar. Klik "Simpan Brand Kit" untuk menyinkronkan ke Cloud.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses aset gambar.', 'error');
    } finally {
      setProcessingUpload(false);
    }
  };

  return (
    <div className="studio-page flex min-h-screen flex-col">
      <AppHeader currentPath="/brand-kit" onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="flex flex-col gap-5 border-b border-zinc-200/85 pb-8 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Brand Kit Instansi &amp; Organisasi
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Simpan logo resmi, stempel, tanda tangan transparan, palet warna, dan pasangan font
              agar dapat disisipkan dalam 1 klik saat mendesain sertifikat.
            </p>
          </div>
          {user && paidActive && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{saving ? 'Menyimpan...' : 'Simpan Brand Kit'}</span>
            </button>
          )}
        </div>

        {!user ? (
          <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-20 text-center dark:border-zinc-800 dark:bg-[#131720]/60">
            <Palette className="h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Masuk untuk Mengelola Brand Kit
            </h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
              Brand Kit tersedia untuk akun paket Pro &amp; Instansi agar seluruh aset identitas
              organisasi Anda selalu konsisten di setiap sertifikat.
            </p>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk dengan Google</span>
            </button>
          </div>
        ) : !paidActive ? (
          <div className="studio-surface mt-10 flex flex-col items-center justify-center rounded-2xl border-indigo-200/80 px-6 py-16 text-center dark:border-indigo-900/60">
            <Crown className="h-10 w-10 text-indigo-600 dark:text-indigo-400" />
            <h2 className="mt-4 text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Brand Kit Tersedia di Paket Pro &amp; Instansi
            </h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Simpan logo, stempel, tanda tangan transparan otomatis, warna resmi, dan font pilihan
              agar tidak perlu mengunggah ulang di setiap acara.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/paket')}
              className="mt-6 h-10 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              Lihat Paket Pro &amp; Instansi
            </button>
          </div>
        ) : loading ? (
          <div className="mt-12 flex justify-center py-12">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Colors & Typography */}
            <section className="space-y-6 lg:col-span-5">
              <div className="studio-surface rounded-2xl p-6">
                <h2 className="text-[15px] font-bold tracking-[-0.01em] text-zinc-900 dark:text-zinc-50">
                  Identitas &amp; Palet Warna Resmi
                </h2>
                <div className="mt-5 space-y-4 text-[13px]">
                  <label className="block space-y-1.5">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      Nama Instansi / Organisasi
                    </span>
                    <input
                      type="text"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="Contoh: Universitas Nusantara / PT Kreasi Digital"
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </label>

                  <div className="grid grid-cols-3 gap-3">
                    {(
                      [
                        ['Warna Utama', primaryColor, setPrimaryColor],
                        ['Warna Sekunder', secondaryColor, setSecondaryColor],
                        ['Warna Aksen', accentColor, setAccentColor],
                      ] as const
                    ).map(([label, val, setter]) => (
                      <label key={label} className="block space-y-1.5">
                        <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                          {label}
                        </span>
                        <div className="flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 px-2 dark:border-zinc-700">
                          <input
                            type="color"
                            value={val}
                            onChange={(e) => setter(e.target.value)}
                            className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                          />
                          <span className="font-mono text-xs uppercase">{val}</span>
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <label className="block space-y-1.5">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Font Judul (Heading)
                      </span>
                      <select
                        value={headingFont}
                        onChange={(e) => setHeadingFont(e.target.value)}
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Font Isi (Body)
                      </span>
                      <select
                        value={bodyFont}
                        onChange={(e) => setBodyFont(e.target.value)}
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              </div>

              {/* Upload Asset Box */}
              <div className="studio-surface rounded-2xl p-6">
                <h2 className="text-[15px] font-bold tracking-[-0.01em] text-zinc-900 dark:text-zinc-50">
                  Unggah Aset Visual
                </h2>
                <p className="mt-1 text-[13px] text-zinc-500">
                  Logo, stempel, atau foto tanda tangan (bisa otomatis hapus latar putih).
                </p>

                <div className="mt-4 space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['logo', 'stamp', 'signature'] as const).map((k) => {
                      const Meta = ASSET_KIND_META[k];
                      const Icon = Meta.icon;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setUploadKind(k)}
                          className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                            uploadKind === k
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                              : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{k === 'logo' ? 'Logo' : k === 'stamp' ? 'Stempel' : 'TTD'}</span>
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={uploadLabel}
                    onChange={(e) => setUploadLabel(e.target.value)}
                    placeholder="Label aset (mis. TTD Ketua Panitia / Stempel Resmi)"
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
                  />

                  {(uploadKind === 'signature' || uploadKind === 'stamp') && (
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                      <input
                        type="checkbox"
                        checked={autoCleanWhite}
                        onChange={(e) => setAutoCleanWhite(e.target.checked)}
                        className="h-3.5 w-3.5 accent-indigo-600"
                      />
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Hapus latar putih kertas otomatis (PNG transparan)</span>
                    </label>
                  )}

                  <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-indigo-400 bg-indigo-50/50 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/20 dark:text-indigo-300">
                    {processingUpload ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    <span>
                      {processingUpload
                        ? 'Memproses gambar...'
                        : `Pilih Gambar ${ASSET_KIND_META[uploadKind].label}`}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadAsset(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </section>

            {/* Right: Asset Library Grid */}
            <section className="lg:col-span-7">
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold">
                      Pustaka Aset Tersimpan ({assets.length}/24)
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Semua aset di sini dapat langsung dimasukkan ke kanvas melalui Tab Brand Kit
                      di Editor.
                    </p>
                  </div>
                </div>

                {assets.length === 0 ? (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Belum ada logo, stempel, atau tanda tangan. Unggah aset pertama Anda di panel
                    kiri.
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="group overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-950"
                      >
                        <div
                          className="flex h-28 items-center justify-center p-3"
                          style={{
                            backgroundImage:
                              'linear-gradient(45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.08) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.08) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.08) 75%)',
                            backgroundSize: '14px 14px',
                            backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                          }}
                        >
                          <img
                            src={asset.dataUrl}
                            alt={asset.label}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-zinc-200 bg-white px-2.5 py-2 dark:border-zinc-800 dark:bg-zinc-900">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">{asset.label}</div>
                            <div className="text-[10px] text-zinc-500">
                              {ASSET_KIND_META[asset.kind].label}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setAssets((prev) => prev.filter((item) => item.id !== asset.id))
                            }
                            aria-label={`Hapus ${asset.label}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
