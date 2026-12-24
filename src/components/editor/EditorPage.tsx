import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, ArrowLeft, AlertTriangle, RefreshCw, X } from 'lucide-react';
import { useEditorStore, type EditorTab } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import {
  buildCalendarEditorRoute,
  buildCertificateEditorRoute,
  buildPhotoEditorRoute,
  type AppNavigate,
  type CertificateEditorTab,
} from '@/src/lib/routing/app-routes';
import { getTemplateKind, type TemplateKind } from '@/src/types/template';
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

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'wrong-kind' | 'error';

export function EditorPage({
  templateId,
  routeTab,
  onBackDashboard,
  onNavigate,
}: EditorPageProps) {
  const template = useEditorStore((s) => s.template);
  const activeTab = useEditorStore((s) => s.activeTab);
  const loadTemplate = useEditorStore((s) => s.loadTemplate);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const loadSession = useSessionStore((s) => s.loadSession);
  const toast = useUiStore((s) => s.toast);
  const sessionError = useAccountStore((s) => s.sessionError);
  const clearSessionError = useAccountStore((s) => s.clearSessionError);

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [mismatchKind, setMismatchKind] = useState<TemplateKind | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const routeTabRef = useRef<CertificateEditorTab>(routeTab);
  routeTabRef.current = routeTab;

  const prevRouteTabRef = useRef<CertificateEditorTab>(routeTab);
  const prevStoreTabRef = useRef<EditorTab>(routeTab);

  const handleRetryLoad = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const initialTab = routeTabRef.current;
    prevRouteTabRef.current = initialTab;
    prevStoreTabRef.current = initialTab;
    setStatus('loading');
    setLoadError(null);
    setMismatchKind(null);

    Promise.all([loadTemplate(templateId, initialTab), loadSession(templateId)])
      .then(([tpl]) => {
        if (!active) return;
        if (!tpl) {
          setStatus('not-found');
          return;
        }
        const kind = getTemplateKind(tpl);
        if (kind !== 'certificate') {
          setMismatchKind(kind);
          setStatus('wrong-kind');
          return;
        }
        setStatus('ready');
        const restored = useSessionStore.getState();
        if (restored.mode === 'bulk' && restored.bulkRows.length > 0) {
          toast(
            `Sesi Excel (${restored.bulkRows.length} peserta) dipulihkan otomatis dari browser.`,
            'info'
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat data template dari penyimpanan lokal browser.'
        );
        setStatus('error');
      });

    return () => {
      active = false;
      void useEditorStore.getState().persistNow();
      void useSessionStore.getState().flushSessionSave();
    };
  }, [templateId, retryTick, loadTemplate, loadSession, toast]);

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

  if (status === 'error') {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
          Gagal Memuat Template
        </h1>
        <p className="max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          {loadError || 'Terjadi kendala saat membaca penyimpanan lokal browser.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleRetryLoad}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Coba Muat Ulang</span>
          </button>
          <button
            type="button"
            onClick={onBackDashboard}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Studio</span>
          </button>
        </div>
      </div>
    );
  }

  if (status === 'wrong-kind' && mismatchKind) {
    const targetRoute =
      mismatchKind === 'calendar'
        ? buildCalendarEditorRoute(templateId)
        : buildPhotoEditorRoute(templateId);
    const kindLabel = mismatchKind === 'calendar' ? 'Kalender Cetak' : 'Layout Cetak Foto';
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
          Jenis Proyek Berbeda
        </h1>
        <p className="max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          Proyek ini berjenis <span className="font-semibold text-zinc-800 dark:text-zinc-200">{kindLabel}</span> dan tidak dapat dibuka di Editor Sertifikat.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(targetRoute)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <span>Buka di Editor {kindLabel}</span>
          </button>
          <button
            type="button"
            onClick={onBackDashboard}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Studio</span>
          </button>
        </div>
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
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Studio</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <TopBar onBackDashboard={onBackDashboard} onNavigate={onNavigate} />
      {sessionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:px-4 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate sm:whitespace-normal">
              {sessionError} Perubahan desain tetap tersimpan otomatis di browser lokal.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/studio')}
              className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-amber-700"
            >
              Pulihkan Sesi
            </button>
            <button
              type="button"
              onClick={clearSessionError}
              aria-label="Tutup peringatan sesi"
              className="flex h-7 w-7 items-center justify-center rounded-md text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'design' && <DesignTab />}
        {activeTab === 'data' && <DataTab onNavigate={onNavigate} />}
        {activeTab === 'export' && <ExportTab onNavigate={onNavigate} />}
      </main>
    </div>
  );
}
