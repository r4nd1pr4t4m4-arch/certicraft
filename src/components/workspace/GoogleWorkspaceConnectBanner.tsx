import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAuthSnapshot,
  subscribeWorkspaceAuth,
} from '@/src/lib/workspace/google-workspace-auth';
import { useUiStore } from '@/src/store/useThemeStore';

interface GoogleWorkspaceConnectBannerProps {
  serviceLabel: string;
  permissionSummary: string;
  disabled?: boolean;
  onConnected?: (accessToken: string) => void;
}

export function GoogleWorkspaceConnectBanner({
  serviceLabel,
  permissionSummary,
  disabled = false,
  onConnected,
}: GoogleWorkspaceConnectBannerProps) {
  const toast = useUiStore((s) => s.toast);
  const [snap, setSnap] = useState(() => getWorkspaceAuthSnapshot());
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setSnap(getWorkspaceAuthSnapshot());
    });
  }, []);

  const handleConnect = async () => {
    if (connecting || disabled) return;
    setConnecting(true);
    setNotice(null);
    try {
      const result = await connectGoogleWorkspace();
      toast('Google Workspace berhasil terhubung untuk sesi ini.', 'success');
      onConnected?.(result.accessToken);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Koneksi Google Workspace dibatalkan atau pop-up diblokir. Izinkan pop-up lalu coba lagi.';
      setNotice(msg);
    } finally {
      setConnecting(false);
    }
  };

  if (snap.accessToken) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
        <div className="flex min-w-0 items-center gap-2 text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="min-w-0">
            <span className="font-semibold">Google Workspace Terhubung</span>
            {snap.connectedEmail && (
              <span className="ml-1.5 font-mono text-[11px] opacity-85">
                ({snap.connectedEmail})
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={connecting || disabled}
            onClick={handleConnect}
            className="text-[11px] font-semibold text-emerald-800 underline hover:text-emerald-950 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300"
          >
            Ganti Akun
          </button>
          <button
            type="button"
            disabled={connecting || disabled}
            onClick={() => {
              if (disabled) return;
              clearWorkspaceAccessToken();
              toast('Koneksi sesi Google Workspace diputus.', 'info');
            }}
            className="inline-flex h-7 items-center gap-1 rounded border border-emerald-300 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-800 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <LogOut className="h-3 w-3" />
            <span>Putus Sesi</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950/60">
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
            Hubungkan Akun Google untuk {serviceLabel}
          </div>
          <p className="leading-relaxed text-zinc-600 dark:text-zinc-400">
            {permissionSummary} Token akses hanya disimpan sementara di memori sesi browser ini dan
            tidak pernah dibagikan atau digunakan untuk iklan/pelatihan AI (kepatuhan Google API
            Limited Use).
          </p>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
        >
          {notice}
        </div>
      )}

      {/* Official Google Sign-In / Connect button style */}
      <button
        type="button"
        disabled={connecting || disabled}
        onClick={handleConnect}
        className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-[#747775] bg-white px-4 text-xs font-semibold text-[#1F1F1F] shadow-xs transition-colors hover:bg-[#F8FAFD] disabled:opacity-60 sm:w-auto dark:border-zinc-600 dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-zinc-800"
      >
        {connecting ? (
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
        ) : (
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
        )}
        <span>{connecting ? 'Menghubungkan Google...' : 'Sign in with Google Workspace'}</span>
      </button>
    </div>
  );
}
