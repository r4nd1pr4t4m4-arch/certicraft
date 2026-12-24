import { useEffect, useState } from 'react';
import {
  Crown,
  LogIn,
  Mail,
  MessageSquare,
  Users,
  ShieldCheck,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { WhatsappGatewaySettings } from '@/src/components/integrations/WhatsappGatewaySettings';
import { EmailGatewaySettings } from '@/src/components/integrations/EmailGatewaySettings';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  getConfiguredProviders,
  listAccessibleWorkspaceIntegrations,
  listMyWorkspaces,
  type WorkspaceWhatsappIntegrationOption,
} from '@/src/lib/cloud/v3-service';
import {
  getConfiguredEmailProviders,
  listAccessibleWorkspaceEmailIntegrations,
  type WorkspaceEmailIntegrationOption,
} from '@/src/lib/cloud/v4-service';

interface IntegrationsPageProps {
  onNavigate: (path: string) => void;
}

type IntegrationTab = 'whatsapp' | 'email';

export function IntegrationsPage({ onNavigate }: IntegrationsPageProps) {
  const { user, signInWithGoogle, getEffectiveTier } = useAccountStore();
  const { toast } = useUiStore();
  const [signingIn, setSigningIn] = useState(false);
  const [tab, setTab] = useState<IntegrationTab>('whatsapp');
  const [workspaceWaGateways, setWorkspaceWaGateways] = useState<WorkspaceWhatsappIntegrationOption[]>(
    []
  );
  const [workspaceEmailGateways, setWorkspaceEmailGateways] = useState<
    WorkspaceEmailIntegrationOption[]
  >([]);

  const tier = getEffectiveTier();
  const isPaid = tier === 'pro' || tier === 'institution';

  useEffect(() => {
    if (!user) {
      setWorkspaceWaGateways([]);
      setWorkspaceEmailGateways([]);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const wsList = await listMyWorkspaces(user.uid, user.email);
        const [waOpts, emailOpts] = await Promise.all([
          listAccessibleWorkspaceIntegrations(wsList),
          listAccessibleWorkspaceEmailIntegrations(wsList),
        ]);
        if (active) {
          setWorkspaceWaGateways(waOpts);
          setWorkspaceEmailGateways(emailOpts);
        }
      } catch {
        if (active) {
          setWorkspaceWaGateways([]);
          setWorkspaceEmailGateways([]);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal masuk dengan Google.', 'error');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="studio-page flex min-h-screen flex-col">
      <AppHeader currentPath="/integrasi" onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="flex flex-col gap-4 border-b border-zinc-200/85 pb-8 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800/80">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Integrasi Mandiri (100% BYOK)</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] dark:text-zinc-50">
              Gateway WhatsApp &amp; Email Akun
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Hubungkan token WhatsApp (Fonnte, Wablas, Meta Cloud) serta SMTP, Resend, atau Brevo
              milik Anda sendiri. Seluruh kredensial dienkripsi AES-256-GCM di server.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => onNavigate('/tim')}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-700 shadow-xs transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Gateway Ruang Kerja Tim</span>
            </button>
          )}
        </div>

        {/* Segmented Switcher */}
        <div className="mt-8 flex flex-wrap gap-2">
          {(
            [
              ['whatsapp', 'WhatsApp Gateway', MessageSquare],
              ['email', 'Email Gateway (SMTP / Resend / Brevo)', Mail],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition-colors ${
                tab === key
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800/70'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="mt-8 space-y-6">
          {!user ? (
            <div className="studio-surface rounded-2xl p-10 text-center">
              <Lock className="mx-auto h-8 w-8 text-zinc-400" />
              <h2 className="mt-4 text-base font-bold text-zinc-900 dark:text-zinc-100">
                Masuk untuk Mengelola Gateway {tab === 'whatsapp' ? 'WhatsApp' : 'Email'}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                Kredensial Anda terikat aman pada akun Google Anda dan tersinkronisasi lintas
                perangkat setelah dienkripsi.
              </p>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleSignIn()}
                className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
              >
                <LogIn className="h-4 w-4" />
                <span>{signingIn ? 'Memuat...' : 'Masuk dengan Google'}</span>
              </button>
            </div>
          ) : !isPaid ? (
            <div className="space-y-6">
              <div className="studio-surface rounded-2xl p-10 text-center">
                <Crown className="mx-auto h-8 w-8 text-indigo-600 dark:text-indigo-400" />
                <h2 className="mt-4 text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Khusus Paket Pro &amp; Instansi
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Integrasi WhatsApp dan Email otomatis (SMTP, Resend, Brevo, Fonnte, Wablas, Meta
                  Cloud) dengan enkripsi server tersedia untuk akun Pro dan Instansi. Anda tetap
                  dapat mengirim sertifikat gratis menggunakan tautan{' '}
                  <span className="font-mono">wa.me</span> di menu Riwayat Terbit.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/paket')}
                  className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
                >
                  <span>Lihat Paket Pro &amp; Instansi</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {tab === 'whatsapp' && workspaceWaGateways.length > 0 && (
                <div className="studio-surface rounded-2xl p-6">
                  <div className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Gateway WhatsApp Ruang Kerja Tim yang Tersedia</span>
                  </div>
                  <div className="mt-4 divide-y divide-zinc-200/80 border-t border-zinc-200/80 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                    {workspaceWaGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredProviders(integration).map((p) =>
                        p === 'fonnte' ? 'Fonnte' : p === 'wablas' ? 'Wablas' : 'Meta Cloud'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-[13px]"
                        >
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {workspace.name}
                          </div>
                          <div className="text-emerald-700 dark:text-emerald-400">
                            {activeList.join(' · ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === 'email' && workspaceEmailGateways.length > 0 && (
                <div className="studio-surface rounded-2xl p-6">
                  <div className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Gateway Email Ruang Kerja Tim yang Tersedia</span>
                  </div>
                  <div className="mt-4 divide-y divide-zinc-200/80 border-t border-zinc-200/80 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                    {workspaceEmailGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredEmailProviders(integration).map((p) =>
                        p === 'smtp' ? 'SMTP' : p === 'resend' ? 'Resend' : 'Brevo'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-[13px]"
                        >
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {workspace.name}
                          </div>
                          <div className="text-emerald-700 dark:text-emerald-400">
                            {activeList.join(' · ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : tab === 'whatsapp' ? (
            <>
              <WhatsappGatewaySettings
                scope="user"
                scopeId={user.uid}
                ownerUid={user.uid}
                canEdit={true}
              />

              {workspaceWaGateways.length > 0 && (
                <div className="studio-surface rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Gateway WhatsApp Ruang Kerja Tim Aktif</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/tim')}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Kelola di Ruang Kerja Tim →
                    </button>
                  </div>
                  <p className="mt-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">
                    Saat mengirim massal dari Riwayat Terbit, sistem otomatis memprioritaskan
                    gateway Ruang Kerja Tim terlebih dahulu dan Anda dapat beralih manual.
                  </p>
                  <div className="mt-4 divide-y divide-zinc-200/80 border-t border-zinc-200/80 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                    {workspaceWaGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredProviders(integration).map((p) =>
                        p === 'fonnte' ? 'Fonnte' : p === 'wablas' ? 'Wablas' : 'Meta Cloud'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-[13px]"
                        >
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {workspace.name}
                          </div>
                          <div className="font-medium text-emerald-700 dark:text-emerald-400">
                            {activeList.join(' · ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <EmailGatewaySettings
                scope="user"
                scopeId={user.uid}
                ownerUid={user.uid}
                canEdit={true}
              />

              {workspaceEmailGateways.length > 0 && (
                <div className="studio-surface rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Gateway Email Ruang Kerja Tim Aktif</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/tim')}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Kelola di Ruang Kerja Tim →
                    </button>
                  </div>
                  <p className="mt-1.5 text-[13px] text-zinc-600 dark:text-zinc-400">
                    Saat mengirim email massal, gateway Ruang Kerja Tim otomatis diprioritaskan dan
                    tetap dapat diganti manual ke gateway akun pribadi Anda.
                  </p>
                  <div className="mt-4 divide-y divide-zinc-200/80 border-t border-zinc-200/80 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                    {workspaceEmailGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredEmailProviders(integration).map((p) =>
                        p === 'smtp' ? 'SMTP' : p === 'resend' ? 'Resend' : 'Brevo'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-[13px]"
                        >
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {workspace.name}
                          </div>
                          <div className="font-medium text-emerald-700 dark:text-emerald-400">
                            {activeList.join(' · ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {user && isPaid && (
            <div className="border-t border-zinc-200/85 pt-6 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
              <strong className="text-zinc-700 dark:text-zinc-200">
                Catatan keamanan Custom Domain:
              </strong>{' '}
              Pengaturan target CNAME domain kustom tetap dikelola terpusat di server pengembang agar
              validitas verifikasi DNS seluruh instansi tetap terjaga.
            </div>
          )}
        </div>
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
