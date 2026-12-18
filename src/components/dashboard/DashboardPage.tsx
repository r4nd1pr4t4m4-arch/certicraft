import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Upload,
  Sun,
  Moon,
  HardDrive,
  Search,
  RotateCcw,
  FileArchive,
  AlertTriangle,
} from 'lucide-react';
import type { PaperOrientation, PaperPreset, TemplateRecord } from '@/src/types/template';
import type { StorageUsageInfo } from '@/src/types/session';
import { storageRepo, formatBytes } from '@/src/lib/storage';
import { createStarterTemplates } from '@/src/lib/starters/starter-templates';
import { createPaperConfig, PAPER_PRESETS } from '@/src/lib/canvas/coordinate-math';
import { BUILT_IN_FRAMES, frameSvgToDataUrl } from '@/src/lib/frames/built-in-frames';
import {
  buildCertpackBlob,
  commitCertpackImport,
  inspectCertpackFile,
  type InspectedCertpack,
} from '@/src/lib/export/certpack';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { useUiStore } from '@/src/store/useThemeStore';
import { Modal } from '@/src/components/ui/Modal';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { createId } from '@/src/lib/utils/id';
import { TemplateCard } from './TemplateCard';

interface DashboardPageProps {
  onOpenEditor: (templateId: string) => void;
}

const STARTER_SEED_FLAG = 'certicraft_starters_seeded_v1';

export function DashboardPage({ onOpenEditor }: DashboardPageProps) {
  const { theme, toggleTheme, toast } = useUiStore();
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [pageFilter, setPageFilter] = useState<'all' | '1' | '2'>('all');
  const [storage, setStorage] = useState<StorageUsageInfo | null>(null);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TemplateRecord | null>(null);
  const [importConflict, setImportConflict] = useState<InspectedCertpack | null>(null);

  // Create form state
  const [newName, setNewName] = useState('Sertifikat Baru');
  const [newPreset, setNewPreset] = useState<PaperPreset>('a4');
  const [newOrientation, setNewOrientation] = useState<PaperOrientation>('landscape');
  const [customW, setCustomW] = useState(297);
  const [customH, setCustomH] = useState(210);
  const [selectedFrameId, setSelectedFrameId] = useState<string>('classic-gold');
  const [frameAccent, setFrameAccent] = useState<string>('#A67C37');
  const [twoPages, setTwoPages] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  const refreshData = useCallback(async () => {
    let list = await storageRepo.listTemplates();
    if (list.length === 0 && !localStorage.getItem(STARTER_SEED_FLAG)) {
      const starters = createStarterTemplates();
      for (const s of starters) {
        await storageRepo.saveTemplate(s);
      }
      localStorage.setItem(STARTER_SEED_FLAG, '1');
      list = await storageRepo.listTemplates();
    }
    setTemplates(list);
    const usage = await storageRepo.getStorageUsage();
    setStorage(usage);
    setLoading(false);
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const handleRestoreStarters = async () => {
    const starters = createStarterTemplates();
    for (const s of starters) {
      await storageRepo.saveTemplate({ ...s, updatedAt: new Date().toISOString() });
    }
    toast('2 template starter bawaan berhasil dipulihkan.', 'success');
    await refreshData();
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const paper = createPaperConfig(newPreset, newOrientation, customW, customH);
    const now = new Date().toISOString();
    const frameDef = BUILT_IN_FRAMES.find((f) => f.id === selectedFrameId);

    const page1Bg =
      selectedFrameId === 'blank'
        ? { type: 'color' as const, hex: '#FFFFFF' }
        : {
            type: 'frame' as const,
            frameId: selectedFrameId,
            accentColor: frameAccent,
            bgColor: frameDef?.defaultBg ?? '#FFFFFF',
          };

    const tpl: TemplateRecord = {
      id: createId(),
      schemaVersion: 1,
      userId: null,
      name: newName.trim() || 'Sertifikat Tanpa Judul',
      thumbnailAssetId: null,
      createdAt: now,
      updatedAt: now,
      paper,
      pages: [
        {
          id: createId(),
          index: 0,
          background: page1Bg,
          elements: [
            {
              id: createId(),
              name: 'Judul Utama',
              type: 'text',
              x: Math.round(paper.logicalWidth * 0.12),
              y: Math.round(paper.logicalHeight * 0.18),
              width: Math.round(paper.logicalWidth * 0.76),
              height: 68,
              rotation: 0,
              opacity: 1,
              locked: false,
              visible: true,
              fontFamily: 'Playfair Display',
              textAlign: 'center',
              lineHeight: 1.15,
              letterSpacing: 60,
              overflow: 'shrink',
              minFontSizePt: 6,
              runs: [{ text: 'SERTIFIKAT PENGHARGAAN', bold: true, color: '#0F172A', fontSize: 44 }],
            },
            {
              id: createId(),
              name: 'Nama Penerima',
              type: 'text',
              x: Math.round(paper.logicalWidth * 0.12),
              y: Math.round(paper.logicalHeight * 0.42),
              width: Math.round(paper.logicalWidth * 0.76),
              height: 76,
              rotation: 0,
              opacity: 1,
              locked: false,
              visible: true,
              fontFamily: 'Great Vibes',
              textAlign: 'center',
              lineHeight: 1.2,
              letterSpacing: 0,
              overflow: 'shrink',
              minFontSizePt: 6,
              runs: [{ text: '{{nama_peserta}}', color: '#0F172A', fontSize: 58 }],
            },
          ],
        },
        ...(twoPages
          ? [
              {
                id: createId(),
                index: 1 as const,
                background: { type: 'color' as const, hex: '#FFFFFF' },
                elements: [],
              },
            ]
          : []),
      ],
      variables: {
        nama_peserta: {
          key: 'nama_peserta',
          displayLabel: 'Nama Peserta',
          scope: 'recipient',
          required: true,
          type: 'text',
        },
      },
      exportSettings: {
        filenamePattern: 'Sertifikat_{{nama_peserta}}',
        defaultDpi: 300,
      },
    };

    await storageRepo.saveTemplate(tpl);
    setCreateOpen(false);
    toast('Template baru berhasil dibuat.', 'success');
    onOpenEditor(tpl.id);
  };

  const handleDuplicate = async (id: string) => {
    const dup = await storageRepo.duplicateTemplate(id);
    if (dup) {
      toast(`Template "${dup.name}" berhasil diduplikasi.`, 'success');
      await refreshData();
    }
  };

  const handleExportPack = async (id: string) => {
    try {
      const { blob, filename } = await buildCertpackBlob(id);
      triggerBlobDownload(blob, filename);
      toast(`Paket ${filename} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengekspor .certpack', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await storageRepo.deleteTemplate(deleteTarget.id);
    toast(`Template "${deleteTarget.name}" telah dihapus.`, 'info');
    setDeleteTarget(null);
    await refreshData();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const inspected = await inspectCertpackFile(file);
      if (inspected.existingTemplate) {
        setImportConflict(inspected);
      } else {
        const saved = await commitCertpackImport(inspected, 'overwrite');
        toast(`Template "${saved.name}" berhasil diimpor.`, 'success');
        await refreshData();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membaca file .certpack', 'error');
    }
  };

  const handleResolveConflict = async (strategy: 'copy' | 'overwrite') => {
    if (!importConflict) return;
    try {
      const saved = await commitCertpackImport(importConflict, strategy);
      toast(
        strategy === 'overwrite'
          ? `Template "${saved.name}" telah ditimpa dengan versi impor.`
          : `Salinan baru "${saved.name}" berhasil diimpor.`,
        'success'
      );
      setImportConflict(null);
      await refreshData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengimpor .certpack', 'error');
    }
  };

  const countOnePage = templates.filter((t) => t.pages.length === 1).length;
  const countTwoPages = templates.filter((t) => t.pages.length >= 2).length;

  const filtered = templates.filter((t) => {
    const matchesQuery = t.name.toLowerCase().includes(query.trim().toLowerCase());
    if (!matchesQuery) return false;
    if (pageFilter === '1') return t.pages.length === 1;
    if (pageFilter === '2') return t.pages.length >= 2;
    return true;
  });

  const usedPercent =
    storage && storage.quotaBytes
      ? Math.min(100, (storage.usedBytes / storage.quotaBytes) * 100)
      : 0;

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      {/* Top Bar — 3 Zones */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="mx-auto flex h-15 max-w-7xl items-center justify-between gap-3 px-3.5 sm:h-16 sm:gap-8 sm:px-6 lg:px-8">
          <BrandLogo size="md" />

          <div className="hidden items-center gap-6 text-sm text-zinc-600 md:flex dark:text-zinc-400">
            <span className="font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap shrink-0">
              Daftar Template
            </span>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              Impor .certpack
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex items-center gap-1.5 transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 md:hidden dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Buat Baru</span>
            </button>
          </div>
        </div>
      </header>

      <input
        ref={importInputRef}
        type="file"
        accept=".certpack,.zip"
        onChange={handleImportFile}
        className="hidden"
      />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Studio Header & Local Storage Indicator */}
        <section className="flex flex-col gap-6 border-b border-zinc-200 pb-6 lg:flex-row lg:items-end lg:justify-between dark:border-zinc-800">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-100 [text-wrap:balance]">
              Studio Template Sertifikat &amp; Piagam
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Desain satu kali, cetak satuan atau ratusan lembar massal dari Excel dengan hasil PDF
              duplex dan PNG resolusi tinggi langsung di browser Anda — tanpa login dan tanpa watermark.
            </p>
          </div>

          {/* Storage Usage Meter (IndexedDB) */}
          <div className="w-full rounded-xl border border-zinc-200 bg-white p-4 lg:w-80 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
                <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                Penyimpanan Lokal (IndexedDB)
              </span>
              <span className="font-mono font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
                {storage ? formatBytes(storage.usedBytes) : '—'}
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${Math.max(2, usedPercent)}%` }}
              />
            </div>
            {storage && (
              <p className="mt-2 flex flex-wrap gap-x-2 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                <span>Aset {formatBytes(storage.breakdown.assetsBytes)}</span>
                <span>·</span>
                <span>Font {formatBytes(storage.breakdown.fontsBytes)}</span>
                <span>·</span>
                <span>Sesi {formatBytes(storage.breakdown.sessionsBytes)}</span>
              </p>
            )}
          </div>
        </section>

        {/* Toolbar: Search + Page Filter + Quick Import */}
        <section className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama template..."
                className="h-10 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div
              role="group"
              aria-label="Filter jumlah halaman"
              className="grid h-10 w-full grid-cols-3 items-center rounded-lg border border-zinc-200 bg-zinc-100/80 p-1 sm:inline-flex sm:w-auto dark:border-zinc-800 dark:bg-zinc-900"
            >
              {(
                [
                  { id: 'all', label: 'Semua', count: templates.length },
                  { id: '1', label: '1 Hal.', fullLabel: '1 Halaman', count: countOnePage },
                  { id: '2', label: '2 Hal.', fullLabel: '2 Halaman', count: countTwoPages },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPageFilter(opt.id)}
                  className={`inline-flex h-8 items-center justify-center gap-1 rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap sm:px-2.5 ${
                    pageFilter === opt.id
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {'fullLabel' in opt ? (
                    <>
                      <span className="sm:hidden">{opt.label}</span>
                      <span className="hidden sm:inline">{opt.fullLabel}</span>
                    </>
                  ) : (
                    <span>{opt.label}</span>
                  )}
                  <span className="font-mono text-[11px] opacity-70 tabular-nums">
                    {opt.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0 sm:gap-2 sm:px-3.5 sm:text-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Upload className="h-4 w-4 shrink-0" />
              <span>Impor .certpack</span>
            </button>
            <button
              type="button"
              onClick={handleRestoreStarters}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0 sm:gap-2 sm:px-3.5 sm:text-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Template Starter</span>
            </button>
          </div>
        </section>

        {/* Template Grid */}
        <section className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-72 animate-pulse rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900/50">
              <FileArchive className="h-9 w-9 text-zinc-400" />
              <h2 className="mt-3 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {query || pageFilter !== 'all'
                  ? 'Template tidak ditemukan'
                  : 'Belum ada template tersimpan'}
              </h2>
              <p className="mt-1 max-w-sm text-sm text-zinc-500 dark:text-zinc-400">
                {query || pageFilter !== 'all'
                  ? 'Coba ubah kata kunci pencarian, reset filter halaman, atau buat template sertifikat baru.'
                  : 'Mulai dengan membuat template baru, mengimpor paket .certpack, atau memulihkan template starter.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {pageFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setPageFilter('all');
                      setQuery('');
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <span>Tampilkan Semua</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>Buat Template Baru</span>
                </button>
                {!query && pageFilter === 'all' && (
                  <button
                    type="button"
                    onClick={handleRestoreStarters}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Muat 2 Template Starter</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((tpl) => (
                <TemplateCard
                  key={tpl.id}
                  template={tpl}
                  onOpen={onOpenEditor}
                  onDuplicate={handleDuplicate}
                  onExportPack={handleExportPack}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Modal Buat Template Baru */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Template Sertifikat Baru"
        subtitle="Atur ukuran kertas fisik (mm), orientasi, dan bingkai vektor awal."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              form="create-template-form"
              className="h-9 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Buat &amp; Buka Editor
            </button>
          </>
        }
      >
        <form id="create-template-form" onSubmit={handleCreateTemplate} className="space-y-5">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Nama Template
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Contoh: Piagam Seminar Nasional 2026"
              className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Ukuran Kertas Cetak
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
                {(['a4', 'f4', 'custom'] as PaperPreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setNewPreset(p)}
                    className={`h-8 rounded-md text-xs font-medium transition-colors ${
                      newPreset === p
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {p === 'a4' ? 'A4' : p === 'f4' ? 'F4 / Folio' : 'Custom mm'}
                  </button>
                ))}
              </div>
              {newPreset !== 'custom' && (
                <p className="mt-1.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {PAPER_PRESETS[newPreset].label}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Orientasi
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
                {(['landscape', 'portrait'] as PaperOrientation[]).map((ori) => (
                  <button
                    key={ori}
                    type="button"
                    disabled={newPreset === 'custom'}
                    onClick={() => setNewOrientation(ori)}
                    className={`h-8 rounded-md text-xs font-medium transition-colors disabled:opacity-40 ${
                      newOrientation === ori
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {ori === 'landscape' ? 'Landscape (Mendatar)' : 'Portrait (Tegak)'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {newPreset === 'custom' && (
            <div className="grid grid-cols-2 gap-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Lebar (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  max={1000}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Tinggi (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  max={1000}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Bingkai Vektor Bawaan
              </label>
              {selectedFrameId !== 'blank' && (
                <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                  <span>Warna Aksen</span>
                  <input
                    type="color"
                    value={frameAccent}
                    onChange={(e) => setFrameAccent(e.target.value)}
                    className="h-6 w-8 cursor-pointer rounded border border-zinc-300 bg-transparent"
                  />
                </label>
              )}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-6">
              <button
                type="button"
                onClick={() => setSelectedFrameId('blank')}
                className={`flex flex-col items-center gap-1.5 rounded-lg border p-2 text-center transition-colors ${
                  selectedFrameId === 'blank'
                    ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                    : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                }`}
              >
                <div className="flex aspect-[4/3] w-full items-center justify-center rounded border border-dashed border-zinc-300 bg-white text-[10px] text-zinc-400">
                  Polos
                </div>
                <span className="text-[11px] font-medium">Polos</span>
              </button>

              {BUILT_IN_FRAMES.map((frame) => (
                <button
                  key={frame.id}
                  type="button"
                  onClick={() => {
                    setSelectedFrameId(frame.id);
                    setFrameAccent(frame.defaultAccent);
                  }}
                  className={`flex flex-col items-center gap-1.5 rounded-lg border p-2 text-center transition-colors ${
                    selectedFrameId === frame.id
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                  }`}
                >
                  <img
                    src={frameSvgToDataUrl(
                      frame.id,
                      240,
                      170,
                      selectedFrameId === frame.id ? frameAccent : frame.defaultAccent,
                      frame.defaultBg
                    )}
                    alt={frame.name}
                    referrerPolicy="no-referrer"
                    className="aspect-[4/3] w-full rounded border border-zinc-200 object-cover"
                  />
                  <span className="line-clamp-1 text-[11px] font-medium">{frame.name}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
            <div>
              <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Aktifkan Halaman 2 (Belakang / Duplex)
              </span>
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                Dimensi Halaman 2 otomatis terkunci mengikuti Halaman 1 agar presisi cetak bolak-balik.
              </span>
            </div>
            <input
              type="checkbox"
              checked={twoPages}
              onChange={(e) => setTwoPages(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
          </label>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Template?"
        subtitle="Template beserta seluruh aset background dan sesi sementara miliknya akan dihapus dari browser."
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="h-9 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700"
            >
              Hapus Permanen
            </button>
          </>
        }
      >
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Anda akan menghapus{' '}
          <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
            {deleteTarget?.name}
          </strong>
          . Pastikan Anda sudah mengekspor file <code className="font-mono text-xs">.certpack</code>{' '}
          jika masih memerlukan cadangan.
        </p>
      </Modal>

      {/* Modal Konflik Duplikat Impor .certpack */}
      <Modal
        open={Boolean(importConflict)}
        onClose={() => setImportConflict(null)}
        title="Template Serupa Sudah Ada"
        subtitle="UUID template di dalam paket .certpack cocok dengan template yang sudah tersimpan di browser ini."
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportConflict(null)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => handleResolveConflict('copy')}
              className="h-9 rounded-lg border border-indigo-600 px-3.5 text-sm font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-400 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
            >
              Buat Salinan Baru
            </button>
            <button
              type="button"
              onClick={() => handleResolveConflict('overwrite')}
              className="h-9 rounded-lg bg-indigo-600 px-3.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Timpa yang Lama
            </button>
          </>
        }
      >
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-1">
            <p className="font-medium">
              Paket Impor: {importConflict?.template.name}
            </p>
            <p className="text-xs opacity-90">
              Template lokal saat ini: {importConflict?.existingTemplate?.name}. Pilih{' '}
              <strong>Buat Salinan Baru</strong> agar keduanya tetap tersimpan, atau{' '}
              <strong>Timpa yang Lama</strong> untuk memperbarui template lokal.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
}
