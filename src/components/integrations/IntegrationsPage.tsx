import { useEffect, useState } from 'react';
import {
  Crown,
  LogIn,
  MessageSquare,
  Users,
  ShieldCheck,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { WhatsappGatewaySettings } from '@/src/components/integrations/WhatsappGatewaySettings';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  getConfiguredProviders,
  listAccessibleWorkspaceIntegrations,
  listMyWorkspaces,
  type WorkspaceWhatsappIntegrationOption,
} from '@/src/lib/cloud/v3-service';

interface IntegrationsPageProps {
  onNavigate: (path: string) => void;
}

export function IntegrationsPage({ onNavigate }: IntegrationsPageProps) {
  const { user, signInWithGoogle, getEffectiveTier } = useAccountStore();
  const { toast } = useUiStore();
  const [signingIn, setSigningIn] = useState(false);
  const [workspaceGateways, setWorkspaceGateways] = useState<WorkspaceWhatsappIntegrationOption[]>(
    []
  );

  const tier = getEffectiveTier();
  const isPaid = tier === 'pro' || tier === 'institution';

  useEffect(() => {
    if (!user) {
      setWorkspaceGateways([]);
      return;
    }
    let active = true;
    void listMyWorkspaces(user.uid, user.email)
      .then((wsList) => listAccessibleWorkspaceIntegrations(wsList))
      .then((options) => {
        if (active) setWorkspaceGateways(options);
      })
      .catch(() => {
        if (active) setWorkspaceGateways([]);
      });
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
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <AppHeader currentPath="/integrasi" onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Integrasi Mandiri (100% BYOK)</span>
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-100">
              Gateway WhatsApp Akun
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
              Gunakan token Fonnte, Wablas, atau Meta Cloud API milik Anda sendiri agar sertifikat
              terkirim langsung dari nomor resmi Anda. Kredensial dienkripsi di server.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => onNavigate('/tim')}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Gateway Ruang Kerja Tim</span>
            </button>
          )}
        </div>

        <div className="mt-8 space-y-6">
          {!user ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-900">
              <Lock className="mx-auto h-8 w-8 text-zinc-400" />
              <h2 className="mt-3 text-base font-bold text-zinc-900 dark:text-zinc-100">
                Masuk untuk Mengelola Gateway WhatsApp
              </h2>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                Token WhatsApp Anda terikat aman pada akun Google Anda dan dapat disinkronkan lintas
                perangkat setelah terenkripsi.
              </p>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleSignIn()}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <LogIn className="h-4 w-4" />
                <span>{signingIn ? 'Memuat...' : 'Masuk dengan Google'}</span>
              </button>
            </div>
          ) : !isPaid ? (
            <div className="space-y-6">
              <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center dark:border-zinc-800 dark:bg-zinc-900">
                <Crown className="mx-auto h-8 w-8 text-indigo-600 dark:text-indigo-400" />
                <h2 className="mt-3 text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Khusus Paket Pro &amp; Instansi
                </h2>
                <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Integrasi WhatsApp otomatis (Fonnte, Wablas, Meta Cloud API) dengan enkripsi
                  server tersedia untuk akun Pro dan Instansi. Anda tetap dapat mengirim sertifikat
                  secara gratis menggunakan tautan <span className="font-mono">wa.me</span> di menu
                  Riwayat Terbit.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/paket')}
                  className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <span>Lihat Paket Pro &amp; Instansi</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {workspaceGateways.length > 0 && (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Gateway Ruang Kerja Tim yang Tersedia untuk Anda</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    Meskipun akun pribadi Anda berada di paket Gratis, Anda tetap dapat mengirim
                    sertifikat memakai gateway milik Ruang Kerja Tim di bawah ini pada modal kirim
                    massal.
                  </p>
                  <div className="mt-4 divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {workspaceGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredProviders(integration).map((p) =>
                        p === 'fonnte' ? 'Fonnte' : p === 'wablas' ? 'Wablas' : 'Meta Cloud'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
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
          ) : (
            <>
              <WhatsappGatewaySettings
                scope="user"
                scopeId={user.uid}
                ownerUid={user.uid}
                canEdit={true}
              />

              {workspaceGateways.length > 0 && (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Gateway Ruang Kerja Tim Aktif</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/tim')}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Kelola di Ruang Kerja Tim →
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    Saat mengirim massal dari Riwayat Terbit, sistem otomatis memprioritaskan
                    gateway Ruang Kerja Tim terlebih dahulu dan Anda tetap dapat beralih ke gateway
                    pribadi secara manual.
                  </p>
                  <div className="mt-4 divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {workspaceGateways.map(({ workspace, integration }) => {
                      const activeList = getConfiguredProviders(integration).map((p) =>
                        p === 'fonnte' ? 'Fonnte' : p === 'wablas' ? 'Wablas' : 'Meta Cloud'
                      );
                      return (
                        <div
                          key={workspace.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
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

              <div className="border-t border-zinc-200 pt-5 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <strong className="text-zinc-700 dark:text-zinc-200">
                  Catatan keamanan Custom Domain:
                </strong>{' '}
                Pengaturan target CNAME domain kustom tetap dikelola terpusat di server pengembang
                agar validitas verifikasi DNS seluruh instansi tetap terjaga.
              </div>
            </>
          )}
        </div>
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
