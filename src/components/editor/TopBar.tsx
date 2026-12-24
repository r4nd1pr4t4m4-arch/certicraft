import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import {
  ArrowLeft,
  Undo2,
  Redo2,
  Sun,
  Moon,
  PackageOpen,
  Palette,
  Database,
  Download,
  Check,
  Globe,
  Lock,
  History,
} from 'lucide-react';
import { useEditorStore, type EditorTab } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { buildCertpackBlob } from '@/src/lib/export/certpack';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { getTemplateKind } from '@/src/types/template';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { PublishPublicTemplateModal } from '@/src/components/gallery/PublishPublicTemplateModal';
import { TemplateVersionModal } from './TemplateVersionModal';

interface TopBarProps {
  onBackDashboard: () => void;
  onNavigate?: (path: string) => void;
}

export function TopBar({ onBackDashboard, onNavigate }: TopBarProps) {
  const template = useEditorStore((s) => s.template);
  const activeTab = useEditorStore((s) => s.activeTab);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const updateTemplateName = useEditorStore((s) => s.updateTemplateName);
  const isSaving = useEditorStore((s) => s.isSaving);
  const persistNow = useEditorStore((s) => s.persistNow);
  const undoTemplate = useEditorStore((s) => s.undoTemplate);
  const redoTemplate = useEditorStore((s) => s.redoTemplate);

  const mode = useSessionStore((s) => s.mode);
  const bulkRowCount = useSessionStore((s) => s.bulkRows.length);
  const flushSessionSave = useSessionStore((s) => s.flushSessionSave);

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toast = useUiStore((s) => s.toast);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [exportingPack, setExportingPack] = useState(false);
  const [navigatingBack, setNavigatingBack] = useState(false);
  const [openingPublish, setOpeningPublish] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);

  const committedRef = useRef(false);

  const pastCount = useStore(useEditorStore.temporal, (s) => s.pastStates.length);
  const futureCount = useStore(useEditorStore.temporal, (s) => s.futureStates.length);

  const handleUndo = useCallback(() => {
    if (undoTemplate()) {
      toast('Perubahan diurungkan (Undo).', 'info');
    }
  }, [toast, undoTemplate]);

  const handleRedo = useCallback(() => {
    if (redoTemplate()) {
      toast('Perubahan diulangi (Redo).', 'info');
    }
  }, [redoTemplate, toast]);

  // Pintasan keyboard global Undo/Redo (aktif di semua tab editor: Desain, Data, Ekspor)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        useEditorStore.getState().richTextSheetElementId ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleStartEditTitle = () => {
    if (!template) return;
    committedRef.current = false;
    setTitleDraft(template.name);
    setEditingTitle(true);
  };

  const handleCommitTitle = () => {
    if (committedRef.current) return;
    committedRef.current = true;
    const trimmed = titleDraft.trim().slice(0, 120);
    if (trimmed && trimmed !== template?.name) {
      updateTemplateName(trimmed);
    }
    setEditingTitle(false);
  };

  const handleCancelEditTitle = () => {
    committedRef.current = true;
    setEditingTitle(false);
  };

  const handleBack = async () => {
    if (navigatingBack) return;
    setNavigatingBack(true);
    try {
      await Promise.all([persistNow(), flushSessionSave()]);
    } catch {
      // Tetap lanjutkan navigasi kembali meskipun flush lokal gagal
    } finally {
      setNavigatingBack(false);
      onBackDashboard();
    }
  };

  const handleOpenPublish = async () => {
    if (!template || openingPublish) return;
    if (getTemplateKind(template) !== 'certificate') {
      toast('Hanya template sertifikat yang dapat dibagikan ke Galeri Publik.', 'info');
      return;
    }
    setOpeningPublish(true);
    try {
      await persistNow();
      setPublishOpen(true);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menyiapkan pratinjau publikasi galeri.',
        'error'
      );
    } finally {
      setOpeningPublish(false);
    }
  };

  const handleExportCertpack = async () => {
    if (!template || exportingPack) return;
    setExportingPack(true);
    try {
      await persistNow();
      const { blob, filename } = await buildCertpackBlob(template.id);
      triggerBlobDownload(blob, filename);
      toast(`Paket ${filename} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengekspor .certpack', 'error');
    } finally {
      setExportingPack(false);
    }
  };

  const activeVarCount = template ? getActiveVariableKeys(template).size : 0;
  const readySheetCount = mode === 'bulk' ? bulkRowCount : 1;

  const tabs: Array<{ id: EditorTab; label: string; short: string; icon: typeof Palette }> = [
    { id: 'design', label: '1. Desain', short: '1. Desain', icon: Palette },
    {
      id: 'data',
      label:
        mode === 'bulk' && bulkRowCount > 0
          ? `2. Data (${bulkRowCount})`
          : activeVarCount > 0
            ? `2. Data (${activeVarCount} var)`
            : '2. Isi Data',
      short:
        mode === 'bulk' && bulkRowCount > 0
          ? `2. Data (${bulkRowCount})`
          : '2. Data',
      icon: Database,
    },
    {
      id: 'export',
      label: readySheetCount > 1 ? `3. Ekspor (${readySheetCount})` : '3. Ekspor',
      short: readySheetCount > 1 ? `3. Ekspor (${readySheetCount})` : '3. Ekspor',
      icon: Download,
    },
  ];

  return (
    <header className="z-30 shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      {/* Row 1 (Primary bar on mobile & full 3-zone bar on lg+ desktop) */}
      <div className="flex h-12 items-center justify-between gap-2 px-2.5 sm:px-4 lg:h-14 lg:gap-3">
        {/* Left: Back + BrandMark + Editable Title + Desktop Undo/Redo */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:flex-initial">
          <button
            type="button"
            disabled={navigatingBack}
            onClick={handleBack}
            title="Kembali ke Studio myCertiCraft"
            aria-label="Kembali ke Studio"
            className="group flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
            <BrandLogo variant="mark" size="sm" className="hidden sm:inline-flex" />
          </button>

          <div className="min-w-0 flex-1 lg:max-w-[230px] lg:flex-initial">
            {editingTitle ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  maxLength={120}
                  aria-label="Nama template"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={handleCommitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCommitTitle();
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      handleCancelEditTitle();
                    }
                  }}
                  className="h-8 w-full min-w-0 rounded-md border border-indigo-500 bg-white px-2 text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleCommitTitle}
                  aria-label="Simpan nama template"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartEditTitle}
                title="Klik untuk mengganti nama template"
                className="block max-w-full truncate rounded-md px-1.5 py-1 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                {template?.name || 'Memuat...'}
              </button>
            )}
          </div>

          <div className="hidden h-5 w-px bg-zinc-200 lg:block dark:bg-zinc-800" />

          {/* Desktop Undo/Redo */}
          <div className="hidden items-center gap-0.5 lg:flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={pastCount === 0}
              title={pastCount > 0 ? `Urungkan (Ctrl+Z) · ${pastCount} langkah` : 'Urungkan (Ctrl+Z)'}
              aria-label="Urungkan"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={futureCount === 0}
              title={futureCount > 0 ? `Ulangi (Ctrl+Y) · ${futureCount} langkah` : 'Ulangi (Ctrl+Y)'}
              aria-label="Ulangi"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <span className="hidden whitespace-nowrap text-[11px] text-zinc-400 xl:inline">
            {isSaving ? 'Menyimpan...' : 'Tersimpan lokal'}
          </span>
        </div>

        {/* Center: Desktop 3 Main Tabs */}
        <nav
          aria-label="Tahap Editor"
          className="hidden items-center gap-1 rounded-lg bg-zinc-100 p-1 lg:flex dark:bg-zinc-900"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold tabular-nums transition-colors ${
                  active
                    ? 'bg-white text-indigo-700 shadow-sm dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Mobile Undo/Redo + Theme + Version + Gallery + Export .certpack */}
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center gap-0.5 lg:hidden">
            <button
              type="button"
              onClick={handleUndo}
              disabled={pastCount === 0}
              title="Urungkan"
              aria-label="Urungkan"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={futureCount === 0}
              title="Ulangi"
              aria-label="Ulangi"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
            aria-label={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 sm:h-9 sm:w-9 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            disabled={!template}
            onClick={() => setVersionOpen(true)}
            title="Riwayat Versi & Snapshot Template"
            aria-label="Riwayat Versi Template"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Versi</span>
          </button>

          <button
            type="button"
            disabled={!template || openingPublish}
            onClick={handleOpenPublish}
            title={
              template?.isRemixLocked
                ? 'Template dari Galeri Publik (Proteksi Remix aktif)'
                : 'Bagikan template ke Galeri Publik & dapatkan komisi'
            }
            aria-label="Bagikan ke Galeri Publik"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 sm:h-9 sm:px-3 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
          >
            {template?.isRemixLocked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Globe className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">
              {openingPublish ? 'Menyiapkan...' : 'Galeri'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCertpack}
            disabled={exportingPack || !template}
            title="Ekspor template lengkap ke file .certpack"
            aria-label="Ekspor paket .certpack"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <PackageOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {exportingPack ? 'Mengemas...' : '.certpack'}
            </span>
          </button>
        </div>
      </div>

      {/* Row 2 (Mobile & Tablet < lg only): Full-width 3-step segmented tabs, zero horizontal overflow */}
      <div className="border-t border-zinc-100 px-2.5 py-1.5 lg:hidden dark:border-zinc-900">
        <nav
          aria-label="Tahap Editor Mobile"
          className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold tabular-nums transition-colors sm:text-xs ${
                  active
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.short}</span>
              </button>
            );
          })}
        </nav>
      </div>
      <PublishPublicTemplateModal
        template={publishOpen ? template : null}
        onClose={() => setPublishOpen(false)}
        onNavigatePricing={() => {
          setPublishOpen(false);
          onNavigate?.('/paket');
        }}
      />
      <TemplateVersionModal open={versionOpen} onClose={() => setVersionOpen(false)} />
    </header>
  );
}
