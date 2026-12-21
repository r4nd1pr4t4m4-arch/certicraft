import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  RotateCcw,
  Send,
  Settings,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { buildClaimUrl, buildVerifyUrl } from '@/src/lib/cloud/crypto-hash';
import { fetchMyBrandKit, listMyWorkspaces, markCertificateDelivered } from '@/src/lib/cloud/v3-service';
import {
  fetchEmailGatewayStatus,
  fetchEmailIntegration,
  getConfiguredEmailProviders,
  isValidEmailFormat,
  listAccessibleWorkspaceEmailIntegrations,
  logWorkspaceAuditEvent,
  sendEmailViaServer,
  type EmailGatewayStatus,
  type WorkspaceEmailIntegrationOption,
} from '@/src/lib/cloud/v4-service';
import type {
  BrandKitRecord,
  EmailGatewayProvider,
  EmailIntegrationRecord,
  IssuanceBatchRecord,
  IssuedCertificateRecord,
} from '@/src/types/cloud';

interface EmailDeliveryModalProps {
  open: boolean;
  onClose: () => void;
  batch: IssuanceBatchRecord;
  certificates: IssuedCertificateRecord[];
  onCertificateUpdated: (certCode: string) => void;
}

const DEFAULT_SUBJECT = 'Sertifikat Resmi: {{acara}} — {{nama}}';
const DEFAULT_MESSAGE =
  'Terima kasih atas partisipasi Anda dalam {{acara}}. Sertifikat digital resmi atas nama {{nama}} telah diterbitkan dan dapat diverifikasi maupun diunduh dalam format PDF melalui tautan di bawah ini.\n\nSimpan email ini sebagai arsip resmi Anda.';

const TEMPLATE_VARS = [
  '{{nama}}',
  '{{acara}}',
  '{{link_verifikasi}}',
  '{{link_portal}}',
  '{{kode_akses}}',
] as const;

const PROVIDER_LABELS: Record<EmailGatewayProvider, string> = {
  smtp: 'SMTP Kustom',
  resend: 'Resend API',
  brevo: 'Brevo API',
};

interface ResolvedEmailSource {
  key: string; // 'user' | `ws:${wsId}`
  label: string;
  subtitle: string;
  integration: EmailIntegrationRecord;
  workspaceId?: string;
}

export function EmailDeliveryModal({
  open,
  onClose,
  batch,
  certificates,
  onCertificateUpdated,
}: EmailDeliveryModalProps) {
  const { toast } = useUiStore();
  const { user, profile, getEffectiveTier } = useAccountStore();

  const [loadingSources, setLoadingSources] = useState(false);
  const [gwStatus, setGwStatus] = useState<EmailGatewayStatus>({
    mode: 'byok',
    encryptionReady: true,
    providers: ['smtp', 'resend', 'brevo'],
  });
  const [userIntegration, setUserIntegration] = useState<EmailIntegrationRecord | null>(null);
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceEmailIntegrationOption[]>([]);
  const [brandKit, setBrandKit] = useState<BrandKitRecord | null>(null);

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>('');
  const [selectedProvider, setSelectedProvider] = useState<EmailGatewayProvider>('resend');

  const [subjectTemplate, setSubjectTemplate] = useState(DEFAULT_SUBJECT);
  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_MESSAGE);
  const [accessCodeNote, setAccessCodeNote] = useState('');
  const [emailOverrides, setEmailOverrides] = useState<Record<string, string>>({});
  const [rowStatus, setRowStatus] = useState<
    Record<string, { state: 'idle' | 'sending' | 'sent' | 'failed'; detail?: string }>
  >({});
  const [sendingBulk, setSendingBulk] = useState(false);

  const isPaid = (() => {
    const t = getEffectiveTier();
    return t === 'pro' || t === 'institution';
  })();

  useEffect(() => {
    if (!open) return;
    let active = true;

    const initEmails: Record<string, string> = {};
    certificates.forEach((c) => {
      if (c.recipientEmail) initEmails[c.code] = c.recipientEmail;
    });
    setEmailOverrides(initEmails);

    setLoadingSources(true);
    void (async () => {
      try {
        const [st, personalDoc, wsList, kit] = await Promise.all([
          fetchEmailGatewayStatus(),
          user && isPaid ? fetchEmailIntegration('user', user.uid) : Promise.resolve(null),
          user ? listMyWorkspaces(user.uid, user.email).catch(() => []) : Promise.resolve([]),
          user ? fetchMyBrandKit(user.uid).catch(() => null) : Promise.resolve(null),
        ]);
        const wsIntegrations =
          wsList.length > 0 ? await listAccessibleWorkspaceEmailIntegrations(wsList) : [];

        if (!active) return;
        setGwStatus(st);
        setUserIntegration(personalDoc);
        setWorkspaceOptions(wsIntegrations);
        setBrandKit(kit);

        // Team-first priority
        if (wsIntegrations.length > 0) {
          const firstWs = wsIntegrations[0];
          setSelectedSourceKey(`ws:${firstWs.workspace.id}`);
          const provs = getConfiguredEmailProviders(firstWs.integration);
          setSelectedProvider(
            firstWs.integration.defaultProvider && provs.includes(firstWs.integration.defaultProvider)
              ? firstWs.integration.defaultProvider
              : provs[0] ?? 'resend'
          );
        } else if (personalDoc && getConfiguredEmailProviders(personalDoc).length > 0) {
          setSelectedSourceKey('user');
          const provs = getConfiguredEmailProviders(personalDoc);
          setSelectedProvider(
            personalDoc.defaultProvider && provs.includes(personalDoc.defaultProvider)
              ? personalDoc.defaultProvider
              : provs[0] ?? 'resend'
          );
        } else {
          setSelectedSourceKey('');
        }
      } finally {
        if (active) setLoadingSources(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [open, certificates, user, isPaid]);

  const sourceOptions = useMemo<ResolvedEmailSource[]>(() => {
    const list: ResolvedEmailSource[] = [];
    workspaceOptions.forEach(({ workspace, integration }) => {
      list.push({
        key: `ws:${workspace.id}`,
        label: `Tim · ${workspace.name}`,
        subtitle: 'Prioritas default tim',
        integration,
        workspaceId: workspace.id,
      });
    });
    if (userIntegration && getConfiguredEmailProviders(userIntegration).length > 0) {
      list.push({
        key: 'user',
        label: 'Akun Pribadi Saya',
        subtitle: 'Gateway email BYOK pribadi',
        integration: userIntegration,
      });
    }
    return list;
  }, [workspaceOptions, userIntegration]);

  const activeSource = useMemo(
    () => sourceOptions.find((s) => s.key === selectedSourceKey) ?? sourceOptions[0] ?? null,
    [sourceOptions, selectedSourceKey]
  );

  const availableProviders = useMemo(
    () => getConfiguredEmailProviders(activeSource?.integration),
    [activeSource]
  );

  const effectiveProviderConfig =
    activeSource && gwStatus.encryptionReady
      ? activeSource.integration.providers[selectedProvider] ?? null
      : null;

  const claimUrl = buildClaimUrl(batch.portalSlug, batch.customDomain);

  const renderText = (template: string, cert: IssuedCertificateRecord): string => {
    const verifyUrl = buildVerifyUrl(cert.code, batch.customDomain);
    return template
      .replace(/\{\{nama\}\}/gi, cert.recipientName)
      .replace(/\{\{acara\}\}/gi, cert.eventTitle)
      .replace(/\{\{link_verifikasi\}\}/gi, verifyUrl)
      .replace(/\{\{link_portal\}\}/gi, claimUrl)
      .replace(/\{\{kode_akses\}\}/gi, accessCodeNote.trim() || '-');
  };

  const validRecipients = useMemo(
    () =>
      certificates.filter((c) => {
        const email = emailOverrides[c.code] ?? c.recipientEmail ?? '';
        return c.status === 'active' && isValidEmailFormat(email);
      }),
    [certificates, emailOverrides]
  );

  const handleSelectSource = (key: string) => {
    setSelectedSourceKey(key);
    const opt = sourceOptions.find((s) => s.key === key);
    if (opt) {
      const provs = getConfiguredEmailProviders(opt.integration);
      if (provs.length > 0) {
        setSelectedProvider(
          opt.integration.defaultProvider && provs.includes(opt.integration.defaultProvider)
            ? opt.integration.defaultProvider
            : provs[0]
        );
      }
    }
  };

  const sendOne = async (cert: IssuedCertificateRecord): Promise<boolean> => {
    if (!activeSource || !effectiveProviderConfig) return false;
    const toEmail = (emailOverrides[cert.code] ?? cert.recipientEmail ?? '').trim().toLowerCase();
    if (!isValidEmailFormat(toEmail)) {
      setRowStatus((prev) => ({
        ...prev,
        [cert.code]: { state: 'failed', detail: 'Email belum diisi atau tidak valid' },
      }));
      return false;
    }

    const scope = activeSource.integration.scope;
    const scopeId =
      scope === 'workspace'
        ? activeSource.integration.workspaceId || ''
        : activeSource.integration.ownerUid;

    setRowStatus((prev) => ({ ...prev, [cert.code]: { state: 'sending' } }));
    const res = await sendEmailViaServer({
      scope,
      scopeId,
      provider: selectedProvider,
      ciphertext: effectiveProviderConfig.ciphertext,
      to: toEmail,
      subject: renderText(subjectTemplate, cert),
      message: renderText(messageTemplate, cert),
      brandName: brandKit?.orgName || batch.issuerName,
      brandColor: brandKit?.primaryColor || '#4F46E5',
      recipientName: cert.recipientName,
      eventTitle: cert.eventTitle,
      issuerName: batch.issuerName,
      verifyUrl: buildVerifyUrl(cert.code, batch.customDomain),
      portalUrl: claimUrl,
      accessCode: accessCodeNote.trim(),
      certCode: cert.code,
    });

    if (res.sent) {
      await markCertificateDelivered(cert.code, 'email');
      onCertificateUpdated(cert.code);
      setRowStatus((prev) => ({
        ...prev,
        [cert.code]: { state: 'sent', detail: res.detail || 'Terkirim' },
      }));
      return true;
    }
    setRowStatus((prev) => ({
      ...prev,
      [cert.code]: { state: 'failed', detail: res.error || 'Gagal kirim' },
    }));
    return false;
  };

  const handleBulkSend = async (onlyFailed = false) => {
    if (!activeSource || !effectiveProviderConfig) {
      toast('Konfigurasi gateway email terlebih dahulu di halaman Integrasi.', 'info');
      return;
    }
    const queue = validRecipients.filter((c) => {
      const st = rowStatus[c.code]?.state;
      if (onlyFailed) return st === 'failed';
      return st !== 'sent' && c.deliveryStatus !== 'sent' && c.deliveryStatus !== 'downloaded';
    });
    if (queue.length === 0) {
      toast('Tidak ada penerima yang perlu dikirim pada antrean ini.', 'info');
      return;
    }

    setSendingBulk(true);
    let okCount = 0;
    let failCount = 0;
    for (const cert of queue) {
      const ok = await sendOne(cert);
      if (ok) okCount += 1;
      else failCount += 1;
      await new Promise((r) => setTimeout(r, 350));
    }
    setSendingBulk(false);

    if (activeSource.workspaceId && user && okCount > 0) {
      await logWorkspaceAuditEvent({
        workspaceId: activeSource.workspaceId,
        ownerUid: activeSource.integration.ownerUid,
        actorUid: user.uid,
        actorName: profile?.displayName || user.displayName || 'Operator',
        action: 'bulk_email_sent',
        targetLabel: batch.eventTitle,
        detail: `${okCount} terkirim, ${failCount} gagal via ${PROVIDER_LABELS[selectedProvider]}`,
      });
    }

    toast(
      `Pengiriman email selesai: ${okCount} berhasil${failCount > 0 ? `, ${failCount} gagal` : ''}.`,
      failCount > 0 ? 'info' : 'success'
    );
  };

  const failedCount = Object.values(rowStatus).filter((r) => r.state === 'failed').length;
  const accentColor = brandKit?.primaryColor || '#4F46E5';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kirim Sertifikat Massal via Email"
      subtitle={`${batch.eventTitle} · ${certificates.length} peserta · ${validRecipients.length} alamat email siap kirim`}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium dark:border-zinc-700"
          >
            Tutup
          </button>
          {failedCount > 0 && effectiveProviderConfig && (
            <button
              type="button"
              disabled={sendingBulk}
              onClick={() => void handleBulkSend(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Ulangi yang Gagal ({failedCount})</span>
            </button>
          )}
          <button
            type="button"
            disabled={sendingBulk || validRecipients.length === 0 || !effectiveProviderConfig}
            onClick={() => void handleBulkSend(false)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {sendingBulk ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>
              {sendingBulk ? 'Mengirim Email...' : `Kirim Massal (${validRecipients.length} Email)`}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Gateway Source Selector */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-semibold text-zinc-700 dark:text-zinc-300">
              Sumber Gateway Email (100% BYOK)
            </label>
            <a
              href="/integrasi"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <Settings className="h-3 w-3" />
              <span>Kelola Integrasi</span>
            </a>
          </div>

          {loadingSources ? (
            <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2.5 text-zinc-500 dark:border-zinc-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Memeriksa gateway email tim dan akun pribadi...</span>
            </div>
          ) : sourceOptions.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="font-semibold">Belum Ada Gateway Email Terkonfigurasi</div>
              <p className="mt-1 leading-relaxed">
                Atur kredensial SMTP kustom, Resend, atau Brevo Anda di{' '}
                <a href="/integrasi" className="font-semibold underline">
                  halaman Integrasi
                </a>{' '}
                (atau tab Gateway di Ruang Kerja Tim) agar email dikirim langsung atas nama instansi
                Anda.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {sourceOptions.map((opt) => {
                  const active = activeSource?.key === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectSource(opt.key)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-indigo-600 bg-indigo-50/70 text-indigo-900 dark:border-indigo-400 dark:bg-indigo-950/30 dark:text-indigo-200'
                          : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <div className="truncate font-semibold">{opt.label}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                        {opt.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>

              {availableProviders.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-500">Penyedia aktif:</span>
                  {availableProviders.map((p) => {
                    const cfg = activeSource?.integration.providers[p];
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSelectedProvider(p)}
                        className={`h-8 rounded-md border px-2.5 text-[11px] font-semibold transition-colors ${
                          selectedProvider === p
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                            : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {PROVIDER_LABELS[p]}
                        {cfg?.fromEmail ? (
                          <span className="ml-1 font-mono font-normal opacity-75">
                            · {cfg.fromEmail}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Brand Kit Header Preview + Subject & Body */}
        <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
              <span>
                Tampilan email HTML bermerek: <strong className="text-zinc-700 dark:text-zinc-200">{brandKit?.orgName || batch.issuerName}</strong>
              </span>
            </span>
            <span>Tautan verifikasi &amp; unduh PDF otomatis disertakan</span>
          </div>

          <div>
            <label className="font-semibold text-zinc-700 dark:text-zinc-300">Subjek Email</label>
            <input
              type="text"
              value={subjectTemplate}
              onChange={(e) => setSubjectTemplate(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-zinc-700 dark:text-zinc-300">Isi Pesan</label>
              <div className="flex flex-wrap gap-1">
                {TEMPLATE_VARS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setMessageTemplate((prev) => `${prev} ${v}`)}
                    className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    +{v}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
            {batch.requireAccessCode && (
              <div className="mt-2 flex items-center gap-2">
                <span className="shrink-0 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Isi {'{{kode_akses}}'}:
                </span>
                <input
                  type="text"
                  value={accessCodeNote}
                  onChange={(e) => setAccessCodeNote(e.target.value)}
                  placeholder="Masukkan Kode Akses Acara untuk disertakan di email"
                  className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>
            )}
          </div>
        </div>

        {/* Recipient List */}
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            <span>Daftar Penerima ({certificates.length})</span>
            <span>Tanpa lampiran besar (tautan unduh PDF aman)</span>
          </div>
          <div className="max-h-60 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
            {certificates.map((cert) => {
              const rawEmail = emailOverrides[cert.code] ?? cert.recipientEmail ?? '';
              const emailValid = isValidEmailFormat(rawEmail);
              const statusEntry = rowStatus[cert.code];
              const isSent =
                statusEntry?.state === 'sent' ||
                (cert.deliveryChannel === 'email' &&
                  (cert.deliveryStatus === 'sent' ||
                    cert.deliveryStatus === 'opened' ||
                    cert.deliveryStatus === 'downloaded'));

              return (
                <div
                  key={cert.code}
                  className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                      {cert.recipientName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-zinc-500">
                      <span>{cert.code}</span>
                      {statusEntry?.detail && (
                        <span
                          className={
                            statusEntry.state === 'failed'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          · {statusEntry.detail}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={rawEmail}
                      onChange={(e) =>
                        setEmailOverrides((prev) => ({ ...prev, [cert.code]: e.target.value }))
                      }
                      placeholder="peserta@email.com"
                      className={`h-8 w-48 rounded-md border bg-white px-2 font-mono text-[11px] dark:bg-zinc-950 ${
                        rawEmail && !emailValid
                          ? 'border-red-300 text-red-700 dark:border-red-800 dark:text-red-300'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    />

                    {statusEntry?.state === 'sending' ? (
                      <span className="inline-flex h-8 items-center gap-1 px-2 text-[11px] text-indigo-600">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!emailValid || sendingBulk || !effectiveProviderConfig}
                        onClick={() => void sendOne(cert)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11px] font-semibold hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700"
                      >
                        {statusEntry?.state === 'failed' ? (
                          <AlertCircle className="h-3 w-3 text-red-500" />
                        ) : isSent ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Mail className="h-3 w-3 text-indigo-600" />
                        )}
                        <span>{isSent ? 'Kirim Lagi' : 'Kirim'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
