import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  deleteEmailProviderConfig,
  fetchEmailGatewayStatus,
  fetchEmailIntegration,
  isValidEmailFormat,
  logWorkspaceAuditEvent,
  recordEmailTestResult,
  saveEmailProviderConfig,
  sendEmailViaServer,
  setDefaultEmailProvider,
  type EmailGatewayStatus,
} from '@/src/lib/cloud/v4-service';
import type {
  EmailGatewayProvider,
  EmailIntegrationRecord,
  WhatsappIntegrationScope,
} from '@/src/types/cloud';

interface EmailGatewaySettingsProps {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  ownerUid: string;
  heading?: string;
  description?: string;
  canEdit: boolean;
  onChanged?: (next: EmailIntegrationRecord | null) => void;
}

const PROVIDERS: Array<{
  id: EmailGatewayProvider;
  label: string;
  subtitle: string;
  helpText: string;
}> = [
  {
    id: 'smtp',
    label: 'SMTP Kustom',
    subtitle: 'Gmail App Password, Google Workspace, Brevo SMTP, atau server email kampus.',
    helpText: 'Gunakan port 465 (SSL) atau 587 (TLS/STARTTLS). Untuk Gmail wajib memakai App Password.',
  },
  {
    id: 'resend',
    label: 'Resend API',
    subtitle: 'Pengiriman email transaksional cepat dengan domain pengirim terverifikasi.',
    helpText: 'Salin API Key dari dashboard resend.com → API Keys dan pastikan domain From sudah terverifikasi.',
  },
  {
    id: 'brevo',
    label: 'Brevo API',
    subtitle: 'Mendukung kuota harian gratis 300 email/hari dari akun Brevo Anda sendiri.',
    helpText: 'Salin API Key v3 dari app.brevo.com → SMTP & API serta verifikasi alamat pengirim Anda.',
  },
];

function formatDateId(iso?: string): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function EmailGatewaySettings({
  scope,
  scopeId,
  ownerUid,
  heading,
  description,
  canEdit,
  onChanged,
}: EmailGatewaySettingsProps) {
  const { toast } = useUiStore();
  const { user, profile } = useAccountStore();

  const [activeProvider, setActiveProvider] = useState<EmailGatewayProvider>('resend');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<EmailGatewayStatus>({
    mode: 'byok',
    encryptionReady: true,
    providers: ['smtp', 'resend', 'brevo'],
  });
  const [integration, setIntegration] = useState<EmailIntegrationRecord | null>(null);

  // Common sender metadata
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');

  // Secret fields (never prefilled with saved ciphertext/secrets)
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [showSecret, setShowSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [settingDefault, setSettingDefault] = useState(false);

  // Test email state
  const [testEmail, setTestEmail] = useState(user?.email || '');
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [gwStatus, docRecord] = await Promise.all([
        fetchEmailGatewayStatus(),
        fetchEmailIntegration(scope, scopeId),
      ]);
      setStatus(gwStatus);
      setIntegration(docRecord);
      if (docRecord?.defaultProvider) {
        setActiveProvider(docRecord.defaultProvider);
      }
    } finally {
      setLoading(false);
    }
  }, [scope, scopeId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!testEmail && user?.email) {
      setTestEmail(user.email);
    }
  }, [user?.email, testEmail]);

  useEffect(() => {
    const currentProv = integration?.providers?.[activeProvider];
    setFromName(currentProv?.fromName || '');
    setFromEmail(currentProv?.fromEmail || '');
    setApiKeyInput('');
    setSmtpHost(activeProvider === 'smtp' ? currentProv?.smtpHost || '' : '');
    setSmtpPort(activeProvider === 'smtp' && currentProv?.smtpPort ? String(currentProv.smtpPort) : '465');
    setSmtpSecure(activeProvider === 'smtp' ? (currentProv?.smtpPort ?? 465) === 465 : true);
    setSmtpUser('');
    setSmtpPass('');
    setShowSecret(false);
    setConfirmDelete(false);
    setTestFeedback(null);
  }, [activeProvider, scopeId, integration?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const providerMeta = PROVIDERS.find((p) => p.id === activeProvider) ?? PROVIDERS[0];
  const savedConfig = integration?.providers?.[activeProvider] ?? null;
  const isDefault = integration?.defaultProvider === activeProvider;

  const handleSave = async () => {
    if (!canEdit) return;
    if (!status.encryptionReady) {
      toast('Kunci enkripsi server belum dipasang. Hubungi pengelola server.', 'error');
      return;
    }
    if (!fromName.trim()) {
      toast('Nama pengirim wajib diisi.', 'error');
      return;
    }
    if (!isValidEmailFormat(fromEmail)) {
      toast('Alamat email pengirim (From) tidak valid.', 'error');
      return;
    }

    if (activeProvider === 'smtp') {
      if (!smtpHost.trim() || !smtpUser.trim() || !smtpPass) {
        toast('Host, username, dan password/App Password SMTP wajib diisi.', 'error');
        return;
      }
      const portNum = Number(smtpPort);
      if (![465, 587, 2525, 25].includes(portNum)) {
        toast('Port SMTP harus 465, 587, 2525, atau 25.', 'error');
        return;
      }
    } else if (apiKeyInput.trim().length < 8) {
      toast('API Key minimal 8 karakter.', 'error');
      return;
    }

    setSaving(true);
    try {
      const next = await saveEmailProviderConfig({
        scope,
        scopeId,
        ownerUid,
        provider: activeProvider,
        fromName: fromName.trim(),
        fromEmail: fromEmail.trim().toLowerCase(),
        apiKey: activeProvider === 'smtp' ? undefined : apiKeyInput.trim(),
        smtp:
          activeProvider === 'smtp'
            ? {
                host: smtpHost.trim().toLowerCase(),
                port: Number(smtpPort),
                user: smtpUser.trim(),
                pass: smtpPass,
                secure: smtpSecure,
              }
            : undefined,
        existing: integration,
      });
      setIntegration(next);
      setApiKeyInput('');
      setSmtpPass('');
      setShowSecret(false);
      setTestFeedback(null);
      onChanged?.(next);
      if (scope === 'workspace' && user) {
        await logWorkspaceAuditEvent({
          workspaceId: scopeId,
          ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || 'Pemilik',
          action: 'gateway_updated',
          targetLabel: `Email · ${providerMeta.label}`,
          detail: `Pengirim: ${fromName.trim()} <${fromEmail.trim().toLowerCase()}>`,
        });
      }
      toast(`Kredensial ${providerMeta.label} terenkripsi dan tersimpan aman.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan kredensial email.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async () => {
    if (!canEdit || !integration || !savedConfig) return;
    setSettingDefault(true);
    try {
      const next = await setDefaultEmailProvider({ existing: integration, provider: activeProvider });
      setIntegration(next);
      onChanged?.(next);
      toast(`${providerMeta.label} dijadikan penyedia email default.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengubah penyedia default.', 'error');
    } finally {
      setSettingDefault(false);
    }
  };

  const handleDelete = async () => {
    if (!canEdit || !integration || !savedConfig) return;
    setDeleting(true);
    try {
      const next = await deleteEmailProviderConfig({ existing: integration, provider: activeProvider });
      setIntegration(next);
      setConfirmDelete(false);
      setTestFeedback(null);
      onChanged?.(next);
      if (scope === 'workspace' && user) {
        await logWorkspaceAuditEvent({
          workspaceId: scopeId,
          ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || 'Pemilik',
          action: 'gateway_deleted',
          targetLabel: `Email · ${providerMeta.label}`,
        });
      }
      toast(`Kredensial ${providerMeta.label} berhasil dihapus.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus kredensial email.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleTestSend = async () => {
    if (!canEdit || !integration || !savedConfig) return;
    if (!isValidEmailFormat(testEmail)) {
      toast('Masukkan alamat email tujuan uji yang valid.', 'error');
      return;
    }
    setTesting(true);
    setTestFeedback(null);
    const labelScope = scope === 'workspace' ? 'Ruang Kerja Tim' : 'Akun Pribadi';
    try {
      const res = await sendEmailViaServer({
        scope,
        scopeId,
        provider: activeProvider,
        ciphertext: savedConfig.ciphertext,
        to: testEmail.trim().toLowerCase(),
        subject: `Tes Koneksi Email myCertiCraft (${providerMeta.label})`,
        message: `Halo,\n\nEmail uji coba ini menandakan gateway ${providerMeta.label} (${labelScope}) telah terenkripsi, terhubung, dan siap mengirimkan sertifikat digital bermerek instansi secara otomatis.`,
        brandName: savedConfig.fromName,
        issuerName: savedConfig.fromName,
        recipientName: profile?.displayName || user?.displayName || 'Penguji',
        eventTitle: 'Uji Koneksi Gateway Email',
        isTest: true,
      });
      const text = res.sent
        ? res.detail || `Email uji berhasil dikirim ke ${testEmail.trim()}.`
        : res.error || 'Pengiriman email uji gagal.';
      setTestFeedback({ ok: res.sent, text });
      const updated = await recordEmailTestResult({
        existing: integration,
        provider: activeProvider,
        status: res.sent ? 'ok' : 'failed',
        message: text,
      });
      setIntegration(updated);
      onChanged?.(updated);
      toast(res.sent ? 'Email uji berhasil terkirim.' : text, res.sent ? 'success' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim email uji.';
      setTestFeedback({ ok: false, text: msg });
      toast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-zinc-200 bg-white py-12 dark:border-zinc-800 dark:bg-zinc-900">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {(heading || description) && (
        <div>
          {heading && (
            <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              {heading}
            </h2>
          )}
          {description && (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{description}</p>
          )}
        </div>
      )}

      {!status.encryptionReady && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <div className="font-semibold">Kunci Enkripsi Server Belum Terpasang</div>
            <p className="leading-relaxed">
              Administrator server perlu mengisi variabel lingkungan{' '}
              <span className="font-mono font-semibold">INTEGRATION_ENCRYPTION_KEY</span> sebelum
              kredensial email dapat disimpan atau didekripsi.
            </p>
          </div>
        </div>
      )}

      {!canEdit ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Status Gateway Email Tim</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            Hanya pemilik ruang kerja yang dapat mengubah atau menghapus kredensial email. Kredensial
            dienkripsi di server sehingga tidak pernah ditampilkan kepada operator.
          </p>
          <div className="mt-5 divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {PROVIDERS.map((p) => {
              const cfg = integration?.providers?.[p.id];
              const def = integration?.defaultProvider === p.id;
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {p.label}
                      {def && cfg ? (
                        <span className="font-normal text-indigo-600 dark:text-indigo-400">
                          {' '}
                          · Default Tim
                        </span>
                      ) : null}
                    </div>
                    {cfg?.fromEmail && (
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {cfg.fromName} &lt;{cfg.fromEmail}&gt;
                      </div>
                    )}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums">
                    {cfg ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Siap dipakai · {cfg.maskedHint}
                      </span>
                    ) : (
                      <span className="text-zinc-400">Belum diatur</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          {/* Provider Segmented Tabs */}
          <div className="border-b border-zinc-200 p-4 sm:px-6 dark:border-zinc-800">
            <div className="grid grid-cols-1 gap-1 rounded-xl bg-zinc-100 p-1 sm:grid-cols-3 dark:bg-zinc-950">
              {PROVIDERS.map((p) => {
                const active = activeProvider === p.id;
                const configured = Boolean(integration?.providers?.[p.id]?.ciphertext);
                const def = integration?.defaultProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveProvider(p.id)}
                    className={`flex flex-col items-start rounded-lg px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="text-xs font-semibold whitespace-nowrap">{p.label}</span>
                    <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {configured ? (def ? 'Aktif · Default' : 'Aktif') : 'Belum diatur'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-6 p-4 sm:p-6">
            {/* Status header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-5 dark:border-zinc-800">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{providerMeta.label}</span>
                </h3>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {providerMeta.subtitle}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {savedConfig ? (
                    <>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Terkonfigurasi
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{savedConfig.maskedHint}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{savedConfig.fromEmail}</span>
                      {savedConfig.smtpHost && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {savedConfig.smtpHost}:{savedConfig.smtpPort || 465}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Diperbarui {formatDateId(savedConfig.configuredAt)}
                      </span>
                    </>
                  ) : (
                    <span>Belum ada kredensial tersimpan untuk penyedia ini.</span>
                  )}
                </div>
                {savedConfig?.lastTestedAt && (
                  <div className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                    Uji terakhir {formatDateId(savedConfig.lastTestedAt)} ·{' '}
                    <span
                      className={
                        savedConfig.lastTestStatus === 'ok'
                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                          : 'font-semibold text-red-600 dark:text-red-400'
                      }
                    >
                      {savedConfig.lastTestStatus === 'ok' ? 'Berhasil' : 'Gagal'}
                    </span>
                  </div>
                )}
              </div>

              {savedConfig && (
                <div className="flex flex-wrap items-center gap-2">
                  {!isDefault && (
                    <button
                      type="button"
                      disabled={settingDefault}
                      onClick={() => void handleSetDefault()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      {settingDefault && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Jadikan Default</span>
                    </button>
                  )}
                  {confirmDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>Ya, Hapus</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Form */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Nama Pengirim (From Name)
                  </label>
                  <input
                    type="text"
                    value={fromName}
                    onChange={(e) => setFromName(e.target.value)}
                    placeholder="Panitia Seminar Nasional"
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Email Pengirim (From Email)
                  </label>
                  <input
                    type="email"
                    value={fromEmail}
                    onChange={(e) => setFromEmail(e.target.value)}
                    placeholder="sertifikat@instansi.ac.id"
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>

              {activeProvider === 'smtp' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Host SMTP
                      </label>
                      <input
                        type="text"
                        value={smtpHost}
                        onChange={(e) => setSmtpHost(e.target.value)}
                        placeholder="smtp.gmail.com"
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Port
                      </label>
                      <select
                        value={smtpPort}
                        onChange={(e) => {
                          setSmtpPort(e.target.value);
                          setSmtpSecure(e.target.value === '465');
                        }}
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        <option value="465">465 (SSL)</option>
                        <option value="587">587 (TLS)</option>
                        <option value="2525">2525 (TLS)</option>
                        <option value="25">25</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-2 sm:col-span-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          checked={smtpSecure}
                          onChange={(e) => setSmtpSecure(e.target.checked)}
                          className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Gunakan SSL</span>
                      </label>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Username SMTP
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={smtpUser}
                        onChange={(e) => setSmtpUser(e.target.value)}
                        placeholder="akun@instansi.ac.id"
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        Password / App Password
                      </label>
                      <div className="relative mt-1.5">
                        <input
                          type={showSecret ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={smtpPass}
                          onChange={(e) => setSmtpPass(e.target.value)}
                          placeholder={savedConfig ? 'Isi untuk mengganti password' : 'App Password SMTP'}
                          className="h-10 w-full rounded-lg border border-zinc-200 bg-white pr-10 pl-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecret((s) => !s)}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                        >
                          {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    API Key {activeProvider === 'resend' ? 'Resend' : 'Brevo'}
                    {savedConfig && (
                      <span className="ml-1.5 font-normal text-zinc-500">
                        (isi untuk mengganti key tersimpan)
                      </span>
                    )}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      type={showSecret ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={
                        activeProvider === 'resend'
                          ? 're_xxxxxxxxxxxxxxxxxxxxxxxx'
                          : 'xkeysib-xxxxxxxxxxxxxxxxxxxx'
                      }
                      className="h-10 w-full rounded-lg border border-zinc-200 bg-white pr-10 pl-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((s) => !s)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{providerMeta.helpText}</p>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Dienkripsi AES-256-GCM di server · Kredensial asli tidak pernah dikirim balik</span>
                </div>
                <button
                  type="button"
                  disabled={saving || !status.encryptionReady}
                  onClick={() => void handleSave()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  <span>{savedConfig ? 'Perbarui Kredensial' : 'Simpan Terenkripsi'}</span>
                </button>
              </div>
            </div>

            {/* Test Email Section */}
            <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800">
              <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                Tes Kirim ke Email Saya
              </h4>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Kirim satu email uji HTML bermerek untuk memastikan kredensial {providerMeta.label}{' '}
                aktif sebelum mengirim sertifikat massal.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="nama@instansi.ac.id"
                  className="h-10 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                />
                <button
                  type="button"
                  disabled={testing || !savedConfig || !status.encryptionReady}
                  onClick={() => void handleTestSend()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-45"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{testing ? 'Mengirim Uji...' : 'Tes Kirim'}</span>
                </button>
              </div>

              {testFeedback && (
                <div
                  className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                    testFeedback.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200'
                  }`}
                >
                  {testFeedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{testFeedback.text}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
