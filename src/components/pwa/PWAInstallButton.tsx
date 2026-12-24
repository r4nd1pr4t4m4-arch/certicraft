import { useState } from 'react';
import { Download, Loader2, Share } from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';
import { Modal } from '@/src/components/ui/Modal';

export function PWAInstallButton() {
  const { canInstall, isInstalled, isIOS, prompting, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIOS)) return null;

  const handleTrigger = () => {
    if (canInstall) {
      void promptInstall();
      return;
    }
    setShowIOSGuide(true);
  };

  return (
    <>
      <button
        type="button"
        disabled={prompting}
        onClick={handleTrigger}
        title="Pasang myCertiCraft di perangkat agar bisa dipakai offline"
        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 sm:h-9 sm:rounded-lg sm:px-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
      >
        {prompting ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="lg:inline">{prompting ? 'Memasang...' : 'Pasang App'}</span>
      </button>

      <Modal
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        title="Pasang myCertiCraft di iOS"
        subtitle="Tambahkan ke layar utama agar dapat dibuka cepat dan digunakan saat offline."
        maxWidthClass="max-w-sm"
        footer={
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 sm:h-9"
          >
            Mengerti
          </button>
        }
      >
        <ol className="space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              1
            </span>
            <span>
              Ketuk tombol <strong>Bagikan</strong>{' '}
              <Share className="inline h-3.5 w-3.5 align-text-bottom text-indigo-600 dark:text-indigo-400" />{' '}
              di bilah bawah Safari.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              2
            </span>
            <span>
              Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama</strong> (Add to Home Screen).
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              3
            </span>
            <span>
              Ketuk <strong>Tambah</strong> — myCertiCraft kini siap dipakai offline kapan saja.
            </span>
          </li>
        </ol>
      </Modal>
    </>
  );
}
