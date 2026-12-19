import { useCallback, useEffect, useState } from 'react';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { DashboardPage } from '@/src/components/dashboard/DashboardPage';
import { EditorPage } from '@/src/components/editor/EditorPage';
import { PricingPage } from '@/src/components/billing/PricingPage';
import { WalletReferralPage } from '@/src/components/billing/WalletReferralPage';
import { IssuanceHistoryPage } from '@/src/components/issuance/IssuanceHistoryPage';
import { AdminPage } from '@/src/components/admin/AdminPage';
import { VerifyCertificatePage } from '@/src/components/public/VerifyCertificatePage';
import { PublicPortalPage } from '@/src/components/public/PublicPortalPage';
import { LegalPages } from '@/src/components/legal/LegalPages';
import { PublicGalleryPage } from '@/src/components/gallery/PublicGalleryPage';
import { ToastContainer } from '@/src/components/ui/ToastContainer';
import { OfflineIndicator } from '@/src/components/pwa/OfflineIndicator';

type AppRoute =
  | { page: 'dashboard' }
  | { page: 'gallery' }
  | { page: 'editor'; templateId: string }
  | { page: 'pricing' }
  | { page: 'wallet' }
  | { page: 'history' }
  | { page: 'admin' }
  | { page: 'verify'; code: string }
  | { page: 'portal'; slug: string }
  | { page: 'terms' }
  | { page: 'privacy' }
  | { page: 'security' };

function parseRouteFromLocation(): AppRoute {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  const editorMatch = /^\/editor\/([^/]+)$/.exec(path);
  if (editorMatch?.[1]) {
    return { page: 'editor', templateId: decodeURIComponent(editorMatch[1]) };
  }

  const verifyMatch = /^\/verify\/([^/]+)$/.exec(path);
  if (verifyMatch?.[1]) {
    return { page: 'verify', code: decodeURIComponent(verifyMatch[1]) };
  }

  const portalMatch = /^\/portal\/([^/]+)$/.exec(path);
  if (portalMatch?.[1]) {
    return { page: 'portal', slug: decodeURIComponent(portalMatch[1]) };
  }

  if (path === '/galeri') return { page: 'gallery' };
  if (path === '/paket') return { page: 'pricing' };
  if (path === '/dompet') return { page: 'wallet' };
  if (path === '/riwayat') return { page: 'history' };
  if (path === '/admin') return { page: 'admin' };
  if (path === '/terms') return { page: 'terms' };
  if (path === '/privacy') return { page: 'privacy' };
  if (path === '/security') return { page: 'security' };

  return { page: 'dashboard' };
}

export default function App() {
  const initTheme = useUiStore((s) => s.initTheme);
  const initAuthAndConfig = useAccountStore((s) => s.initAuthAndConfig);
  const [route, setRoute] = useState<AppRoute>(parseRouteFromLocation);

  useEffect(() => {
    initTheme();
    const unsubAuth = initAuthAndConfig();
    const onPopState = () => setRoute(parseRouteFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      unsubAuth();
    };
  }, [initTheme, initAuthAndConfig]);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(parseRouteFromLocation());
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const navigateToEditor = useCallback(
    (templateId: string) => {
      navigate(`/editor/${encodeURIComponent(templateId)}`);
    },
    [navigate]
  );

  const navigateToDashboard = useCallback(() => {
    navigate('/');
  }, [navigate]);

  return (
    <ErrorBoundary>
      {route.page === 'editor' ? (
        <EditorPage
          templateId={route.templateId}
          onBackDashboard={navigateToDashboard}
          onNavigate={navigate}
        />
      ) : route.page === 'gallery' ? (
        <PublicGalleryPage onOpenEditor={navigateToEditor} onNavigate={navigate} />
      ) : route.page === 'pricing' ? (
        <PricingPage onNavigate={navigate} />
      ) : route.page === 'wallet' ? (
        <WalletReferralPage onNavigate={navigate} />
      ) : route.page === 'history' ? (
        <IssuanceHistoryPage onNavigate={navigate} />
      ) : route.page === 'admin' ? (
        <AdminPage onNavigate={navigate} />
      ) : route.page === 'verify' ? (
        <VerifyCertificatePage code={route.code} onNavigate={navigate} />
      ) : route.page === 'portal' ? (
        <PublicPortalPage slug={route.slug} onNavigate={navigate} />
      ) : route.page === 'terms' || route.page === 'privacy' || route.page === 'security' ? (
        <LegalPages kind={route.page} onNavigate={navigate} />
      ) : (
        <DashboardPage onOpenEditor={navigateToEditor} onNavigate={navigate} />
      )}
      <ToastContainer />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
