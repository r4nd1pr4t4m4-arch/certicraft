import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useUiStore } from '@/src/store/useThemeStore';

export function ToastContainer() {
  const { toasts, dismissToast } = useUiStore();
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifikasi"
      aria-live="polite"
      className="pointer-events-none fixed top-4 right-4 left-4 z-[60] flex flex-col gap-2.5 sm:top-auto sm:right-5 sm:bottom-5 sm:left-auto sm:max-w-sm"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={`animate-modal-enter pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-[13px] shadow-xl shadow-zinc-950/10 transition-all dark:shadow-black/45 ${
            t.tone === 'success'
              ? 'border-emerald-200/90 bg-white text-zinc-900 dark:border-emerald-900/60 dark:bg-[#131720] dark:text-zinc-100'
              : t.tone === 'error'
              ? 'border-red-200/90 bg-white text-zinc-900 dark:border-red-900/60 dark:bg-[#131720] dark:text-zinc-100'
              : 'border-zinc-200/90 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100'
          }`}
        >
          {t.tone === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
          {t.tone === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />}
          {t.tone === 'info' && <Info className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />}
          <span className="min-w-0 flex-1 break-words leading-snug font-medium">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Tutup notifikasi"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
