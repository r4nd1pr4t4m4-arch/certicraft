import { ShieldCheck } from 'lucide-react';
import { useAccountStore } from '@/src/store/useAccountStore';

interface AppFooterProps {
  onNavigate: (path: string) => void;
}

export function AppFooter({ onNavigate }: AppFooterProps) {
  const legal = useAccountStore((s) => s.legal);

  return (
    <footer className="mt-20 border-t border-zinc-200/80 bg-white/80 py-8 text-[13px] text-zinc-500 dark:border-zinc-800/80 dark:bg-[#0E1219] dark:text-zinc-400">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="leading-relaxed">
            &copy; {new Date().getFullYear()}{' '}
            <strong className="font-semibold text-zinc-800 dark:text-zinc-200">
              {legal.brandName || 'myCertiCraft'}
            </strong>{' '}
            <span aria-hidden="true" className="mx-1 text-zinc-300 dark:text-zinc-700">·</span>
            {legal.operatorName || 'myCertiCraft Digital Studio'}
          </span>
        </div>

        <nav aria-label="Tautan footer" className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className="py-1.5 whitespace-nowrap transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Syarat &amp; Ketentuan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className="py-1.5 whitespace-nowrap transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Kebijakan Privasi
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/security')}
            className="py-1.5 whitespace-nowrap transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Keamanan Data
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/paket')}
            className="py-1.5 whitespace-nowrap transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            Harga &amp; Paket
          </button>
        </nav>
      </div>
    </footer>
  );
}
