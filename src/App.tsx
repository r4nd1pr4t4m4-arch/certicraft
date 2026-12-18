import { useCallback, useEffect, useState } from 'react';
import { useUiStore } from '@/src/store/useThemeStore';
import { DashboardPage } from '@/src/components/dashboard/DashboardPage';
import { EditorPage } from '@/src/components/editor/EditorPage';
import { ToastContainer } from '@/src/components/ui/ToastContainer';

function parseRouteFromLocation(): { page: 'dashboard' } | { page: 'editor'; templateId: string } {
  const path = window.location.pathname;
  const match = /^\/editor\/([^/]+)\/?$/.exec(path);
  if (match && match[1]) {
    return { page: 'editor', templateId: decodeURIComponent(match[1]) };
  }
  return { page: 'dashboard' };
}

export default function App() {
  const initTheme = useUiStore((s) => s.initTheme);
  const [route, setRoute] = useState(parseRouteFromLocation);

  useEffect(() => {
    initTheme();
    const onPopState = () => setRoute(parseRouteFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initTheme]);

  const navigateToEditor = useCallback((templateId: string) => {
    const nextUrl = `/editor/${encodeURIComponent(templateId)}`;
    window.history.pushState({}, '', nextUrl);
    setRoute({ page: 'editor', templateId });
  }, []);

  const navigateToDashboard = useCallback(() => {
    window.history.pushState({}, '', '/');
    setRoute({ page: 'dashboard' });
  }, []);

  return (
    <>
      {route.page === 'editor' ? (
        <EditorPage
          templateId={route.templateId}
          onBackDashboard={navigateToDashboard}
        />
      ) : (
        <DashboardPage onOpenEditor={navigateToEditor} />
      )}
      <ToastContainer />
    </>
  );
}
