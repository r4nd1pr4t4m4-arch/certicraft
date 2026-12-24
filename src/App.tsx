import { useCallback, useEffect, useState } from 'react';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { HomePage } from '@/src/components/home/HomePage';
import { DashboardPage } from '@/src/components/dashboard/DashboardPage';
import { EditorPage } from '@/src/components/editor/EditorPage';
import { CalendarEditorPage } from '@/src/components/tools/CalendarEditorPage';
import { PhotoLayoutEditorPage } from '@/src/components/tools/PhotoLayoutEditorPage';
import { PrintCalculatorPage } from '@/src/components/print-calculator/PrintCalculatorPage';
import { ToolAuthGate } from '@/src/components/tools/ToolAuthGate';
import { PricingPage } from '@/src/components/billing/PricingPage';
import { WalletReferralPage } from '@/src/components/billing/WalletReferralPage';
import { IssuanceHistoryPage } from '@/src/components/issuance/IssuanceHistoryPage';
import { AdminPage } from '@/src/components/admin/AdminPage';
import { VerifyCertificatePage } from '@/src/components/public/VerifyCertificatePage';
import { PublicPortalPage } from '@/src/components/public/PublicPortalPage';
import { LegalPages } from '@/src/components/legal/LegalPages';
import { PublicGalleryPage } from '@/src/components/gallery/PublicGalleryPage';
import { PaymentResultPage } from '@/src/components/billing/PaymentResultPage';
import { BrandKitPage } from '@/src/components/brand/BrandKitPage';
import { TeamWorkspacePage } from '@/src/components/workspace/TeamWorkspacePage';
import { CreatorAnalyticsPage } from '@/src/components/gallery/CreatorAnalyticsPage';
import { IntegrationsPage } from '@/src/components/integrations/IntegrationsPage';
import { ToastContainer } from '@/src/components/ui/ToastContainer';
import { OfflineIndicator } from '@/src/components/pwa/OfflineIndicator';
import {
  buildCertificateEditorRoute,
  getRouteDocumentTitle,
  parseAppRoute,
  type AppRoute,
  type NavigateOptions,
} from '@/src/lib/routing/app-routes';

function parseRouteFromLocation(): AppRoute {
  return parseAppRoute(window.location.pathname);
}

export default function App() {
  const initTheme = useUiStore((s) => s.initTheme);
  const initAuthAndConfig = useAccountStore((s) => s.initAuthAndConfig);
  const syncPendingReferralFromUrl = useAccountStore((s) => s.syncPendingReferralFromUrl);
  const [route, setRoute] = useState<AppRoute>(parseRouteFromLocation);

  useEffect(() => {
    initTheme();
    const unsubAuth = initAuthAndConfig();
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
      void syncPendingReferralFromUrl();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      unsubAuth();
    };
  }, [initTheme, initAuthAndConfig, syncPendingReferralFromUrl]);

  // Synchronize dynamic document title and silently canonicalize bare/invalid sub-paths via replaceState
  useEffect(() => {
    document.title = getRouteDocumentTitle(route);
    if ('shouldCanonicalize' in route && route.shouldCanonicalize) {
      const target = `${route.canonicalPath}${window.location.search}`;
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== target) {
        window.history.replaceState({}, '', target);
      }
    }
  }, [route]);

  const navigate = useCallback(
    (path: string, options?: NavigateOptions) => {
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== path) {
        if (options?.replace) {
          window.history.replaceState({}, '', path);
        } else {
          window.history.pushState({}, '', path);
        }
      }
      setRoute(parseRouteFromLocation());
      void syncPendingReferralFromUrl();
      if (!options?.preserveScroll) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [syncPendingReferralFromUrl]
  );

  const navigateToEditor = useCallback(
    (templateId: string) => {
      navigate(buildCertificateEditorRoute(templateId, 'design'));
    },
    [navigate]
  );

  const navigateToDashboard = useCallback(() => {
    navigate('/studio');
  }, [navigate]);

  return (
    <ErrorBoundary>
      {route.page === 'editor' ? (
        <EditorPage
          templateId={route.templateId}
          routeTab={route.tab}
          onBackDashboard={navigateToDashboard}
          onNavigate={navigate}
        />
      ) : route.page === 'calendar_editor' ? (
        <ToolAuthGate kind="calendar" onBackDashboard={navigateToDashboard}>
          <CalendarEditorPage
            templateId={route.templateId}
            routeTab={route.tab}
            onBackDashboard={navigateToDashboard}
            onNavigate={navigate}
          />
        </ToolAuthGate>
      ) : route.page === 'photo_editor' ? (
        <ToolAuthGate kind="photo_layout" onBackDashboard={navigateToDashboard}>
          <PhotoLayoutEditorPage
            templateId={route.templateId}
            routeTab={route.tab}
            onBackDashboard={navigateToDashboard}
            onNavigate={navigate}
          />
        </ToolAuthGate>
      ) : route.page === 'print_calculator' ? (
        <ToolAuthGate kind="print_calculator" onBackDashboard={navigateToDashboard}>
          <PrintCalculatorPage
            routeTab={route.tab}
            routeSettingsSection={route.settingsSection}
            onNavigate={navigate}
          />
        </ToolAuthGate>
      ) : route.page === 'gallery' ? (
        <PublicGalleryPage onOpenEditor={navigateToEditor} onNavigate={navigate} />
      ) : route.page === 'creator' ? (
        <CreatorAnalyticsPage onNavigate={navigate} />
      ) : route.page === 'brand_kit' ? (
        <BrandKitPage onNavigate={navigate} />
      ) : route.page === 'team' ? (
        <TeamWorkspacePage onNavigate={navigate} />
      ) : route.page === 'integrations' ? (
        <IntegrationsPage onNavigate={navigate} />
      ) : route.page === 'pricing' ? (
        <PricingPage onNavigate={navigate} />
      ) : route.page === 'wallet' ? (
        <WalletReferralPage onNavigate={navigate} />
      ) : route.page === 'history' ? (
        <IssuanceHistoryPage onNavigate={navigate} />
      ) : route.page === 'admin' ? (
        <AdminPage routeTab={route.tab} onNavigate={navigate} />
      ) : route.page === 'verify' ? (
        <VerifyCertificatePage code={route.code} onNavigate={navigate} />
      ) : route.page === 'portal' ? (
        <PublicPortalPage slug={route.slug} onNavigate={navigate} />
      ) : route.page === 'payment_success' ? (
        <PaymentResultPage status="success" onNavigate={navigate} />
      ) : route.page === 'payment_failed' ? (
        <PaymentResultPage status="failed" onNavigate={navigate} />
      ) : route.page === 'terms' || route.page === 'privacy' || route.page === 'security' ? (
        <LegalPages kind={route.page} onNavigate={navigate} />
      ) : route.page === 'dashboard' ? (
        <DashboardPage onOpenEditor={navigateToEditor} onNavigate={navigate} />
      ) : (
        <HomePage onNavigate={navigate} />
      )}
      <ToastContainer />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
