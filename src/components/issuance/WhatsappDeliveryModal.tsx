import { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Send,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Settings,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import type {
  IssuanceBatchRecord,
  IssuedCertificateRecord,
  WhatsappGatewayProvider,
  WhatsappIntegrationRecord,
} from '@/src/types/cloud';
import { buildClaimUrl, buildVerifyUrl } from '@/src/lib/cloud/crypto-hash';
import { logWorkspaceAuditEvent } from '@/src/lib/cloud/v4-service';
import {
  buildWaMeUrl,
  fetchWhatsappGatewayStatus,
  fetchWhatsappIntegration,
  getConfiguredProviders,
  isValidWhatsappPhone,
  listAccessibleWorkspaceIntegrations,
  listMyWorkspaces,
  markCertificateDelivered,
  normalizeIndonesianPhone,
  sendWhatsappViaServer,
  type WhatsappGatewayStatus,
  type WorkspaceWhatsappIntegrationOption,
} from '@/src/lib/cloud/v3-service';

interface WhatsappDeliveryModalProps {
  open: boolean;
  onClose: () => void;
  batch: IssuanceBatchRecord;
  certificates: IssuedCertificateRecord[];
  onCertificateUpdated: (certCode: string) => void;
}

const DEFAULT_TEMPLATE =
  'Halo {{nama}}, terima kasih telah berpartisipasi dalam {{acara}}. Sertifikat resmi Anda kini tersedia dan dapat diunduh melalui tautan berikut:\n\nVerifikasi & Unduh: {{link_verifikasi}}\nPortal Klaim Mandiri: {{link_portal}}';

const TEMPLATE_VARS = [
  '{{nama}}',
  '{{acara}}',
  '{{link_verifikasi}}',
  '{{link_portal}}',
  '{{kode_akses}}',
] as const;

const PROVIDER_LABELS: Record<WhatsappGatewayProvider, string> = {
  fonnte: 'Fonnte API',
  wablas: 'Wablas API',
  meta_cloud: 'Meta Cloud API',
};

interface ResolvedSourceOption {
  key: string; // 'wa_me' | 'user' | `ws:${wsId}`
  label: string;
  subtitle: string;
  integration: WhatsappIntegrationRecord | null;
}

export function WhatsappDeliveryModal({
  open,
  onClose,
  batch,
  certificates,
  onCertificateUpdated,
}: WhatsappDeliveryModalProps) {
  const { toast } = useUiStore();
  const { user, profile, getEffectiveTier } = useAccountStore();

  const [loadingSources, setLoadingSources] = useState(false);
  const [gwStatus, setGwStatus] = useState<WhatsappGatewayStatus>({
    mode: 'byok',
    encryptionReady: true,
    waMeFallback: true,
  });
  const [userIntegration, setUserIntegration] = useState<WhatsappIntegrationRecord | null>(null);
  const [workspaceOptions, setWorkspaceOptions] = useState<WorkspaceWhatsappIntegrationOption[]>(
    []
  );
  const [selectedSourceKey, setSelectedSourceKey] = useState<string>('wa_me');
  const [selectedProvider, setSelectedProvider] = useState<WhatsappGatewayProvider>('fonnte');

  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_TEMPLATE);
  const [accessCodeNote, setAccessCodeNote] = useState('');
  const [phoneOverrides, setPhoneOverrides] = useState<Record<string, string>>({});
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

    const initPhones: Record<string, string> = {};
    certificates.forEach((c) => {
      if (c.recipientPhone) initPhones[c.code] = c.recipientPhone;
    });
    setPhoneOverrides(initPhones);

    setLoadingSources(true);
    void (async () => {
      try {
        const [st, personalDoc, wsList] = await Promise.all([
          fetchWhatsappGatewayStatus(),
          user && isPaid ? fetchWhatsappIntegration('user', user.uid) : Promise.resolve(null),
          user ? listMyWorkspaces(user.uid, user.email).catch(() => []) : Promise.resolve([]),
        ]);
        const wsIntegrations =
          wsList.length > 0 ? await listAccessibleWorkspaceIntegrations(wsList) : [];

        if (!active) return;
        setGwStatus(st);
        setUserIntegration(personalDoc);
        setWorkspaceOptions(wsIntegrations);

        // Priority: 1. Workspace Gateway (team-first), 2. Personal Account Gateway, 3. wa.me
        if (st.encryptionReady && wsIntegrations.length > 0) {
          const firstWs = wsIntegrations[0];
          setSelectedSourceKey(`ws:${firstWs.workspace.id}`);
          const providers = getConfiguredProviders(firstWs.integration);
          setSelectedProvider(
            firstWs.integration.defaultProvider &&
              providers.includes(firstWs.integration.defaultProvider)
              ? firstWs.integration.defaultProvider
              : providers[0] ?? 'fonnte'
          );
        } else if (st.encryptionReady && personalDoc && getConfiguredProviders(personalDoc).length > 0) {
          setSelectedSourceKey('user');
          const providers = getConfiguredProviders(personalDoc);
          setSelectedProvider(
            personalDoc.defaultProvider && providers.includes(personalDoc.defaultProvider)
              ? personalDoc.defaultProvider
              : providers[0] ?? 'fonnte'
          );
        } else {
          setSelectedSourceKey('wa_me');
        }
      } finally {
        if (active) setLoadingSources(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [open, certificates, user, isPaid]);

  const sourceOptions = useMemo<ResolvedSourceOption[]>(() => {
    const list: ResolvedSourceOption[] = [];
    workspaceOptions.forEach(({ workspace, integration }) => {
      list.push({
        key: `ws:${workspace.id}`,
        label: `Tim · ${workspace.name}`,
        subtitle: 'Prioritas default tim',
        integration,
      });
    });
    if (userIntegration && getConfiguredProviders(userIntegration).length > 0) {
      list.push({
        key: 'user',
        label: 'Akun Pribadi Saya',
        subtitle: 'Gateway BYOK pribadi',
        integration: userIntegration,
      });
    }
    list.push({
      key: 'wa_me',
      label: 'Link wa.me (Gratis)',
      subtitle: 'Tanpa API token',
      integration: null,
    });
    return list;
  }, [workspaceOptions, userIntegration]);

  const activeSource = useMemo(
    () => sourceOptions.find((s) => s.key === selectedSourceKey) ?? sourceOptions[sourceOptions.length - 1],
    [sourceOptions, selectedSourceKey]
  );

  const availableProviders = useMemo(
    () => getConfiguredProviders(activeSource?.integration),
    [activeSource]
  );

  const isWaMeMode =
    !activeSource?.integration ||
    selectedSourceKey === 'wa_me' ||
    !gwStatus.encryptionReady ||
    availableProviders.length === 0;

  const effectiveProviderConfig =
    !isWaMeMode && activeSource?.integration
      ? activeSource.integration.providers[selectedProvider] ?? null
      : null;

  const claimUrl = buildClaimUrl(batch.portalSlug, batch.customDomain);

  const buildRenderedMessage = (cert: IssuedCertificateRecord): string => {
    const verifyUrl = buildVerifyUrl(cert.code, batch.customDomain);
    return messageTemplate
      .replace(/\{\{nama\}\}/gi, cert.recipientName)
      .replace(/\{\{acara\}\}/gi, cert.eventTitle)
      .replace(/\{\{link_verifikasi\}\}/gi, verifyUrl)
      .replace(/\{\{link_portal\}\}/gi, claimUrl)
      .replace(/\{\{kode_akses\}\}/gi, accessCodeNote.trim() || '-');
  };

  const validRecipients = useMemo(
    () =>
      certificates.filter((c) => {
        const phone = phoneOverrides[c.code] ?? c.recipientPhone ?? '';
        return c.status === 'active' && isValidWhatsappPhone(phone);
      }),
    [certificates, phoneOverrides]
  );

  const handleSelectSource = (key: string) => {
    setSelectedSourceKey(key);
    const opt = sourceOptions.find((s) => s.key === key);
    if (opt?.integration) {
      const provs = getConfiguredProviders(opt.integration);
      if (provs.length > 0) {
        setSelectedProvider(
          opt.integration.defaultProvider && provs.includes(opt.integration.defaultProvider)
            ? opt.integration.defaultProvider
            : provs[0]
        );
      }
    }
  };

  const handleSendOneViaApi = async (cert: IssuedCertificateRecord) => {
    if (isWaMeMode || !activeSource?.integration || !effectiveProviderConfig) return;
    const rawPhone = phoneOverrides[cert.code] ?? cert.recipientPhone ?? '';
    if (!isValidWhatsappPhone(rawPhone)) {
      setRowStatus((prev) => ({
        ...prev,
        [cert.code]: { state: 'failed', detail: 'Nomor WA belum diisi atau tidak valid' },
      }));
      return;
    }

    const scope = activeSource.integration.scope;
    const scopeId =
      scope === 'workspace'
        ? activeSource.integration.workspaceId || ''
        : activeSource.integration.ownerUid;

    setRowStatus((prev) => ({ ...prev, [cert.code]: { state: 'sending' } }));
    const res = await sendWhatsappViaServer({
      scope,
      scopeId,
      provider: selectedProvider,
      ciphertext: effectiveProviderConfig.ciphertext,
      phone: normalizeIndonesianPhone(rawPhone),
      message: buildRenderedMessage(cert),
    });

    if (res.sent) {
      await markCertificateDelivered(cert.code, 'whatsapp');
      onCertificateUpdated(cert.code);
      setRowStatus((prev) => ({
        ...prev,
        [cert.code]: { state: 'sent', detail: res.detail || 'Terkirim' },
      }));
    } else {
      setRowStatus((prev) => ({
        ...prev,
        [cert.code]: { state: 'failed', detail: res.error || 'Gagal kirim' },
      }));
    }
  };

  const handleBulkSendViaApi = async (onlyFailed = false) => {
    if (isWaMeMode || !activeSource?.integration || !effectiveProviderConfig) {
      toast('Mode wa.me mengirim satu per satu lewat tautan di setiap baris peserta.', 'info');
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

    const scope = activeSource.integration.scope;
    const scopeId =
      scope === 'workspace'
        ? activeSource.integration.workspaceId || ''
        : activeSource.integration.ownerUid;

    setSendingBulk(true);
    let okCount = 0;
    let failCount = 0;

    for (const cert of queue) {
      const rawPhone = phoneOverrides[cert.code] ?? cert.recipientPhone ?? '';
      setRowStatus((prev) => ({ ...prev, [cert.code]: { state: 'sending' } }));
      const res = await sendWhatsappViaServer({
        scope,
        scopeId,
        provider: selectedProvider,
        ciphertext: effectiveProviderConfig.ciphertext,
        phone: normalizeIndonesianPhone(rawPhone),
        message: buildRenderedMessage(cert),
      });
      if (res.sent) {
        okCount += 1;
        await markCertificateDelivered(cert.code, 'whatsapp');
        onCertificateUpdated(cert.code);
        setRowStatus((prev) => ({
          ...prev,
          [cert.code]: { state: 'sent', detail: res.detail || 'Terkirim' },
        }));
      } else {
        failCount += 1;
        setRowStatus((prev) => ({
          ...prev,
          [cert.code]: { state: 'failed', detail: res.error || 'Gagal kirim' },
        }));
      }
      await new Promise((r) => setTimeout(r, 600));
    }

    setSendingBulk(false);
    if (okCount > 0 && scope === 'workspace' && user && activeSource?.integration) {
      void logWorkspaceAuditEvent({
        workspaceId: scopeId,
        ownerUid: activeSource.integration.ownerUid,
        actorUid: user.uid,
        actorName: profile?.displayName || user.displayName || user.email || 'Operator',
        action: 'bulk_whatsapp_sent',
        targetLabel: batch.eventTitle,
        detail: `${okCount} berhasil${failCount > 0 ? `, ${failCount} gagal` : ''} via ${PROVIDER_LABELS[selectedProvider]}.`,
      });
    }
    toast(
      `Pengiriman selesai: ${okCount} berhasil${failCount > 0 ? `, ${failCount} gagal` : ''}.`,
      failCount > 0 ? 'info' : 'success'
    );
  };

  const failedCount = Object.values(rowStatus).filter((r) => r.state === 'failed').length;
  const hasAnyGateway = sourceOptions.length > 1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kirim Sertifikat Massal via WhatsApp"
      subtitle={`${batch.eventTitle} · ${certificates.length} peserta · ${validRecipients.length} nomor WA siap kirim`}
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
          {!isWaMeMode && failedCount > 0 && (
            <button
              type="button"
              disabled={sendingBulk}
              onClick={() => void handleBulkSendViaApi(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Ulangi yang Gagal ({failedCount})</span>
            </button>
          )}
          {!isWaMeMode && (
            <button
              type="button"
              disabled={sendingBulk || validRecipients.length === 0 || !effectiveProviderConfig}
              onClick={() => void handleBulkSendViaApi(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {sendingBulk ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {sendingBulk
                  ? 'Mengirim Antrean...'
                  : `Kirim Massal (${validRecipients.length} Nomor)`}
              </span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Source & Provider Selector (100% BYOK, Team-first priority) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-semibold text-zinc-700 dark:text-zinc-300">
              Sumber Gateway WhatsApp (BYOK)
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
              <span>Memeriksa gateway tim dan akun pribadi...</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {sourceOptions.map((opt) => {
                  const active = selectedSourceKey === opt.key;
                  const disabled = opt.key !== 'wa_me' && !gwStatus.encryptionReady;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSelectSource(opt.key)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-emerald-600 bg-emerald-50/70 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-950/30 dark:text-emerald-200'
                          : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <div className="truncate font-semibold">{opt.label}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                        {disabled ? 'Kunci server kosong' : opt.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>

              {!isWaMeMode && availableProviders.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-500">Penyedia aktif:</span>
                  {availableProviders.map((p) => {
                    const cfg = activeSource?.integration?.providers[p];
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
                        {cfg?.maskedHint ? (
                          <span className="ml-1 font-mono font-normal opacity-75">
                            · {cfg.maskedHint}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )}

              {!hasAnyGateway && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Belum ada gateway WhatsApp otomatis yang aktif untuk akun atau tim Anda. Anda
                  tetap dapat mengirim gratis lewat tombol <strong>Buka WA</strong> di bawah, atau
                  atur token sendiri di{' '}
                  <a
                    href="/integrasi"
                    className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    halaman Integrasi
                  </a>{' '}
                  (khusus paket Pro &amp; Instansi).
                </p>
              )}
            </>
          )}
        </div>

        {/* Message Template */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="font-semibold text-zinc-700 dark:text-zinc-300">
              Template Pesan WhatsApp
            </label>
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
            rows={4}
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
                placeholder="Masukkan Kode Akses Acara untuk disertakan di pesan"
                className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
          )}
        </div>

        {/* Recipient List */}
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
            <span>Daftar Penerima ({certificates.length})</span>
            <span>Nomor otomatis dinormalisasi ke 628xxx</span>
          </div>
          <div className="max-h-64 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
            {certificates.map((cert) => {
              const rawPhone = phoneOverrides[cert.code] ?? cert.recipientPhone ?? '';
              const normalized = normalizeIndonesianPhone(rawPhone);
              const phoneValid = isValidWhatsappPhone(rawPhone);
              const statusEntry = rowStatus[cert.code];
              const isSent =
                statusEntry?.state === 'sent' ||
                cert.deliveryStatus === 'sent' ||
                cert.deliveryStatus === 'opened' ||
                cert.deliveryStatus === 'downloaded';
              const waMeUrl = phoneValid
                ? buildWaMeUrl(normalized, buildRenderedMessage(cert))
                : '';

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
                      type="tel"
                      value={rawPhone}
                      onChange={(e) =>
                        setPhoneOverrides((prev) => ({ ...prev, [cert.code]: e.target.value }))
                      }
                      placeholder="0812xxxxxxxx"
                      className={`h-8 w-36 rounded-md border bg-white px-2 font-mono text-[11px] dark:bg-zinc-950 ${
                        rawPhone && !phoneValid
                          ? 'border-red-300 text-red-700 dark:border-red-800 dark:text-red-300'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    />

                    {statusEntry?.state === 'sending' ? (
                      <span className="inline-flex h-8 items-center gap-1 px-2 text-[11px] text-indigo-600">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      </span>
                    ) : isWaMeMode ? (
                      phoneValid ? (
                        <a
                          href={waMeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            void markCertificateDelivered(cert.code, 'whatsapp').then(() =>
                              onCertificateUpdated(cert.code)
                            );
                            setRowStatus((prev) => ({
                              ...prev,
                              [cert.code]: { state: 'sent', detail: 'Dibuka di wa.me' },
                            }));
                          }}
                          className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold ${
                            isSent
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>{isSent ? 'Kirim Ulang' : 'Buka WA'}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ) : (
                        <span className="text-[10px] text-zinc-400">Isi nomor</span>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={!phoneValid || sendingBulk}
                        onClick={() => void handleSendOneViaApi(cert)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11px] font-semibold hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700"
                      >
                        {statusEntry?.state === 'failed' ? (
                          <AlertCircle className="h-3 w-3 text-red-500" />
                        ) : isSent ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Send className="h-3 w-3 text-indigo-600" />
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
