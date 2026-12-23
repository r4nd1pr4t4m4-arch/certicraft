import { useEffect, useRef, useState } from 'react';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useEditorStore, type EditorTab } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  buildCertificateEditorRoute,
  type AppNavigate,
  type CertificateEditorTab,
} from '@/src/lib/routing/app-routes';
import { TopBar } from './TopBar';
import { DesignTab } from './design/DesignTab';
import { DataTab } from './data/DataTab';
import { ExportTab } from './export/ExportTab';

interface EditorPageProps {
  templateId: string;
  routeTab: CertificateEditorTab;
  onBackDashboard: () => void;
  onNavigate: AppNavigate;
}

export function EditorPage({
  templateId,
  routeTab,
  onBackDashboard,
  onNavigate,
}: EditorPageProps) {
  const { template, activeTab, loadTemplate, setActiveTab } = useEditorStore();
  const { loadSession } = useSessionStore();
  const { toast } = useUiStore();
  const [status, setStatus] = useState<'loading' | 'ready' | 'not-found'>('loading');

  const routeTabRef = useRef<CertificateEditorTab>(routeTab);
  routeTabRef.current = routeTab;

  const prevRouteTabRef = useRef<CertificateEditorTab>(routeTab);
  const prevStoreTabRef = useRef<EditorTab>(routeTab);

  useEffect(() => {
    let active = true;
    const initialTab = routeTabRef.current;
    prevRouteTabRef.current = initialTab;
    prevStoreTabRef.current = initialTab;
    setStatus('loading');
    Promise.all([loadTemplate(templateId, initialTab), loadSession(templateId)]).then(([tpl]) => {
      if (!active) return;
      setStatus(tpl ? 'ready' : 'not-found');
      if (tpl) {
        const restored = useSessionStore.getState();
        if (restored.mode === 'bulk' && restored.bulkRows.length > 0) {
          toast(
            `Sesi Excel (${restored.bulkRows.length} peserta) dipulihkan otomatis dari browser.`,
            'info'
          );
        }
      }
    });
    return () => {
      active = false;
      void useEditorStore.getState().persistNow();
      void useSessionStore.getState().flushSessionSave();
    };
  }, [templateId, loadTemplate, loadSession, toast]);

  // Two-way sync between URL routeTab (browser Back/Forward) and Zustand activeTab (TopBar / DataTab / ExportTab clicks)
  useEffect(() => {
    if (status !== 'ready') return;

    if (routeTab !== prevRouteTabRef.current) {
      prevRouteTabRef.current = routeTab;
      prevStoreTabRef.current = routeTab;
      if (activeTab !== routeTab) {
        setActiveTab(routeTab);
      }
      return;
    }

    if (activeTab !== prevStoreTabRef.current) {
      prevStoreTabRef.current = activeTab;
      prevRouteTabRef.current = activeTab;
      onNavigate(buildCertificateEditorRoute(templateId, activeTab), {
        preserveScroll: true,
      });
    }
  }, [status, routeTab, activeTab, templateId, setActiveTab, onNavigate]);

  if (status === 'loading') {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-[#F6F6F4] text-zinc-600 dark:bg-[#0D1015] dark:text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <span className="text-sm font-medium">Memuat studio template...</span>
      </div>
    );
  }

  if (status === 'not-found' || !template) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
          Template Tidak Ditemukan
        </h1>
        <p className="max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
          Template dengan ID tersebut mungkin telah dihapus atau belum tersimpan di browser ini.
        </p>
        <button
          type="button"
          onClick={onBackDashboard}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Dashboard</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <TopBar onBackDashboard={onBackDashboard} onNavigate={onNavigate} />
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'design' && <DesignTab />}
        {activeTab === 'data' && <DataTab onNavigate={onNavigate} />}
        {activeTab === 'export' && <ExportTab onNavigate={onNavigate} />}
      </main>
    </div>
  );
}
