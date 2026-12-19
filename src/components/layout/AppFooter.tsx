import { ShieldCheck } from 'lucide-react';
import { useAccountStore } from '@/src/store/useAccountStore';

interface AppFooterProps {
  onNavigate: (path: string) => void;
}

export function AppFooter({ onNavigate }: AppFooterProps) {
  const legal = useAccountStore((s) => s.legal);

  return (
    <footer className="mt-14 border-t border-zinc-200 bg-white py-6 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            &copy; {new Date().getFullYear()}{' '}
            <strong className="font-semibold text-zinc-800 dark:text-zinc-200">
              {legal.brandName}
            </strong>{' '}
            · {legal.operatorName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Syarat &amp; Ketentuan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Kebijakan Privasi
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/security')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Keamanan Data
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/paket')}
            className="hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Harga &amp; Paket
          </button>
        </div>
      </div>
    </footer>
  );
}
