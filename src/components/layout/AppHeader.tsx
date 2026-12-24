import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Loader2,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { PWAInstallButton } from '@/src/components/pwa/PWAInstallButton';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import { buildAdminRoute } from '@/src/lib/routing/app-routes';
import { evaluateRouteAccess, isSafeImageSrc } from '@/src/lib/auth/rbac';

export type NavDestination =
  | '/'
  | '/studio'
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

interface NavItemConfig {
  path: NavDestination;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tierHint?: string;
}

function isNavItemActive(itemPath: NavDestination, currentPath: string): boolean {
  if (itemPath === '/studio') {
    return (
      currentPath === '/studio' ||
      currentPath.startsWith('/editor') ||
      currentPath.startsWith('/kalender') ||
      currentPath.startsWith('/foto')
    );
  }
  return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}

export function AppHeader({ currentPath, onNavigate, rightSlot }: AppHeaderProps) {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toast = useUiStore((s) => s.toast);

  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const wallet = useAccountStore((s) => s.wallet);
  const subscription = useAccountStore((s) => s.subscription);
  const storeSigningIn = useAccountStore((s) => s.signingIn);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const signOutAccount = useAccountStore((s) => s.signOutAccount);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const headerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const tier = useMemo(() => getEffectiveTier(), [getEffectiveTier, subscription]);
  const tierLabel =
    tier === 'institution' ? 'Instansi' : tier === 'pro' ? 'Pro' : user ? 'Gratis' : 'Tamu';
  const canShowAdmin = Boolean(authReady && user && user.emailVerified && isAdmin);

  // Reset avatar error state whenever user photoURL changes
  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL]);

  // Close menus whenever navigation path changes (including browser Back/Forward)
  useEffect(() => {
    setMenuOpen(false);
    setMobileNavOpen(false);
  }, [currentPath]);

  // Close dropdown and mobile drawer on outside click, Escape key, or resize to desktop
  useEffect(() => {
    if (!menuOpen && !mobileNavOpen) return;

    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (mobileNavOpen && headerRef.current && !headerRef.current.contains(target)) {
        setMobileNavOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setMobileNavOpen(false);
      }
    };

    const onResize = () => {
      if (window.innerWidth >= 1024 && mobileNavOpen) {
        setMobileNavOpen(false);
      }
    };

    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen, mobileNavOpen]);

  const handleProtectedNavigate = useCallback(
    (rawPath: NavDestination) => {
      const targetPath = rawPath === '/admin' ? buildAdminRoute('payments') : rawPath;
      const access = evaluateRouteAccess(targetPath, {
        authReady,
        user,
        isAdmin: canShowAdmin,
        tier,
      });

      // Block unauthorized admin navigation directly even if triggered via DOM/console inspection
      if (
        !access.allowed &&
        (access.reason === 'admin_required' || access.reason === 'email_unverified')
      ) {
        setMenuOpen(false);
        setMobileNavOpen(false);
        toast(access.message || 'Akses ditolak.', 'error');
        return;
      }

      setMenuOpen(false);
      setMobileNavOpen(false);
      onNavigate(targetPath);
    },
    [authReady, user, canShowAdmin, tier, onNavigate, toast]
  );

  const handleSignIn = async () => {
    if (storeSigningIn) return;
    try {
      const signedInUser = await signInWithGoogle();
      if (signedInUser) {
        setMobileNavOpen(false);
        toast('Berhasil masuk dengan akun Google.', 'success');
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal masuk dengan Google. Coba lagi.',
        'error'
      );
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      setMenuOpen(false);
      setMobileNavOpen(false);
      await signOutAccount();
      toast('Anda telah keluar dari akun.', 'info');
    } catch {
      toast('Gagal keluar dari akun. Coba lagi.', 'error');
    } finally {
      setSigningOut(false);
    }
  };

  // RBAC-consistent primary navigation: Guests see public-first tools; signed-in users see personal routes; verified admins see Admin
  const navItems: NavItemConfig[] = useMemo(() => {
    const base: NavItemConfig[] = [
      { path: '/studio', label: 'Studio', icon: LayoutGrid },
      { path: '/kalkulator-cetak', label: 'Kalkulator', icon: Calculator },
      { path: '/galeri', label: 'Galeri', icon: Globe },
      { path: '/paket', label: 'Paket', icon: Crown },
    ];
    if (user) {
      base.splice(3, 0, { path: '/riwayat', label: 'Riwayat', icon: History });
      base.push({ path: '/dompet', label: 'Dompet', icon: Wallet });
    }
    if (canShowAdmin) {
      base.push({ path: '/admin', label: 'Admin', icon: Shield });
    }
    return base;
  }, [user, canShowAdmin]);

  const mobileDrawerItems: NavItemConfig[] = useMemo(() => {
    if (!user) return navItems;
    return [
      ...navItems,
      {
        path: '/brand-kit',
        label: 'Brand Kit',
        icon: Palette,
        tierHint: tier === 'free' && !canShowAdmin ? 'Pro' : undefined,
      },
      {
        path: '/tim',
        label: 'Tim & Domain',
        icon: Users,
        tierHint: tier !== 'institution' && !canShowAdmin ? 'Instansi' : undefined,
      },
      {
        path: '/integrasi',
        label: 'WA & Email',
        icon: MessageSquare,
        tierHint: tier === 'free' && !canShowAdmin ? 'Pro' : undefined,
      },
      { path: '/kreator', label: 'Studio Kreator', icon: BarChart3 },
    ];
  }, [navItems, user, tier, canShowAdmin]);

  const safeAvatarUrl =
    !avatarFailed && isSafeImageSrc(user?.photoURL) ? user?.photoURL ?? null : null;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 border-b border-zinc-200/85 bg-white/90 backdrop-blur-md dark:border-zinc-800/90 dark:bg-[#0E1219]/90"
    >
      <div className="mx-auto flex h-15 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:gap-6 sm:px-6 lg:px-8">
        {/* Zone 1: Brand */}
        <button
          type="button"
          onClick={() => handleProtectedNavigate('/')}
          className="min-w-0 shrink-0 rounded-lg text-left"
          aria-label="Beranda myCertiCraft"
        >
          <span className="inline-flex sm:hidden">
            <BrandLogo size="sm" />
          </span>
          <span className="hidden sm:inline-flex">
            <BrandLogo size="md" />
          </span>
        </button>

        {/* Zone 2: Calm Single-Line Primary Navigation */}
        <nav aria-label="Navigasi utama" className="hidden h-full min-w-0 items-center gap-5 lg:flex xl:gap-7">
          {navItems.map((item) => {
            const active = isNavItemActive(item.path, currentPath);
            return (
              <button
                key={item.path}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => handleProtectedNavigate(item.path)}
                className={`relative inline-flex h-full items-center text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'font-semibold text-indigo-600 dark:text-indigo-400'
                    : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-indigo-600 dark:bg-indigo-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: PWA Install + Theme + Account + Optional Primary CTA */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden sm:flex">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
            className="hidden h-9 w-9 items-center justify-center rounded-xl border border-zinc-200/90 bg-white text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 sm:flex dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {!authReady ? (
            <div
              aria-hidden="true"
              className="h-10 w-24 animate-pulse rounded-xl border border-zinc-200/80 bg-zinc-100 sm:h-9 sm:w-28 dark:border-zinc-800 dark:bg-zinc-900"
            />
          ) : user ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-controls="account-dropdown-menu"
                onClick={() => {
                  setMobileNavOpen(false);
                  setMenuOpen((o) => !o);
                }}
                className="flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-2.5 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-50 sm:h-9 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {safeAvatarUrl ? (
                  <img
                    src={safeAvatarUrl}
                    alt={user.displayName || 'Akun'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-6 w-6 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-[100px] truncate text-[13px] sm:inline">
                  {user.displayName?.split(' ')[0] || 'Akun'}
                </span>
                <span className="hidden text-xs font-semibold text-indigo-600 sm:inline dark:text-indigo-400">
                  · {tierLabel}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-150 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {menuOpen && (
                <div
                  id="account-dropdown-menu"
                  role="menu"
                  aria-label="Menu akun"
                  className="animate-modal-enter absolute right-0 mt-2.5 max-h-[calc(100dvh-5rem)] w-68 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-zinc-200/90 bg-white p-2 shadow-xl shadow-zinc-950/8 dark:border-zinc-800 dark:bg-[#131720] dark:shadow-black/45"
                >
                  <div className="border-b border-zinc-200/80 px-3 py-3 dark:border-zinc-800">
                    <div className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                      {user.displayName || 'Pengguna myCertiCraft'}
                    </div>
                    <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {user.email}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs">
                      <span className="text-zinc-500 dark:text-zinc-400">Paket Aktif</span>
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                        {tierLabel}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="text-zinc-500 dark:text-zinc-400">Saldo Akun</span>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                        {formatIdr(wallet?.balanceIdr ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/paket')}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <Crown className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span className="truncate">Kelola Paket &amp; Add-On</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/dompet')}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <Wallet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="truncate">Saldo Akun &amp; Referral</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/brand-kit')}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Palette className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                        <span className="truncate">Brand Kit Instansi</span>
                      </span>
                      {tier === 'free' && !canShowAdmin && (
                        <span className="shrink-0 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          Pro
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/tim')}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Users className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                        <span className="truncate">Ruang Kerja Tim &amp; Domain</span>
                      </span>
                      {tier !== 'institution' && !canShowAdmin && (
                        <span className="shrink-0 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                          Instansi
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/integrasi')}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <MessageSquare className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="truncate">Integrasi WA &amp; Email</span>
                      </span>
                      {tier === 'free' && !canShowAdmin && (
                        <span className="shrink-0 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          Pro
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/kreator')}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <BarChart3 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="truncate">Studio Kreator &amp; Pencairan</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleProtectedNavigate('/riwayat')}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                    >
                      <History className="h-4 w-4 shrink-0 text-zinc-500" />
                      <span className="truncate">Riwayat Terbit &amp; Portal</span>
                    </button>
                    {canShowAdmin && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleProtectedNavigate('/admin')}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-semibold text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                      >
                        <Shield className="h-4 w-4 shrink-0" />
                        <span className="truncate">Panel Admin</span>
                      </button>
                    )}
                  </div>

                  <div className="mt-1.5 border-t border-zinc-200/80 pt-1.5 dark:border-zinc-800">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      {signingOut ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      ) : (
                        <LogOut className="h-4 w-4 shrink-0" />
                      )}
                      <span>{signingOut ? 'Keluar...' : 'Keluar'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={storeSigningIn}
              onClick={() => void handleSignIn()}
              title="Masuk dengan akun Google"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-3 text-[13px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap sm:h-9 sm:px-3.5 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              {storeSigningIn ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
              ) : (
                <LogIn className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              )}
              <span className="sm:hidden">{storeSigningIn ? '...' : 'Masuk'}</span>
              <span className="hidden sm:inline">
                {storeSigningIn ? 'Memuat...' : 'Masuk Google'}
              </span>
            </button>
          )}

          {rightSlot}

          <button
            type="button"
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => {
              setMenuOpen(false);
              setMobileNavOpen((o) => !o);
            }}
            aria-label={mobileNavOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-100 sm:h-9 sm:w-9 lg:hidden dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      {mobileNavOpen && (
        <div
          id="mobile-nav-drawer"
          className="animate-modal-enter max-h-[calc(100dvh-3.75rem)] overflow-y-auto overscroll-contain border-t border-zinc-200/85 bg-white px-4 py-4 shadow-lg shadow-zinc-950/8 lg:hidden dark:border-zinc-800 dark:bg-[#0E1219] dark:shadow-black/50"
        >
          <div className="grid grid-cols-2 gap-2.5">
            {mobileDrawerItems.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item.path, currentPath);
              return (
                <button
                  key={item.path}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleProtectedNavigate(item.path)}
                  className={`flex h-11 min-w-0 items-center justify-between gap-2 rounded-xl border px-3 text-[13px] font-medium transition-colors ${
                    active
                      ? 'border-indigo-600/80 bg-indigo-50 font-semibold text-indigo-700 dark:border-indigo-400/80 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200/85 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.tierHint && (
                    <span className="shrink-0 text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-400">
                      {item.tierHint}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!user && authReady && (
            <div className="mt-3 rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
              Masuk dengan akun Google untuk mengakses Riwayat Terbit, Saldo, Brand Kit, Gateway
              WA/Email, dan Ruang Kerja Tim.
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3.5 sm:hidden dark:border-zinc-800">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 px-3.5 text-[13px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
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
