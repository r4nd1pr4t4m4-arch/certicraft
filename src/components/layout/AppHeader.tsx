import React, { useState, useRef, useEffect } from 'react';
import {
  Sun,
  Moon,
  LogIn,
  LogOut,
  Wallet,
  Crown,
  Shield,
  History,
  LayoutGrid,
  Menu,
  X,
  ChevronDown,
  Globe,
  Palette,
  Users,
  BarChart3,
  MessageSquare,
  Calculator,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { PWAInstallButton } from '@/src/components/pwa/PWAInstallButton';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';

export type NavDestination =
  | '/'
  | '/galeri'
  | '/kreator'
  | '/brand-kit'
  | '/tim'
  | '/integrasi'
  | '/kalkulator-cetak'
  | '/paket'
  | '/dompet'
  | '/riwayat'
  | '/admin'
  | '/terms'
  | '/privacy'
  | '/security';

interface AppHeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  rightSlot?: React.ReactNode;
}

export function AppHeader({ currentPath, onNavigate, rightSlot }: AppHeaderProps) {
  const { theme, toggleTheme, toast } = useUiStore();
  const {
    user,
    isAdmin,
    wallet,
    signInWithGoogle,
    signOutAccount,
    getEffectiveTier,
  } = useAccountStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const tier = getEffectiveTier();
  const tierLabel =
    tier === 'institution' ? 'Instansi' : tier === 'pro' ? 'Pro' : user ? 'Gratis' : 'Tamu';

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser) {
        toast('Berhasil masuk dengan akun Google.', 'success');
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal masuk dengan Google. Coba lagi.',
        'error'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOutAccount();
    toast('Anda telah keluar dari akun.', 'info');
  };

  const navItems: Array<{ path: NavDestination; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { path: '/', label: 'Studio', icon: LayoutGrid },
    { path: '/kalkulator-cetak', label: 'Kalkulator Cetak', icon: Calculator },
    { path: '/galeri', label: 'Galeri Publik', icon: Globe },
    { path: '/riwayat', label: 'Riwayat', icon: History },
    { path: '/paket', label: 'Paket & Add-On', icon: Crown },
    { path: '/dompet', label: 'Saldo & Referral', icon: Wallet },
    ...(isAdmin ? [{ path: '/admin' as const, label: 'Admin', icon: Shield }] : []),
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand (compact sm on mobile, md on sm+) */}
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="min-w-0 shrink-0 text-left focus:outline-none"
        >
          <span className="inline-flex sm:hidden">
            <BrandLogo size="sm" />
          </span>
          <span className="hidden sm:inline-flex">
            <BrandLogo size="md" />
          </span>
        </button>

        {/* Zone 2: Single-line Primary Navigation (lg+ to prevent horizontal crowding on 768px-1023px tablets) */}
        <nav aria-label="Navigasi utama" className="hidden min-w-0 items-center gap-4 lg:flex xl:gap-6">
          {navItems.map((item) => {
            const active =
              item.path === '/'
                ? currentPath === '/'
                : currentPath.startsWith(item.path);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 -bottom-[17px] left-0 h-0.5 bg-indigo-600 dark:bg-indigo-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: PWA Install + Theme + Account + Optional Primary CTA */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="hidden sm:flex">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
            className="hidden h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-100 sm:flex dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {user ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-1.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 sm:h-9 sm:gap-2 sm:px-2.5 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Akun'}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-[100px] truncate sm:inline">
                  {user.displayName?.split(' ')[0] || 'Akun'}
                </span>
                <span className="hidden text-[11px] font-semibold text-indigo-600 sm:inline dark:text-indigo-400">
                  · {tierLabel}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
                    <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {user.displayName || 'Pengguna myCertiCraft'}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      {user.email}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">Paket:</span>
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                        {tierLabel}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">Saldo Akun:</span>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                        {formatIdr(wallet?.balanceIdr ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/paket');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Crown className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Kelola Paket &amp; Add-On</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/dompet');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Saldo Akun &amp; Referral</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/brand-kit');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Palette className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Brand Kit Instansi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/tim');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Users className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Ruang Kerja Tim &amp; Domain</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/integrasi');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Integrasi WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/kreator');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <BarChart3 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Studio Kreator &amp; Pencairan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigate('/riwayat');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <History className="h-3.5 w-3.5 text-zinc-500" />
                      <span>Riwayat Terbit &amp; Portal</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onNavigate('/admin');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        <span>Panel Admin</span>
                      </button>
                    )}
                  </div>

                  <div className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={handleSignIn}
              title="Masuk dengan akun Google"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <LogIn className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="sm:hidden">{signingIn ? '...' : 'Masuk'}</span>
              <span className="hidden sm:inline">{signingIn ? 'Memuat...' : 'Masuk Google'}</span>
            </button>
          )}

          {rightSlot}

          <button
            type="button"
            onClick={() => setMobileNavOpen((o) => !o)}
            aria-label="Menu navigasi"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-100 sm:h-9 sm:w-9 lg:hidden dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileNavOpen && (
        <div className="border-t border-zinc-200 bg-white px-4 py-3 lg:hidden dark:border-zinc-800 dark:bg-zinc-950">
          <div className="grid grid-cols-2 gap-2">
            {[
              ...navItems,
              { path: '/brand-kit' as const, label: 'Brand Kit', icon: Palette },
              { path: '/tim' as const, label: 'Tim & Domain', icon: Users },
              { path: '/integrasi' as const, label: 'Integrasi WA', icon: MessageSquare },
              { path: '/kreator' as const, label: 'Studio Kreator', icon: BarChart3 },
            ].map((item) => {
              const Icon = item.icon;
              const active =
                item.path === '/' ? currentPath === '/' : currentPath.startsWith(item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigate(item.path);
                  }}
                  className={`flex h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 sm:hidden dark:border-zinc-800">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
            <PWAInstallButton />
          </div>
        </div>
      )}
    </header>
  );
}
