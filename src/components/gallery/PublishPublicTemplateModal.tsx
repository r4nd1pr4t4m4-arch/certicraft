import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Crown,
  Globe,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import { getTemplateKind, type TemplateRecord } from '@/src/types/template';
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

const FORM_ID = 'publish-public-template-form';

export function PublishPublicTemplateModal({
  template,
  onClose,
  onNavigatePricing,
  onPublished,
}: PublishPublicTemplateModalProps) {
  const user = useAccountStore((s) => s.user);
  const profile = useAccountStore((s) => s.profile);
  const subscription = useAccountStore((s) => s.subscription);
  const pricing = useAccountStore((s) => s.pricing);
  const storeSigningIn = useAccountStore((s) => s.signingIn);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const toast = useUiStore((s) => s.toast);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PublicTemplateCategory>('seminar');
  const [description, setDescription] = useState('');
  const [accessType, setAccessType] = useState<'free' | 'paid'>('free');
  const [priceInput, setPriceInput] = useState('15000');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [localSigningIn, setLocalSigningIn] = useState(false);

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
      setPriceInput(String(Math.min(maxPrice, Math.max(minPrice, 15000))));
      setFormError(null);
      setSubmitting(false);
      setLocalSigningIn(false);
    }
  }, [template, minPrice, maxPrice]);

  if (!template) return null;

  const isBusy = submitting || localSigningIn || storeSigningIn;
  const isCertificate = getTemplateKind(template) === 'certificate';
  const tier = getEffectiveTier();
  const isRemixLocked = Boolean(template.isRemixLocked || template.sourcePublicTemplateId);
  const isEmailVerified = Boolean(user?.emailVerified);
  const isEligibleCreator = Boolean(
    user && isEmailVerified && (tier === 'pro' || tier === 'institution')
  );

  const parsedPrice = Math.round(Number(priceInput));
  const isPriceValid =
    Number.isFinite(parsedPrice) && parsedPrice >= minPrice && parsedPrice <= maxPrice;
  const netCreatorEarning = isPriceValid ? Math.round((parsedPrice * sharePct) / 100) : 0;

  const handleGuestSignIn = async () => {
    if (isBusy) return;
    setLocalSigningIn(true);
    setFormError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setFormError(
        err instanceof Error && err.message
          ? err.message
          : 'Login Google dibatalkan atau gagal.'
      );
    } finally {
      setLocalSigningIn(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    // Defense-in-depth RBAC & payload re-validation before calling Firestore
    if (!user || !isEmailVerified || !isEligibleCreator || !isCertificate || isRemixLocked) {
      setFormError('Anda tidak memenuhi syarat untuk mengajukan template ini ke Galeri Publik.');
      return;
    }

    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setFormError('Judul template publik minimal 2 karakter.');
      return;
    }

    if (accessType === 'paid' && !isPriceValid) {
      setFormError(
        `Harga template berbayar harus antara ${formatIdr(minPrice)} hingga ${formatIdr(maxPrice)}.`
      );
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
        title: cleanTitle,
        category,
        description: description.trim(),
        accessType,
        priceIdr: accessType === 'paid' ? parsedPrice : 0,
      });
      toast(
        'Template berhasil dikirim ke antrean Kurasi Admin! Pantau statusnya di Studio Kreator.',
        'success'
      );
      onPublished?.();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Gagal mengirim template ke Galeri Publik.';
      setFormError(msg);
      toast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const renderFooter = () => {
    if (!isCertificate || isRemixLocked) {
      return (
        <button
          type="button"
          onClick={onClose}
          className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 sm:h-9 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          Mengerti
        </button>
      );
    }

    if (!user) {
      return (
        <>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-10 rounded-xl border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleGuestSignIn()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 sm:h-9"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogIn className="h-3.5 w-3.5" />
            )}
            <span>{isBusy ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
          </button>
        </>
      );
    }

    if (!isEmailVerified) {
      return (
        <button
          type="button"
          onClick={onClose}
          className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 sm:h-9 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          Tutup
        </button>
      );
    }

    if (!isEligibleCreator) {
      return (
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-xl border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigatePricing();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 sm:h-9"
          >
            <Crown className="h-3.5 w-3.5" />
            <span>Lihat Paket Pro / Instansi</span>
          </button>
        </>
      );
    }

    return (
      <>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="h-10 rounded-xl border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Batal
        </button>
        <button
          type="submit"
          form={FORM_ID}
          disabled={submitting}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:h-9"
        >
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Globe className="h-3.5 w-3.5" />
          )}
          <span>{submitting ? 'Mengirim...' : 'Kirim untuk Kurasi Admin'}</span>
        </button>
      </>
    );
  };

  return (
    <Modal
      open={Boolean(template)}
      onClose={onClose}
      disableClose={isBusy}
      title="Bagikan ke Galeri Template Publik"
      subtitle="Raih komisi otomatis ke Saldo Akun setiap kali karya desain Anda dipakai pengguna lain."
      maxWidthClass="max-w-lg"
      footer={renderFooter()}
    >
      {!isCertificate ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="leading-relaxed">
            Saat ini hanya template jenis Sertifikat/Piagam yang dapat diajukan ke Galeri Template
            Publik.
          </p>
        </div>
      ) : isRemixLocked ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <div className="font-semibold">Proteksi Remix / Anti-Reupload Aktif</div>
            <p className="leading-relaxed">
              Template ini adalah salinan dari Galeri Publik
              {template.sourcePublicTemplateTitle
                ? ` ("${template.sourcePublicTemplateTitle}")`
                : ''}
              . Anda bebas mengganti teks, logo, dan data peserta untuk mencetak sertifikat, namun
              tidak dapat mempublikasikannya ulang sebagai karya publik milik Anda.
            </p>
          </div>
        </div>
      ) : !user ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
            <LogIn className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <div className="space-y-1.5">
              <div className="font-semibold">Masuk untuk Membagikan Karya ke Galeri Publik</div>
              <p className="leading-relaxed">
                Masuk dengan akun Google terlebih dahulu untuk memverifikasi status paket Pro atau
                Instansi Anda dan menghubungkan komisi kreator ke Saldo Akun.
              </p>
            </div>
          </div>
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
        </div>
      ) : !isEmailVerified ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <div className="font-semibold">Verifikasi Email Diperlukan</div>
            <p className="leading-relaxed">
              Email akun Google Anda belum terverifikasi. Gunakan akun dengan email terverifikasi
              untuk mengajukan template ke Galeri Publik.
            </p>
          </div>
        </div>
      ) : !isEligibleCreator ? (
        <div className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200">
          <Crown className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div className="space-y-1.5">
            <div className="font-semibold">Khusus Kreator Pro &amp; Instansi / Percetakan</div>
            <p className="leading-relaxed">
              Publikasi template ke Galeri Publik serta perolehan komisi kreator ({sharePct}% untuk
              template berbayar &amp; insentif {formatIdr(freeComm)}/pemakai untuk template gratis)
              tersedia bagi pelanggan aktif paket Pro atau Instansi.
            </p>
          </div>
        </div>
      ) : (
        <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4 text-xs">
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="publish-tpl-title"
              className="block font-semibold text-zinc-700 dark:text-zinc-200"
            >
              Judul Template Publik
            </label>
            <input
              id="publish-tpl-title"
              type="text"
              required
              minLength={2}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Piagam Penghargaan Seminar Nasional Emas"
              className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="publish-tpl-category"
                className="block font-semibold text-zinc-700 dark:text-zinc-200"
              >
                Kategori
              </label>
              <select
                id="publish-tpl-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as PublicTemplateCategory)}
                className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-2.5 text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950"
              >
                {PUBLIC_TEMPLATE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="block font-semibold text-zinc-700 dark:text-zinc-200">
                Model Akses &amp; Komisi
              </span>
              <div
                role="group"
                aria-label="Pilih model akses template"
                className="mt-1.5 grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={accessType === 'free'}
                  onClick={() => {
                    setAccessType('free');
                    setFormError(null);
                  }}
                  className={`h-10 rounded-xl border font-semibold transition-colors sm:h-9 ${
                    accessType === 'free'
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  Gratis
                </button>
                <button
                  type="button"
                  aria-pressed={accessType === 'paid'}
                  onClick={() => {
                    setAccessType('paid');
                    setFormError(null);
                  }}
                  className={`h-10 rounded-xl border font-semibold transition-colors sm:h-9 ${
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
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-[11.5px] leading-relaxed text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="font-semibold">
                Insentif Platform: {formatIdr(freeComm)} / pemakai unik
              </div>
              <p className="mt-1">
                Semua akun login dapat memakai template ini gratis. Komisi cair ke Saldo Akun Anda
                setiap kali pelanggan <strong>Pro/Instansi aktif</strong> menyelesaikan ekspor
                pertama (dilindungi IP Lock permanen, plafon {formatIdr(freeCap)}/bulan per
                template).
              </p>
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="publish-tpl-price"
                  className="font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Harga Jual Template (Rp)
                </label>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                  {formatIdr(minPrice)} – {formatIdr(maxPrice)}
                </span>
              </div>
              <input
                id="publish-tpl-price"
                type="number"
                inputMode="numeric"
                min={minPrice}
                max={maxPrice}
                step={1000}
                value={priceInput}
                onChange={(e) => {
                  setPriceInput(e.target.value);
                  if (formError) setFormError(null);
                }}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-xs font-semibold tabular-nums focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Bagi hasil Anda ({sharePct}% masuk Saldo Akun):
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    isPriceValid
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isPriceValid
                    ? `+${formatIdr(netCreatorEarning)} / pembelian`
                    : 'Di luar rentang harga'}
                </span>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="publish-tpl-desc"
              className="block font-semibold text-zinc-700 dark:text-zinc-200"
            >
              Deskripsi Singkat (Opsional)
            </label>
            <textarea
              id="publish-tpl-desc"
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan kecocokan acara, gaya desain, atau variabel yang sudah disiapkan..."
              className="mt-1.5 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>
              Template akan ditinjau oleh Admin sebelum tayang di Galeri Publik. Template yang telah
              disetujui tetap tayang &amp; menghasilkan komisi walau paket Anda sempat kedaluwarsa.
            </span>
          </div>
        </form>
      )}
    </Modal>
  );
}
