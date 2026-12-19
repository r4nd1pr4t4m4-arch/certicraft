import React, { useEffect, useState } from 'react';
import { Crown, Globe, Lock, ShieldCheck, Loader2, Sparkles } from 'lucide-react';
import type { TemplateRecord } from '@/src/types/template';
import type { PublicTemplateCategory } from '@/src/types/cloud';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import {
  PUBLIC_TEMPLATE_CATEGORIES,
  submitPublicTemplate,
} from '@/src/lib/cloud/public-gallery-service';

interface PublishPublicTemplateModalProps {
  template: TemplateRecord | null;
  onClose: () => void;
  onNavigatePricing: () => void;
  onPublished?: () => void;
}

export function PublishPublicTemplateModal({
  template,
  onClose,
  onNavigatePricing,
  onPublished,
}: PublishPublicTemplateModalProps) {
  const { user, profile, subscription, pricing, signInWithGoogle, getEffectiveTier } =
    useAccountStore();
  const { toast } = useUiStore();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PublicTemplateCategory>('seminar');
  const [description, setDescription] = useState('');
  const [accessType, setAccessType] = useState<'free' | 'paid'>('free');
  const [priceIdr, setPriceIdr] = useState<number>(15000);
  const [submitting, setSubmitting] = useState(false);

  const minPrice = Math.max(1000, pricing.paidTemplateMinPriceIdr ?? 5000);
  const maxPrice = Math.max(minPrice, pricing.paidTemplateMaxPriceIdr ?? 100000);
  const sharePct = Math.max(10, Math.min(95, pricing.paidTemplateCreatorSharePct ?? 80));
  const freeComm = Math.max(0, pricing.freeTemplateCommissionIdr ?? 500);
  const freeCap = Math.max(0, pricing.freeTemplateMonthlyCapIdr ?? 100000);

  useEffect(() => {
    if (template) {
      setTitle(template.name || 'Template Sertifikat');
      setDescription('');
      setCategory('seminar');
      setAccessType('free');
      setPriceIdr(Math.min(maxPrice, Math.max(minPrice, 15000)));
    }
  }, [template, minPrice, maxPrice]);

  if (!template) return null;

  const tier = getEffectiveTier();
  const isRemixLocked = Boolean(template.isRemixLocked || template.sourcePublicTemplateId);
  const isEligibleCreator = Boolean(user && (tier === 'pro' || tier === 'institution'));
  const netCreatorEarning = Math.round((priceIdr * sharePct) / 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      try {
        await signInWithGoogle();
      } catch {
        toast('Silakan masuk dengan akun Google terlebih dahulu.', 'info');
      }
      return;
    }
    if (!isEligibleCreator) {
      onClose();
      onNavigatePricing();
      return;
    }

    setSubmitting(true);
    try {
      await submitPublicTemplate({
        uid: user.uid,
        creatorName: profile?.displayName || user.displayName || 'Kreator myCertiCraft',
        template,
        subscription,
        pricing,
        title,
        category,
        description,
        accessType,
        priceIdr: accessType === 'paid' ? priceIdr : 0,
      });
      toast(
        'Template berhasil dikirim ke antrean Kurasi Admin! Pantau statusnya di Saldo & Referral.',
        'success'
      );
      onPublished?.();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengirim template ke Galeri Publik.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(template)}
      onClose={onClose}
      title="Bagikan ke Galeri Template Publik"
      subtitle="Raih komisi otomatis ke Saldo Akun setiap kali karya desain Anda dipakai pengguna lain."
      maxWidthClass="max-w-lg"
    >
      {isRemixLocked ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <div className="font-semibold">Proteksi Remix / Anti-Reupload Aktif</div>
              <p className="leading-relaxed">
                Template ini adalah salinan dari Galeri Publik
                {template.sourcePublicTemplateTitle
                  ? ` ("${template.sourcePublicTemplateTitle}")`
                  : ''}
                . Anda bebas mengganti teks, logo, dan data peserta untuk mencetak sertifikat,
                namun tidak dapat mempublikasikannya ulang sebagai karya publik milik Anda.
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Mengerti
            </button>
          </div>
        </div>
      ) : !isEligibleCreator ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
            <Crown className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <div className="space-y-1.5">
              <div className="font-semibold">Khusus Kreator Pro &amp; Instansi / Percetakan</div>
              <p className="leading-relaxed">
                Publikasi template ke Galeri Publik serta perolehan komisi kreator ({sharePct}%
                untuk template berbayar &amp; insentif {formatIdr(freeComm)}/pemakai untuk template
                gratis) tersedia bagi pelanggan aktif paket Pro atau Instansi.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigatePricing();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Crown className="h-3.5 w-3.5" />
              <span>Lihat Paket Pro / Instansi</span>
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
              Judul Template Publik
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Piagam Penghargaan Seminar Nasional Emas"
              className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
                Kategori
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PublicTemplateCategory)}
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
              >
                {PUBLIC_TEMPLATE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
                Model Akses &amp; Komisi
              </label>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setAccessType('free')}
                  className={`h-9 rounded-lg border font-semibold transition-colors ${
                    accessType === 'free'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  Gratis
                </button>
                <button
                  type="button"
                  onClick={() => setAccessType('paid')}
                  className={`h-9 rounded-lg border font-semibold transition-colors ${
                    accessType === 'paid'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  Berbayar
                </button>
              </div>
            </div>
          </div>

          {accessType === 'free' ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Insentif Platform: {formatIdr(freeComm)} / pemakai unik</span>
              </div>
              <p className="mt-1">
                Semua akun login dapat memakai template ini gratis. Komisi cair ke Saldo Akun Anda
                setiap kali pelanggan <strong>Pro/Instansi aktif</strong> menyelesaikan ekspor
                pertama (dilindungi IP Lock permanen, plafon {formatIdr(freeCap)}/bulan per
                template).
              </p>
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-zinc-800 dark:text-zinc-200">
                  Harga Jual Template (Rp)
                </label>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                  {formatIdr(minPrice)} – {formatIdr(maxPrice)}
                </span>
              </div>
              <input
                type="number"
                min={minPrice}
                max={maxPrice}
                step={1000}
                value={priceIdr}
                onChange={(e) => setPriceIdr(Number(e.target.value) || minPrice)}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs font-semibold tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
              />
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Bagi hasil Anda ({sharePct}% masuk Saldo Akun):
                </span>
                <span className="font-mono font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                  +{formatIdr(netCreatorEarning)} / pembelian
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-200">
              Deskripsi Singkat (Opsional)
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan kecocokan acara, gaya desain, atau variabel yang sudah disiapkan..."
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>
              Template akan ditinjau oleh Admin sebelum tayang di Galeri Publik. Template yang telah
              disetujui tetap tayang &amp; menghasilkan komisi walau paket Anda sempat kedaluwarsa.
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              <span>{submitting ? 'Mengirim...' : 'Kirim untuk Kurasi Admin'}</span>
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
