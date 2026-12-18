import { useState } from 'react';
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
} from 'lucide-react';
import { useEditorStore, type EditorTab } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { buildCertpackBlob } from '@/src/lib/export/certpack';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';

interface TopBarProps {
  onBackDashboard: () => void;
}

export function TopBar({ onBackDashboard }: TopBarProps) {
  const { template, activeTab, setActiveTab, updateTemplateName, isSaving, persistNow } =
    useEditorStore();
  const { mode, bulkRows } = useSessionStore();
  const { theme, toggleTheme, toast } = useUiStore();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [exportingPack, setExportingPack] = useState(false);

  const pastCount = useEditorStore.temporal.getState().pastStates.length;
  const futureCount = useEditorStore.temporal.getState().futureStates.length;

  const handleUndo = () => {
    if (useEditorStore.temporal.getState().pastStates.length > 0) {
      useEditorStore.temporal.getState().undo();
      toast('Perubahan diurungkan (Undo).', 'info');
    }
  };

  const handleRedo = () => {
    if (useEditorStore.temporal.getState().futureStates.length > 0) {
      useEditorStore.temporal.getState().redo();
      toast('Perubahan diulangi (Redo).', 'info');
    }
  };

  const handleStartEditTitle = () => {
    if (!template) return;
    setTitleDraft(template.name);
    setEditingTitle(true);
  };

  const handleCommitTitle = () => {
    if (titleDraft.trim()) {
      updateTemplateName(titleDraft.trim());
    }
    setEditingTitle(false);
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
  const readySheetCount = mode === 'bulk' ? bulkRows.length : 1;

  const tabs: Array<{ id: EditorTab; label: string; short: string; icon: typeof Palette }> = [
    { id: 'design', label: '1. Desain', short: 'Desain', icon: Palette },
    {
      id: 'data',
      label:
        mode === 'bulk' && bulkRows.length > 0
          ? `2. Data (${bulkRows.length})`
          : activeVarCount > 0
          ? `2. Data (${activeVarCount} var)`
          : '2. Isi Data',
      short: 'Data',
      icon: Database,
    },
    {
      id: 'export',
      label: readySheetCount > 1 ? `3. Ekspor (${readySheetCount})` : '3. Ekspor',
      short: 'Ekspor',
      icon: Download,
    },
  ];

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-3 sm:px-4 dark:border-zinc-800 dark:bg-zinc-950">
      {/* Left: Back + Editable Title + Undo/Redo */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={async () => {
            await persistNow();
            onBackDashboard();
          }}
          title="Kembali ke Dashboard"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0 max-w-[140px] sm:max-w-[230px]">
          {editingTitle ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleCommitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommitTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                className="h-8 w-full rounded-md border border-indigo-500 bg-white px-2 text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={handleCommitTitle}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white"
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

        <div className="hidden h-5 w-px bg-zinc-200 sm:block dark:bg-zinc-800" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={pastCount === 0}
            title="Urungkan (Ctrl+Z)"
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={futureCount === 0}
            title="Ulangi (Ctrl+Y)"
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>

        <span className="hidden text-[11px] text-zinc-400 xl:inline whitespace-nowrap">
          {isSaving ? 'Menyimpan...' : 'Tersimpan lokal'}
        </span>
      </div>

      {/* Center: 3 Main Tabs with inline tabular counts */}
      <nav
        aria-label="Tahap Editor"
        className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 sm:px-3 ${
                active
                  ? 'bg-white text-indigo-700 shadow-sm dark:bg-zinc-800 dark:text-indigo-300'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{tab.label}</span>
              <span className="md:hidden">{tab.short}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Dark Mode + Export .certpack */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={handleExportCertpack}
          disabled={exportingPack || !template}
          title="Ekspor template lengkap ke file .certpack"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <PackageOpen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {exportingPack ? 'Mengemas...' : '.certpack'}
          </span>
        </button>
      </div>
    </header>
  );
}
