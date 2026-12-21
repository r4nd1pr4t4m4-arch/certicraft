import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { logWorkspaceAuditEvent } from '@/src/lib/cloud/v4-service';
import {
  deleteWhatsappProviderConfig,
  fetchWhatsappGatewayStatus,
  fetchWhatsappIntegration,
  isValidWhatsappPhone,
  normalizeIndonesianPhone,
  recordWhatsappTestResult,
  saveWhatsappProviderConfig,
  sendWhatsappViaServer,
  setDefaultWhatsappProvider,
  type WhatsappGatewayStatus,
} from '@/src/lib/cloud/v3-service';
import type {
  WhatsappGatewayProvider,
  WhatsappIntegrationRecord,
  WhatsappIntegrationScope,
} from '@/src/types/cloud';

interface WhatsappGatewaySettingsProps {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  ownerUid: string;
  heading?: string;
  description?: string;
  canEdit: boolean;
  onChanged?: (next: WhatsappIntegrationRecord | null) => void;
}

const PROVIDERS: Array<{
  id: WhatsappGatewayProvider;
  label: string;
  subtitle: string;
  tokenLabel: string;
  tokenPlaceholder: string;
  helpText: string;
}> = [
  {
    id: 'fonnte',
    label: 'Fonnte API',
    subtitle: 'Cocok untuk UMKM, kampus, dan panitia acara di Indonesia.',
    tokenLabel: 'API Token Fonnte',
    tokenPlaceholder: 'Masukkan token device dari dashboard Fonnte',
    helpText: 'Salin token perangkat dari menu Device di dashboard fonnte.com.',
  },
  {
    id: 'wablas',
    label: 'Wablas API',
    subtitle: 'Mendukung multi-server subdomain resmi *.wablas.com.',
    tokenLabel: 'API Token Wablas',
    tokenPlaceholder: 'Masukkan token dari pengaturan device Wablas',
    helpText: 'Gunakan subdomain server sesuai akun Anda, misalnya kudus.wablas.com.',
  },
  {
    id: 'meta_cloud',
    label: 'Meta Cloud API',
    subtitle: 'Integrasi resmi WhatsApp Business Platform langsung dari Meta.',
    tokenLabel: 'Permanent Access Token',
    tokenPlaceholder: 'Masukkan System User Access Token dari Meta',
    helpText: 'Ambil Access Token dan Phone Number ID di Meta for Developers → WhatsApp → API Setup.',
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

export function WhatsappGatewaySettings({
  scope,
  scopeId,
  ownerUid,
  heading,
  description,
  canEdit,
  onChanged,
}: WhatsappGatewaySettingsProps) {
  const { toast } = useUiStore();
  const { user, profile } = useAccountStore();
  const [activeProvider, setActiveProvider] = useState<WhatsappGatewayProvider>('fonnte');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<WhatsappGatewayStatus>({
    mode: 'byok',
    encryptionReady: true,
    waMeFallback: true,
  });
  const [integration, setIntegration] = useState<WhatsappIntegrationRecord | null>(null);

  // Input form state (never populated with saved secrets)
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [wablasDomain, setWablasDomain] = useState('');
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [settingDefault, setSettingDefault] = useState(false);

  // Test send state
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [gwStatus, docRecord] = await Promise.all([
        fetchWhatsappGatewayStatus(),
        fetchWhatsappIntegration(scope, scopeId),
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
    // Clear sensitive inputs and inline confirmation when switching provider or scope
    setTokenInput('');
    setShowToken(false);
    setConfirmDelete(false);
    setTestFeedback(null);
    const currentProv = integration?.providers?.[activeProvider];
    setWablasDomain(activeProvider === 'wablas' ? currentProv?.domain || '' : '');
    setMetaPhoneNumberId('');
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
    const cleanToken = tokenInput.trim();
    if (cleanToken.length < 8) {
      toast('API Token minimal 8 karakter.', 'error');
      return;
    }
    if (activeProvider === 'wablas') {
      const cleanDom = wablasDomain
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*$/, '');
      if (!/^[a-z0-9.-]+\.wablas\.com$/i.test(cleanDom)) {
        toast('Domain Wablas harus berupa subdomain resmi *.wablas.com.', 'error');
        return;
      }
    }
    if (activeProvider === 'meta_cloud') {
      if (!/^[0-9]{5,30}$/.test(metaPhoneNumberId.trim())) {
        toast('Phone Number ID Meta harus berupa 5–30 digit angka.', 'error');
        return;
      }
    }

    setSaving(true);
    try {
      const next = await saveWhatsappProviderConfig({
        scope,
        scopeId,
        ownerUid,
        provider: activeProvider,
        token: cleanToken,
        domain: activeProvider === 'wablas' ? wablasDomain.trim() : undefined,
        phoneNumberId: activeProvider === 'meta_cloud' ? metaPhoneNumberId.trim() : undefined,
        existing: integration,
      });
      setIntegration(next);
      setTokenInput('');
      setMetaPhoneNumberId('');
      setShowToken(false);
      setTestFeedback(null);
      onChanged?.(next);
      if (scope === 'workspace' && user) {
        void logWorkspaceAuditEvent({
          workspaceId: scopeId,
          ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || user.email || 'Pemilik',
          action: 'gateway_updated',
          targetLabel: `WhatsApp · ${providerMeta.label}`,
          detail: savedConfig ? 'Token gateway diperbarui.' : 'Token gateway baru disimpan.',
        });
      }
      toast(`Kredensial ${providerMeta.label} terenkripsi dan tersimpan aman.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan kredensial.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async () => {
    if (!canEdit || !integration || !savedConfig) return;
    setSettingDefault(true);
    try {
      const next = await setDefaultWhatsappProvider({
        existing: integration,
        provider: activeProvider,
      });
      setIntegration(next);
      onChanged?.(next);
      if (scope === 'workspace' && user) {
        void logWorkspaceAuditEvent({
          workspaceId: scopeId,
          ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || user.email || 'Pemilik',
          action: 'gateway_updated',
          targetLabel: `WhatsApp · ${providerMeta.label}`,
          detail: 'Dijadikan penyedia default tim.',
        });
      }
      toast(`${providerMeta.label} dijadikan penyedia default.`, 'success');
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
      const next = await deleteWhatsappProviderConfig({
        existing: integration,
        provider: activeProvider,
      });
      setIntegration(next);
      setConfirmDelete(false);
      setTestFeedback(null);
      onChanged?.(next);
      if (scope === 'workspace' && user) {
        void logWorkspaceAuditEvent({
          workspaceId: scopeId,
          ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || user.email || 'Pemilik',
          action: 'gateway_deleted',
          targetLabel: `WhatsApp · ${providerMeta.label}`,
          detail: 'Kredensial gateway dihapus dari ruang kerja.',
        });
      }
      toast(`Kredensial ${providerMeta.label} berhasil dihapus.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus kredensial.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleTestSend = async () => {
    if (!canEdit || !integration || !savedConfig) return;
    if (!isValidWhatsappPhone(testPhone)) {
      toast('Masukkan nomor WhatsApp tujuan uji yang valid (08xxx atau 628xxx).', 'error');
      return;
    }
    setTesting(true);
    setTestFeedback(null);
    const normalized = normalizeIndonesianPhone(testPhone);
    const labelScope = scope === 'workspace' ? 'Ruang Kerja Tim' : 'Akun Pribadi';
    const message = `Tes koneksi myCertiCraft berhasil. Gateway ${providerMeta.label} (${labelScope}) aktif dan siap mengirim sertifikat otomatis.`;
    try {
      const res = await sendWhatsappViaServer({
        scope,
        scopeId,
        provider: activeProvider,
        ciphertext: savedConfig.ciphertext,
        phone: normalized,
        message,
        isTest: true,
      });
      const text = res.sent
        ? res.detail || `Pesan uji berhasil dikirim ke ${normalized}.`
        : res.error || 'Pengiriman pesan uji gagal.';
      setTestFeedback({ ok: res.sent, text });
      const updated = await recordWhatsappTestResult({
        existing: integration,
        provider: activeProvider,
        status: res.sent ? 'ok' : 'failed',
        message: text,
      });
      setIntegration(updated);
      onChanged?.(updated);
      toast(res.sent ? 'Pesan uji WhatsApp berhasil terkirim.' : text, res.sent ? 'success' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pesan uji.';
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
              token dapat disimpan atau didekripsi. Sementara itu, pengiriman lewat tautan{' '}
              <span className="font-mono">wa.me</span> tetap berjalan normal.
            </p>
          </div>
        </div>
      )}

      {/* Read-only view for non-owner workspace members */}
      {!canEdit ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Status Gateway WhatsApp Tim</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            Hanya pemilik ruang kerja yang dapat mengubah atau menghapus token API. Token dienkripsi
            di server sehingga tidak pernah ditampilkan kepada anggota tim.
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
                    {cfg?.domain && (
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {cfg.domain}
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
            {/* Saved Status Line (unboxed metadata) */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-5 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {providerMeta.label}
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
                      {savedConfig.domain && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{savedConfig.domain}</span>
                        </>
                      )}
                      {savedConfig.phoneNumberIdMasked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            ID {savedConfig.phoneNumberIdMasked}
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

            {/* Credential Input Form */}
            <div className="space-y-4">
              {activeProvider === 'wablas' && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Domain Server Wablas
                  </label>
                  <input
                    type="text"
                    value={wablasDomain}
                    onChange={(e) => setWablasDomain(e.target.value)}
                    placeholder="kudus.wablas.com"
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Hanya subdomain resmi <span className="font-mono">*.wablas.com</span> yang
                    diizinkan.
                  </p>
                </div>
              )}

              {activeProvider === 'meta_cloud' && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Phone Number ID Meta
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={metaPhoneNumberId}
                    onChange={(e) => setMetaPhoneNumberId(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={
                      savedConfig?.phoneNumberIdMasked
                        ? `Tersimpan (${savedConfig.phoneNumberIdMasked}) — isi ulang bila mengganti`
                        : 'Contoh: 109876543210987'
                    }
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {providerMeta.tokenLabel}
                  {savedConfig && (
                    <span className="ml-1.5 font-normal text-zinc-500">
                      (isi untuk mengganti token tersimpan)
                    </span>
                  )}
                </label>
                <div className="relative mt-1.5">
                  <input
                    type={showToken ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={providerMeta.tokenPlaceholder}
                    className="h-10 w-full rounded-lg border border-zinc-200 bg-white pr-10 pl-3 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((s) => !s)}
                    aria-label={showToken ? 'Sembunyikan token' : 'Tampilkan token'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  {providerMeta.helpText}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Dienkripsi AES-256-GCM di server · Token asli tidak pernah dikirim balik</span>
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
                  <span>{savedConfig ? 'Perbarui Token Terenkripsi' : 'Simpan Terenkripsi'}</span>
                </button>
              </div>
            </div>

            {/* Test Send Section */}
            <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800">
              <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                Tes Kirim ke Nomor Saya
              </h4>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Kirim satu pesan uji untuk memastikan enkripsi, penyimpanan, dan token{' '}
                {providerMeta.label} bekerja sebelum mengirim sertifikat massal.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="tel"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="h-10 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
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
