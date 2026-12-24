import React, { useEffect, useState } from 'react';
import { ArrowLeft, CalendarDays, LayoutGrid, Loader2, Calculator } from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';

export type GatedToolKind = 'calendar' | 'photo_layout' | 'print_calculator';

const PENDING_TOOL_ROUTE_KEY = 'mycerticraft_pending_tool_route_v1';

function savePendingToolRoute(path: string): void {
  if (
    !path.startsWith('/kalender/') &&
    !path.startsWith('/foto/') &&
    !path.startsWith('/kalkulator-cetak')
  ) {
    return;
  }
  try {
    sessionStorage.setItem(PENDING_TOOL_ROUTE_KEY, path);
  } catch {
    // Ignore storage restrictions
  }
}

function clearPendingToolRoute(): void {
  try {
    sessionStorage.removeItem(PENDING_TOOL_ROUTE_KEY);
  } catch {
    // Ignore
  }
}

export function consumePendingToolRoute(): string | null {
  try {
    const value = sessionStorage.getItem(PENDING_TOOL_ROUTE_KEY);
    if (!value) return null;
    sessionStorage.removeItem(PENDING_TOOL_ROUTE_KEY);
    if (
      value.startsWith('/kalender/') ||
      value.startsWith('/foto/') ||
      value.startsWith('/kalkulator-cetak')
    ) {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

function getToolCopy(kind: GatedToolKind) {
  if (kind === 'calendar') {
    return {
      name: 'Calendar Generator',
      title: 'Masuk untuk Menggunakan Calendar Generator',
      description:
        'Fitur Calendar Generator memerlukan akun Google myCertiCraft agar proyek kalender Anda dapat diedit, disimpan, dan disinkronkan dengan aman.',
      Icon: CalendarDays,
    };
  }
  if (kind === 'print_calculator') {
    return {
      name: 'Kalkulator Harga Cetak',
      title: 'Masuk untuk Menggunakan Kalkulator Harga Cetak',
      description:
        'Masuk dengan akun Google agar seluruh profil daftar harga percetakan dan riwayat penawaran pelanggan Anda tersinkronisasi otomatis di Cloud lintas perangkat.',
      Icon: Calculator,
    };
  }
  return {
    name: 'Photo Layout Generator',
    title: 'Masuk untuk Menggunakan Photo Layout Generator',
    description:
      'Fitur Photo Layout Generator memerlukan akun Google myCertiCraft agar tata letak pasfoto & cetak Anda dapat diedit, disimpan, dan disinkronkan dengan aman.',
    Icon: LayoutGrid,
  };
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.15-4.05 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.63H1.29a12 12 0 0 0 0 10.74l3.99-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.63l3.99 3.09c.95-2.85 3.6-4.97 6.72-4.97z"
      />
    </svg>
  );
}

interface ToolLoginGateModalProps {
  open: boolean;
  kind: GatedToolKind;
  projectName?: string;
  actionHint?: string;
  pendingRoute?: string;
  onClose: () => void;
  onAuthenticated: () => void | Promise<void>;
}

export function ToolLoginGateModal({
  open,
  kind,
  projectName,
  actionHint,
  pendingRoute,
  onClose,
  onAuthenticated,
}: ToolLoginGateModalProps) {
  const storeSigningIn = useAccountStore((s) => s.signingIn);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const [localSigningIn, setLocalSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setLocalSigningIn(false);
    }
  }, [open]);

  const isBusy = localSigningIn || storeSigningIn;
  const copy = getToolCopy(kind);
  const Icon = copy.Icon;

  const handleClose = () => {
    if (isBusy) return;
    setErrorMsg(null);
    onClose();
  };

  const handleSignIn = async () => {
    if (isBusy) return;
    setLocalSigningIn(true);
    setErrorMsg(null);
    if (pendingRoute) {
      savePendingToolRoute(pendingRoute);
    }
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser) {
        clearPendingToolRoute();
        setLocalSigningIn(false);
        await onAuthenticated();
      } else {
        setLocalSigningIn(false);
      }
      // If signedInUser is null due to redirect flow, pendingRoute stays in sessionStorage
    } catch (err) {
      clearPendingToolRoute();
      setLocalSigningIn(false);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan Google. Silakan coba lagi.'
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      disableClose={isBusy}
      title={copy.title}
      subtitle="Gratis dengan akun Google — langsung lanjut otomatis setelah masuk."
      maxWidthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleClose}
            className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSignIn()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 sm:h-9"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Memproses login...</span>
              </>
            ) : (
              <>
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                  <GoogleMark />
                </span>
                <span>Masuk dengan Google</span>
              </>
            )}
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="break-words text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {projectName ? `Proyek: ${projectName}` : copy.name}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              {actionHint || copy.description}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMsg}
          </div>
        )}
      </div>
    </Modal>
  );
}

interface ToolAuthGateProps {
  kind: GatedToolKind;
  onBackDashboard: () => void;
  children: React.ReactNode;
}

export function ToolAuthGate({ kind, onBackDashboard, children }: ToolAuthGateProps) {
  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const storeSigningIn = useAccountStore((s) => s.signingIn);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const [localSigningIn, setLocalSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!authReady) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-zinc-50 px-4 dark:bg-zinc-950">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Memeriksa sesi akun...
        </p>
      </div>
    );
  }

  if (user) {
    return <>{children}</>;
  }

  const isBusy = localSigningIn || storeSigningIn;
  const copy = getToolCopy(kind);
  const Icon = copy.Icon;

  const handleSignIn = async () => {
    if (isBusy) return;
    setLocalSigningIn(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
      setLocalSigningIn(false);
    } catch (err) {
      setLocalSigningIn(false);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan Google. Silakan coba lagi.'
      );
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-zinc-50 px-4 py-10 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between">
          <BrandLogo variant="full" size="sm" />
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
            <Icon className="h-4.5 w-4.5" />
          </div>
        </div>

        <h1 className="mt-5 text-lg font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
          {copy.title}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          {copy.description}
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMsg}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSignIn()}
            className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Memproses login...</span>
              </>
            ) : (
              <>
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                  <GoogleMark />
                </span>
                <span>Masuk dengan Google</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onBackDashboard}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Kembali ke Studio</span>
          </button>
        </div>
      </div>
    </div>
  );
}
