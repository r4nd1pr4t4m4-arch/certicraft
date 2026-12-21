import React, { useEffect, useState } from 'react';
import {
  Search,
  ShieldCheck,
  ShieldAlert,
  ClockAlert,
  FileDown,
  Loader2,
  ExternalLink,
  Lock,
  KeyRound,
  Linkedin,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { useUiStore } from '@/src/store/useThemeStore';
import type { IssuedCertificateRecord, PublicPortalRecord } from '@/src/types/cloud';
import { fetchPublicPortal, searchPublicPortalByQuery } from '@/src/lib/cloud/cloud-service';
import { downloadPublishedCertificatePdf } from '@/src/lib/cloud/portal-pdf';
import { buildVerifyUrl } from '@/src/lib/cloud/crypto-hash';
import {
  buildLinkedInCertUrl,
  isCertificateExpired,
  recordCertificateDownload,
} from '@/src/lib/cloud/v3-service';

interface PublicPortalPageProps {
  slug: string;
  onNavigate: (path: string) => void;
}

export function PublicPortalPage({ slug, onNavigate }: PublicPortalPageProps) {
  const { toast } = useUiStore();
  const [loading, setLoading] = useState(true);
  const [portal, setPortal] = useState<PublicPortalRecord | null>(null);
  const [queryText, setQueryText] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [result, setResult] = useState<IssuedCertificateRecord | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicPortal(slug)
      .then((p) => {
        if (active) setPortal(p);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    if (portal?.requireAccessCode && !accessCode.trim()) {
      toast('Masukkan Kode Akses Acara terlebih dahulu.', 'error');
      return;
    }
    setSearching(true);
    setSearchedOnce(true);
    try {
      const found = await searchPublicPortalByQuery(
        slug,
        queryText,
        portal?.requireAccessCode ? accessCode : undefined
      );
      setResult(found);
    } catch {
      setResult(null);
      toast('Gagal mencari sertifikat. Coba lagi.', 'error');
    } finally {
      setSearching(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!result || !portal) return;
    setDownloading(true);
    try {
      await downloadPublishedCertificatePdf(result, portal);
      void recordCertificateDownload(result.code);
      toast('PDF sertifikat 300 DPI berhasil diunduh.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh PDF.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const resultExpired = result ? isCertificateExpired(result.validUntil) : false;
  const resultState: 'active' | 'expired' | 'revoked' = !result
    ? 'active'
    : result.status === 'revoked'
    ? 'revoked'
    : resultExpired
    ? 'expired'
    : 'active';

  const verifyUrl = result ? buildVerifyUrl(result.code, portal?.customDomain) : '';
  const linkedInUrl = result ? buildLinkedInCertUrl(result, verifyUrl) : '';

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <button type="button" onClick={() => onNavigate('/')}>
            <BrandLogo size="sm" />
          </button>
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Portal Klaim Sertifikat Mandiri
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white py-20 dark:border-zinc-800 dark:bg-zinc-900">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
            <p className="mt-3 text-xs text-zinc-500">Memuat portal acara...</p>
          </div>
        ) : !portal ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <h1 className="text-lg font-bold">Portal Tidak Ditemukan</h1>
            <p className="mt-2 text-xs text-zinc-500">
              Tautan portal <code className="font-mono">/klaim/{slug}</code> tidak ditemukan atau
              telah dinonaktifkan oleh penyelenggara.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rounded-xl border border-zinc-200 bg-white p-6 sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
              {/* Institutional Branding Header */}
              <div className="flex items-center gap-3.5">
                {portal.issuerLogoDataUrl && (
                  <img
                    src={portal.issuerLogoDataUrl}
                    alt={portal.issuerName}
                    className="h-14 w-14 rounded-xl border border-zinc-200 bg-white object-contain p-1.5 dark:border-zinc-800"
                  />
                )}
                <div>
                  <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    {portal.issuerName}
                  </div>
                  <h1 className="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">
                    {portal.eventTitle}
                  </h1>
                </div>
              </div>

              <form onSubmit={handleSearch} className="mt-6 space-y-3.5">
                {portal.requireAccessCode && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Kode Akses Acara (Wajib)
                    </label>
                    <div className="relative mt-1.5">
                      <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="text"
                        required
                        value={accessCode}
                        onChange={(e) => setAccessCode(e.target.value)}
                        placeholder="Masukkan kode akses dari panitia"
                        className="h-11 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-9 font-mono text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </div>
                    {portal.accessCodeHint && (
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Petunjuk panitia: {portal.accessCodeHint}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Masukkan Email, NIM/NIS, ID Sertifikat, atau Nama Lengkap Anda
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="search"
                        required
                        value={queryText}
                        onChange={(e) => setQueryText(e.target.value)}
                        placeholder="Contoh: budi@kampus.ac.id, 21040108, atau MCC-2026-..."
                        className="h-11 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searching}
                      className="inline-flex h-11 items-center justify-center rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cari'}
                    </button>
                  </div>
                </div>

                <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>
                    Pencarian terenkripsi SHA-256 — daftar seluruh peserta tidak pernah dipublikasikan.
                  </span>
                </p>
              </form>
            </div>

            {searchedOnce && !searching && !result && (
              <div className="rounded-xl border border-amber-200 bg-white p-5 text-xs text-zinc-700 dark:border-amber-900/50 dark:bg-zinc-900 dark:text-zinc-300">
                Data tidak ditemukan. Pastikan ejaan email, NIM/NIS, ID sertifikat
                {portal.requireAccessCode ? ', serta Kode Akses Acara ' : ' '}
                sama persis dengan data pendaftaran acara.
              </div>
            )}

            {result && (
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                <div
                  className={`flex items-center gap-2.5 px-5 py-3 text-xs font-semibold ${
                    resultState === 'active'
                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : resultState === 'expired'
                      ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200'
                  }`}
                >
                  {resultState === 'active' ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  ) : resultState === 'expired' ? (
                    <ClockAlert className="h-4 w-4 text-amber-600" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                  )}
                  <span>
                    {resultState === 'active'
                      ? 'Sertifikat Ditemukan & Aktif Terverifikasi'
                      : resultState === 'expired'
                      ? `Sertifikat Kedaluwarsa (Berlaku s/d ${result.validUntil})`
                      : 'Sertifikat Dicabut oleh Penerbit'}
                  </span>
                </div>

                <div className="p-6">
                  <div className="text-lg font-bold">{result.recipientName}</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-zinc-500">
                    <span>Kode: {result.code}</span>
                    {result.serialNumber && <span>No: {result.serialNumber}</span>}
                    <span>Terbit: {result.issueDate}</span>
                    {result.validUntil && <span>Berlaku s/d: {result.validUntil}</span>}
                  </div>
                  {resultState === 'revoked' && result.revokedReason && (
                    <p className="mt-3 rounded-lg bg-red-50/70 px-3 py-2 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200">
                      Alasan pencabutan: {result.revokedReason}
                    </p>
                  )}

                  <div className="mt-5 flex flex-wrap gap-2.5">
                    {result.status === 'active' &&
                      result.allowPdfDownload &&
                      portal.templateSnapshot && (
                        <button
                          type="button"
                          disabled={downloading}
                          onClick={handleDownloadPdf}
                          className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {downloading ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileDown className="h-4 w-4" />
                          )}
                          <span>
                            {downloading ? 'Merender 300 DPI...' : 'Unduh Sertifikat PDF (300 DPI)'}
                          </span>
                        </button>
                      )}

                    {result.status === 'active' && (
                      <a
                        href={linkedInUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0A66C2] px-4 text-xs font-semibold text-white hover:bg-[#004182]"
                      >
                        <Linkedin className="h-3.5 w-3.5" />
                        <span>Tambahkan ke Profil LinkedIn</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onNavigate(`/verify/${encodeURIComponent(result.code)}`)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-200 px-4 text-xs font-semibold hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Halaman Verifikasi</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
