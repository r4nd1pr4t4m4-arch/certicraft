import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  ClockAlert,
  FileDown,
  Loader2,
  ExternalLink,
  SearchX,
  ArrowLeft,
  Linkedin,
  History,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { useUiStore } from '@/src/store/useThemeStore';
import type { IssuedCertificateRecord, PublicPortalRecord } from '@/src/types/cloud';
import { fetchPublicCertificate, fetchPublicPortal } from '@/src/lib/cloud/cloud-service';
import { downloadPublishedCertificatePdf } from '@/src/lib/cloud/portal-pdf';
import { buildVerifyUrl } from '@/src/lib/cloud/crypto-hash';
import {
  buildLinkedInCertUrl,
  isCertificateExpired,
  recordCertificateDownload,
  recordCertificateScan,
} from '@/src/lib/cloud/v3-service';

interface VerifyCertificatePageProps {
  code: string;
  onNavigate: (path: string) => void;
}

export function VerifyCertificatePage({ code, onNavigate }: VerifyCertificatePageProps) {
  const { toast } = useUiStore();
  const [loading, setLoading] = useState(true);
  const [cert, setCert] = useState<IssuedCertificateRecord | null>(null);
  const [portal, setPortal] = useState<PublicPortalRecord | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [showRevisionLog, setShowRevisionLog] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicCertificate(code)
      .then(async (found) => {
        if (!active) return;
        setCert(found);
        if (found) {
          void recordCertificateScan(found.code);
          const p = await fetchPublicPortal(found.portalSlug);
          if (active) setPortal(p);
        }
      })
      .catch(() => {
        if (active) setCert(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  useEffect(() => {
    if (!cert) return;
    const prevTitle = document.title;
    const title =
      cert.status === 'revoked'
        ? `Sertifikat Dicabut: ${cert.recipientName} — ${cert.issuerName}`
        : `Sertifikat Terverifikasi: ${cert.recipientName} — ${cert.eventTitle}`;
    const desc =
      cert.status === 'revoked'
        ? `Sertifikat atas nama ${cert.recipientName} (${cert.code}) berstatus dicabut oleh ${cert.issuerName}.`
        : `Sertifikat resmi atas nama ${cert.recipientName} untuk ${cert.eventTitle} oleh ${cert.issuerName} (Kode: ${cert.code}).`;
    document.title = title;

    const setMeta = (attr: 'property' | 'name', key: string, value: string) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };
    setMeta('name', 'description', desc);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', desc);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', desc);
    return () => {
      document.title = prevTitle;
    };
  }, [cert]);

  const handleDownloadPdf = async () => {
    if (!cert || !portal) return;
    setDownloading(true);
    try {
      await downloadPublishedCertificatePdf(cert, portal);
      void recordCertificateDownload(cert.code);
      toast('PDF sertifikat 300 DPI berhasil diunduh.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh PDF sertifikat.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const expired = cert ? isCertificateExpired(cert.validUntil) : false;
  const certState: 'active' | 'expired' | 'revoked' = !cert
    ? 'active'
    : cert.status === 'revoked'
    ? 'revoked'
    : expired
    ? 'expired'
    : 'active';

  const verifyUrl = cert ? buildVerifyUrl(cert.code, portal?.customDomain) : '';
  const linkedInUrl = cert ? buildLinkedInCertUrl(cert, verifyUrl) : '';

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <button type="button" onClick={() => onNavigate('/')}>
            <BrandLogo size="sm" />
          </button>
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Verifikasi Keaslian Sertifikat Digital
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white py-20 dark:border-zinc-800 dark:bg-zinc-900">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
            <p className="mt-3 text-xs text-zinc-500">Memeriksa keaslian kode verifikasi...</p>
          </div>
        ) : !cert ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <SearchX className="mx-auto h-10 w-10 text-zinc-400" />
            <h1 className="mt-4 text-lg font-bold">Sertifikat Tidak Ditemukan</h1>
            <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Kode verifikasi <span className="font-mono font-semibold">{code}</span> tidak tercatat
              pada basis data myCertiCraft atau telah dihapus oleh penyelenggara.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-4 text-xs font-semibold hover:bg-zinc-50 dark:border-zinc-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Buka myCertiCraft</span>
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {/* 3-State Lifecycle Banner: Aktif / Kedaluwarsa / Dicabut */}
            <div
              className={`flex items-center gap-3 px-6 py-4 ${
                certState === 'active'
                  ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : certState === 'expired'
                  ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200'
              }`}
            >
              {certState === 'active' ? (
                <ShieldCheck className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : certState === 'expired' ? (
                <ClockAlert className="h-6 w-6 shrink-0 text-amber-600 dark:text-amber-400" />
              ) : (
                <ShieldAlert className="h-6 w-6 shrink-0 text-red-600 dark:text-red-400" />
              )}
              <div>
                <div className="text-sm font-bold">
                  {certState === 'active'
                    ? 'Sertifikat Asli & Aktif Terverifikasi'
                    : certState === 'expired'
                    ? 'Sertifikat Asli — Masa Berlaku Kedaluwarsa'
                    : 'Sertifikat Telah Dicabut (Revoked)'}
                </div>
                <div className="text-xs opacity-85">
                  {certState === 'active'
                    ? 'Dokumen ini diterbitkan secara resmi dan masih berlaku melalui sistem verifikasi myCertiCraft.'
                    : certState === 'expired'
                    ? `Dokumen ini asli namun masa berlakunya berakhir pada ${cert.validUntil}.`
                    : cert.revokedReason ||
                      'Sertifikat ini dinyatakan tidak lagi berlaku oleh penerbit.'}
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8">
              {/* Institutional Branding */}
              {cert.issuerLogoDataUrl && (
                <div className="mb-5 flex items-center gap-3 border-b border-zinc-200 pb-5 dark:border-zinc-800">
                  <img
                    src={cert.issuerLogoDataUrl}
                    alt={cert.issuerName}
                    className="h-12 w-12 rounded-lg border border-zinc-200 bg-white object-contain p-1 dark:border-zinc-800"
                  />
                  <div>
                    <div className="text-[11px] font-medium text-zinc-500">Penerbit Resmi</div>
                    <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {cert.issuerName}
                    </div>
                  </div>
                </div>
              )}

              <div className="text-xs font-medium text-zinc-500">Diberikan Kepada</div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                {cert.recipientName}
              </h1>

              <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-zinc-200 pt-5 text-xs sm:grid-cols-2 dark:border-zinc-800">
                <div>
                  <dt className="text-zinc-500">Nama Kegiatan / Penghargaan</dt>
                  <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                    {cert.eventTitle}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Instansi Penerbit</dt>
                  <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                    {cert.issuerName}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Kode Verifikasi</dt>
                  <dd className="mt-0.5 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {cert.code}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Tanggal Terbit</dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                    {cert.issueDate}
                  </dd>
                </div>
                {cert.validUntil && (
                  <div>
                    <dt className="text-zinc-500">Masa Berlaku Hingga</dt>
                    <dd
                      className={`mt-0.5 font-mono font-semibold tabular-nums ${
                        expired ? 'text-amber-600 dark:text-amber-400' : ''
                      }`}
                    >
                      {cert.validUntil} {expired ? '(Kedaluwarsa)' : ''}
                    </dd>
                  </div>
                )}
                {cert.serialNumber && (
                  <div>
                    <dt className="text-zinc-500">Nomor Sertifikat</dt>
                    <dd className="mt-0.5 font-mono font-semibold">{cert.serialNumber}</dd>
                  </div>
                )}
                {certState === 'revoked' && cert.revokedAt && (
                  <div className="sm:col-span-2">
                    <dt className="text-zinc-500">Waktu Pencabutan</dt>
                    <dd className="mt-0.5 font-mono text-red-600 tabular-nums dark:text-red-400">
                      {cert.revokedAt.slice(0, 10)}
                    </dd>
                  </div>
                )}
                {(cert.revisionCount || 0) > 0 && (
                  <div className="sm:col-span-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setShowRevisionLog((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs text-zinc-600 hover:text-indigo-600 dark:text-zinc-400 dark:hover:text-indigo-400"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span className="tabular-nums">
                        Diperbarui {cert.lastRevisedAt ? cert.lastRevisedAt.slice(0, 10) : '-'} ·
                        Revisi ke-{cert.revisionCount}
                      </span>
                      {showRevisionLog ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {showRevisionLog && cert.revisionHistory && cert.revisionHistory.length > 0 && (
                      <div className="mt-2 divide-y divide-zinc-200 rounded-lg bg-zinc-50 px-3 py-1 text-[11px] dark:divide-zinc-800 dark:bg-zinc-950">
                        {cert.revisionHistory.map((h, i) => (
                          <div key={i} className="py-2">
                            <div className="font-mono text-[10px] text-zinc-500 tabular-nums">
                              {h.at.slice(0, 10)} · {h.byName}
                            </div>
                            <div className="mt-0.5 text-zinc-700 dark:text-zinc-300">{h.note}</div>
                            {h.changes.length > 0 && (
                              <div className="mt-0.5 text-[10px] text-zinc-500">
                                Perubahan: {h.changes.join(', ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </dl>

              <div className="mt-7 flex flex-wrap items-center gap-2.5 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                {cert.status === 'active' && cert.allowPdfDownload && portal?.templateSnapshot && (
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
                      {downloading ? 'Merender PDF 300 DPI...' : 'Unduh Sertifikat PDF (300 DPI)'}
                    </span>
                  </button>
                )}

                {cert.status === 'active' && (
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
                  onClick={() => onNavigate(`/klaim/${encodeURIComponent(cert.portalSlug)}`)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Buka Portal Acara</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
