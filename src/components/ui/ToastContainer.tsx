import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useUiStore } from '@/src/store/useThemeStore';

export function ToastContainer() {
  const { toasts, dismissToast } = useUiStore();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed top-3 right-3 left-3 z-[60] flex flex-col gap-2 sm:top-auto sm:right-4 sm:bottom-4 sm:left-auto sm:max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg transition-all sm:rounded-lg sm:text-sm ${
            t.tone === 'success'
              ? 'border-emerald-200 bg-white text-zinc-900 dark:border-emerald-900/60 dark:bg-zinc-900 dark:text-zinc-100'
              : t.tone === 'error'
              ? 'border-red-200 bg-white text-zinc-900 dark:border-red-900/60 dark:bg-zinc-900 dark:text-zinc-100'
              : 'border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100'
          }`}
        >
          {t.tone === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
          {t.tone === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />}
          {t.tone === 'info' && <Info className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="rounded p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            aria-label="Tutup notifikasi"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
