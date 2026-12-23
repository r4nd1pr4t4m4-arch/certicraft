import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  Globe2,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minus,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Scissors,
  Sun,
  Trash2,
} from 'lucide-react';
import { BrandLogo } from '@/src/components/ui/BrandLogo';
import { Modal } from '@/src/components/ui/Modal';
import { QuotaUpgradeModal, type UpgradeReason } from '@/src/components/cloud/QuotaUpgradeModal';
import { CalendarMediaTab } from '@/src/components/tools/CalendarMediaTab';
import { storageRepo } from '@/src/lib/storage';
import { syncTemplateToCloud } from '@/src/lib/cloud/cloud-service';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  LOCALE_PRESETS,
  getHijriDate,
  getJavaneseDate,
} from '@/src/lib/calendar/date-engines';
import {
  CALENDAR_MARGIN_PRESETS,
  CALENDAR_MONTHS_PER_PAGE_OPTIONS,
  CALENDAR_PAPER_PRESETS,
  CALENDAR_THEMES,
  buildHolidayPresetNotes,
  buildSchoolAcademicEvents,
  getCalendarPaperDimensionsMm,
  getDynamicCalendarYearOptions,
  getEffectiveCalendarMarginsMm,
  getEffectiveCalendarMedia,
  getEffectiveCalendarSpan,
  getEffectiveMonthsPerPage,
  mergeDateNotes,
} from '@/src/lib/calendar/presets';
import {
  collectCalendarMediaUrls,
  computeCalendarPages,
  renderCalendarPageToCanvas,
  type RenderedDateHitbox,
} from '@/src/lib/calendar/sheet-renderer';
import { exportCalendarToPdf300Dpi } from '@/src/lib/calendar/pdf-exporter';
import {
  CALENDAR_QUICK_PRESETS,
  DEFAULT_CALENDAR_CONFIG,
  createCalendarStarterConfig,
  normalizeCalendarConfig,
} from '@/src/lib/calendar/starters';
import { createPaperConfig } from '@/src/lib/canvas/coordinate-math';
import type {
  CalendarConfig,
  CalendarMediaConfig,
  CalendarMonthsPerPage,
  CalendarPaperPreset,
  CalendarThemeId,
  CuttingGuideStyle,
  DateNoteCategory,
  DateNoteRecord,
} from '@/src/lib/calendar/types';
import type { TemplateRecord } from '@/src/types/template';
import {
  buildCalendarEditorRoute,
  type AppNavigate,
  type CalendarEditorTab,
} from '@/src/lib/routing/app-routes';

const NOTE_COLOR_SWATCHES = [
  '#DC2626',
  '#2563EB',
  '#059669',
  '#7C3AED',
  '#EA580C',
  '#0D9488',
  '#C026D3',
  '#475569',
];

interface CalendarEditorPageProps {
  templateId: string;
  routeTab: CalendarEditorTab;
  onBackDashboard: () => void;
  onNavigate: AppNavigate;
}

export function CalendarEditorPage({
  templateId,
  routeTab,
  onBackDashboard,
  onNavigate,
}: CalendarEditorPageProps) {
  const { theme, toggleTheme, toast } = useUiStore();
  const {
    user,
    subscription,
    pricing,
    signInWithGoogle,
    refreshAccount,
    getCloudUsageBytes,
    isGracefulCloudReadOnly,
  } = useAccountStore();

  const [record, setRecord] = useState<TemplateRecord | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('Kalender');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [config, setConfig] = useState<CalendarConfig>(DEFAULT_CALENDAR_CONFIG);
  const [customNotes, setCustomNotes] = useState<Record<string, DateNoteRecord>>({});
  const [disabledPresetDates, setDisabledPresetDates] = useState<string[]>([]);
  const [includeSchoolPreset, setIncludeSchoolPreset] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);

  const [pageIdx, setPageIdx] = useState(0);
  const [customLocaleDraft, setCustomLocaleDraft] = useState('');
  const section: CalendarEditorTab = routeTab;
  const setSection = useCallback(
    (nextSection: CalendarEditorTab) => {
      onNavigate(buildCalendarEditorRoute(templateId, nextSection), {
        preserveScroll: true,
      });
    },
    [onNavigate, templateId]
  );
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Canvas Zoom state (matching PhotoLayoutEditorPage)
  const canvasViewportRef = useRef<HTMLDivElement>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [zoomScale, setZoomScale] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  // Preloaded media image cache
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imagesVersion, setImagesVersion] = useState(0);

  // Date editor modal
  const [editingDateIso, setEditingDateIso] = useState<string | null>(null);
  const [noteLabel, setNoteLabel] = useState('');
  const [noteDetail, setNoteDetail] = useState('');
  const [noteCategory, setNoteCategory] = useState<DateNoteCategory>('personal');
  const [noteColor, setNoteColor] = useState('#2563EB');
  const [noteIsHoliday, setNoteIsHoliday] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitboxesRef = useRef<RenderedDateHitbox[]>([]);
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const dynamicYearOptions = useMemo(() => getDynamicCalendarYearOptions(), []);

  // Load project from IndexedDB
  useEffect(() => {
    let active = true;
    hydratedRef.current = false;
    setNotFound(false);

    storageRepo.getTemplate(templateId).then((tpl) => {
      if (!active) return;
      if (!tpl) {
        setNotFound(true);
        return;
      }
      const proj = tpl.calendarProject;
      setRecord(tpl);
      setTitle(tpl.name);
      setConfig(normalizeCalendarConfig(proj?.config));
      setCustomNotes(proj?.customNotes ?? {});
      setDisabledPresetDates(proj?.disabledPresetDates ?? []);
      setIncludeSchoolPreset(Boolean(proj?.includeSchoolPreset));
      setPageIdx(0);
      hydratedRef.current = true;
    });

    return () => {
      active = false;
    };
  }, [templateId]);

  const buildUpdatedRecord = useCallback(
    (base: TemplateRecord): TemplateRecord => {
      const dims = getCalendarPaperDimensionsMm(config);
      const orientation = dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait';
      const paperPreset =
        config.paperPreset === 'a4'
          ? 'a4'
          : config.paperPreset === 'f4'
          ? 'f4'
          : 'custom';
      const paper =
        paperPreset === 'custom'
          ? createPaperConfig('custom', orientation, dims.widthMm, dims.heightMm)
          : createPaperConfig(paperPreset, orientation);

      return {
        ...base,
        kind: 'calendar',
        name: title.trim() || 'Kalender Tanpa Judul',
        paper,
        calendarProject: {
          config,
          customNotes,
          disabledPresetDates,
          includeSchoolPreset,
        },
        updatedAt: new Date().toISOString(),
      };
    },
    [title, config, customNotes, disabledPresetDates, includeSchoolPreset]
  );

  const persistNow = useCallback(async (): Promise<TemplateRecord | null> => {
    if (!record || !hydratedRef.current) return null;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setIsSaving(true);
    try {
      const updated = buildUpdatedRecord(record);
      await storageRepo.saveTemplate(updated);
      setRecord(updated);
      return updated;
    } finally {
      setIsSaving(false);
    }
  }, [record, buildUpdatedRecord]);

  // Debounced auto-save to IndexedDB
  useEffect(() => {
    if (!record || !hydratedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setIsSaving(true);
    saveTimerRef.current = window.setTimeout(() => {
      const updated = buildUpdatedRecord(record);
      void storageRepo.saveTemplate(updated).finally(() => setIsSaving(false));
    }, 450);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [title, config, customNotes, disabledPresetDates, includeSchoolPreset]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateConfig = useCallback(<K extends keyof CalendarConfig>(key: K, value: CalendarConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    if (
      key === 'mode' ||
      key === 'monthsPerPage' ||
      key === 'deskCardsPerSheet' ||
      key === 'calendarSpan'
    ) {
      setPageIdx(0);
    }
  }, []);

  const handleUpdateMedia = useCallback(
    (updater: (prev: CalendarMediaConfig) => CalendarMediaConfig) => {
      setConfig((prev) => ({
        ...prev,
        media: updater(getEffectiveCalendarMedia(prev)),
      }));
    },
    []
  );

  const effectiveSpan = getEffectiveCalendarSpan(config);
  const effectiveMonthsPerPage = getEffectiveMonthsPerPage(config);

  const presetNotes = useMemo(() => {
    const startYear = config.year;
    const endYear = effectiveSpan === 'academic' ? config.year + 1 : config.year;
    const base = buildHolidayPresetNotes(config.holidayPreset, startYear, endYear, config.hijriOffset);
    if (!includeSchoolPreset) return base;
    return { ...base, ...buildSchoolAcademicEvents(config.year) };
  }, [config.holidayPreset, config.hijriOffset, effectiveSpan, config.year, includeSchoolPreset]);

  const allNotesMap = useMemo(
    () => mergeDateNotes(presetNotes, customNotes, disabledPresetDates),
    [presetNotes, customNotes, disabledPresetDates]
  );

  const pages = useMemo(() => computeCalendarPages(config, allNotesMap), [config, allNotesMap]);
  const safePageIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIdx];
  const paperDims = useMemo(() => getCalendarPaperDimensionsMm(config), [config]);

  // Preload calendar media images & header logo into cache
  const mediaUrlsKey = useMemo(() => collectCalendarMediaUrls(config).join('|'), [config]);
  useEffect(() => {
    let active = true;
    const urls = mediaUrlsKey ? mediaUrlsKey.split('|') : [];
    const activeSet = new Set(urls);
    // Prune unused entries
    for (const key of Array.from(imageCacheRef.current.keys())) {
      if (!activeSet.has(key)) {
        imageCacheRef.current.delete(key);
      }
    }
    const missing = urls.filter((u) => !imageCacheRef.current.has(u));
    if (missing.length === 0) return;

    missing.forEach((src) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!active) return;
        imageCacheRef.current.set(src, img);
        setImagesVersion((v) => v + 1);
      };
      img.src = src;
    });

    return () => {
      active = false;
    };
  }, [mediaUrlsKey]);

  // Observe canvas viewport dimensions for Auto-Fit Zoom
  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const BASE_PX_PER_MM = 3.2;
  const baseCanvasWidthPx = Math.max(1, paperDims.widthMm * BASE_PX_PER_MM);
  const baseCanvasHeightPx = Math.max(1, paperDims.heightMm * BASE_PX_PER_MM);

  useEffect(() => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const availW = Math.max(120, viewportSize.width - 48);
    const availH = Math.max(120, viewportSize.height - 48);
    const nextFit = Math.min(availW / baseCanvasWidthPx, availH / baseCanvasHeightPx);
    setFitScale(Math.max(0.25, Math.min(2.5, nextFit)));
  }, [viewportSize, baseCanvasWidthPx, baseCanvasHeightPx]);

  const effectiveZoom = zoomMode === 'fit' ? fitScale : zoomScale;
  const displayWidthPx = Math.max(1, Math.round(baseCanvasWidthPx * effectiveZoom));
  const displayHeightPx = Math.max(1, Math.round(baseCanvasHeightPx * effectiveZoom));

  const handleZoomStep = useCallback(
    (delta: number) => {
      setZoomMode('manual');
      setZoomScale((prev) => {
        const base = zoomMode === 'fit' ? fitScale : prev;
        return Math.max(0.35, Math.min(3.0, Math.round((base + delta) * 100) / 100));
      });
    },
    [zoomMode, fitScale]
  );

  // Ctrl/Cmd + Wheel zoom inside canvas viewport
  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoomMode('manual');
      setZoomScale((prev) => {
        const base = zoomMode === 'fit' ? fitScale : prev;
        return Math.max(0.35, Math.min(3.0, Math.round((base + delta) * 100) / 100));
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomMode, fitScale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !currentPage) return;
    const maxMm = Math.max(paperDims.widthMm, paperDims.heightMm);
    const previewPxPerMm = 1500 / maxMm;
    hitboxesRef.current = renderCalendarPageToCanvas(canvas, config, currentPage, previewPxPerMm, {
      drawCutGuides: true,
      selectedDateIso: editingDateIso,
      imageCache: imageCacheRef.current,
      showEmptyImagePlaceholder: true,
    });
  }, [config, currentPage, paperDims, editingDateIso, imagesVersion]);

  const openDateEditor = useCallback(
    (iso: string) => {
      setEditingDateIso(iso);
      const existing = customNotes[iso];
      if (existing) {
        setNoteLabel(existing.label);
        setNoteDetail(existing.note ?? '');
        setNoteCategory(existing.category);
        setNoteColor(existing.color);
        setNoteIsHoliday(existing.isHoliday);
      } else {
        setNoteLabel('');
        setNoteDetail('');
        setNoteCategory(effectiveSpan === 'academic' ? 'school' : 'personal');
        setNoteColor(effectiveSpan === 'academic' ? '#2563EB' : '#059669');
        setNoteIsHoliday(false);
      }
    },
    [customNotes, effectiveSpan]
  );

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickXMm = ((e.clientX - rect.left) / rect.width) * paperDims.widthMm;
    const clickYMm = ((e.clientY - rect.top) / rect.height) * paperDims.heightMm;

    const hit = hitboxesRef.current.find(
      (b) =>
        clickXMm >= b.xMm &&
        clickXMm <= b.xMm + b.wMm &&
        clickYMm >= b.yMm &&
        clickYMm <= b.yMm + b.hMm
    );
    if (hit) openDateEditor(hit.dateIso);
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDateIso) return;
    const trimmed = noteLabel.trim();
    if (!trimmed) {
      toast('Isi label singkat untuk tanggal ini terlebih dahulu.', 'info');
      return;
    }
    setCustomNotes((prev) => ({
      ...prev,
      [editingDateIso]: {
        dateIso: editingDateIso,
        label: trimmed,
        note: noteDetail.trim() || undefined,
        category: noteCategory,
        color: noteColor,
        isHoliday: noteIsHoliday,
      },
    }));
    toast(`Catatan tanggal ${editingDateIso} tersimpan.`, 'success');
    setEditingDateIso(null);
  };

  const handleDeleteCustomNote = (iso: string) => {
    setCustomNotes((prev) => {
      const next = { ...prev };
      delete next[iso];
      return next;
    });
    if (editingDateIso === iso) setEditingDateIso(null);
    toast('Catatan kustom dihapus.', 'info');
  };

  const handleTogglePresetDisabled = (iso: string) => {
    setDisabledPresetDates((prev) =>
      prev.includes(iso) ? prev.filter((d) => d !== iso) : [...prev, iso]
    );
  };

  const handleSyncCloud = async () => {
    if (!user) {
      try {
        await signInWithGoogle();
        toast('Berhasil masuk. Klik ikon awan lagi untuk menyinkronkan kalender.', 'info');
      } catch {
        toast('Masuk dengan Google terlebih dahulu untuk Cloud Sync.', 'info');
      }
      return;
    }
    if (isGracefulCloudReadOnly()) {
      setUpgradeReason('cloud_full');
      return;
    }
    setSyncingCloud(true);
    try {
      const saved = await persistNow();
      if (!saved) return;
      await syncTemplateToCloud({
        uid: user.uid,
        template: saved,
        subscription,
        pricing,
        currentUsageBytes: getCloudUsageBytes(),
      });
      await refreshAccount();
      toast(`Kalender "${saved.name}" tersinkron ke Cloud.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan kalender ke Cloud.';
      toast(msg, 'error');
      if (msg.includes('Kuota') || msg.includes('baca-saja')) setUpgradeReason('cloud_full');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleExportPdf = async () => {
    setExporting(true);
    setExportProgress(`Menyiapkan 1/${pages.length}...`);
    try {
      const blob = await exportCalendarToPdf300Dpi(config, allNotesMap, (cur, total) => {
        setExportProgress(`${cur}/${total}`);
      });
      const safeTitle = (title || `Kalender_${config.year}`)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 60);
      triggerBlobDownload(blob, `${safeTitle}_300DPI.pdf`);
      toast(`PDF kalender ${pages.length} halaman (300 DPI, tanpa watermark) siap dicetak.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengekspor PDF kalender.', 'error');
    } finally {
      setExporting(false);
      setExportProgress('');
    }
  };

  const handleCommitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed) setTitle(trimmed);
    setEditingTitle(false);
  };

  const handleResetAll = () => {
    setConfig(DEFAULT_CALENDAR_CONFIG);
    setCustomNotes({});
    setDisabledPresetDates([]);
    setIncludeSchoolPreset(false);
    setPageIdx(0);
    setConfirmResetOpen(false);
    toast('Pengaturan dan catatan kalender dikembalikan ke bawaan.', 'info');
  };

  const editingInfo = useMemo(() => {
    if (!editingDateIso) return null;
    const [y, m, d] = editingDateIso.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return null;
    const hijri = getHijriDate(y, m, d, config.hijriOffset);
    const jav = getJavaneseDate(y, m, d, hijri);
    return {
      hijri,
      jav,
      presetItem: presetNotes[editingDateIso],
      presetDisabled: disabledPresetDates.includes(editingDateIso),
      hasCustom: Boolean(customNotes[editingDateIso]),
    };
  }, [editingDateIso, config.hijriOffset, presetNotes, disabledPresetDates, customNotes]);

  const customNotesList = useMemo(
    () => Object.values(customNotes).sort((a, b) => a.dateIso.localeCompare(b.dateIso)),
    [customNotes]
  );

  const sectionTabs: { id: typeof section; label: string; icon: typeof CalendarDays }[] = [
    { id: 'format', label: 'Format', icon: CalendarDays },
    { id: 'calendar', label: 'Sistem', icon: Globe2 },
    { id: 'notes', label: 'Agenda', icon: BookOpen },
    { id: 'media', label: 'Gambar', icon: ImageIcon },
    { id: 'design', label: 'Cetak', icon: Palette },
  ];

  if (notFound) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <CalendarDays className="h-10 w-10 text-zinc-400" />
        <h1 className="mt-3 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Proyek kalender tidak ditemukan
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Template mungkin sudah dihapus atau berasal dari perangkat lain.
        </p>
        <button
          type="button"
          onClick={onBackDashboard}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Studio
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      {/* 3-Area Editor TopBar (matching /editor/:id) */}
      <header className="z-30 shrink-0 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex h-12 items-center justify-between gap-2 px-2.5 sm:px-4 lg:h-14 lg:gap-3">
          {/* Zone 1: Back + Logo + Editable Title + Save Status */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:flex-initial">
            <button
              type="button"
              onClick={async () => {
                await persistNow();
                onBackDashboard();
              }}
              title="Kembali ke Studio myCertiCraft"
              className="group flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              <BrandLogo variant="mark" size="sm" className="hidden sm:inline-flex" />
            </button>

            <div className="min-w-0 flex-1 lg:max-w-[260px] lg:flex-initial">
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
                    className="h-8 w-full min-w-0 rounded-md border border-indigo-500 bg-white px-2 text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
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
                  onClick={() => {
                    setTitleDraft(title);
                    setEditingTitle(true);
                  }}
                  title="Klik untuk mengganti nama kalender"
                  className="block max-w-full truncate rounded-md px-1.5 py-1 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {record ? title : 'Memuat...'}
                </button>
              )}
            </div>

            <span className="hidden text-[11px] text-zinc-400 xl:inline whitespace-nowrap">
              {isSaving ? 'Menyimpan...' : 'Tersimpan lokal'}
            </span>
          </div>

          {/* Zone 2: Desktop Segmented Section Nav */}
          <nav
            aria-label="Panel Editor Kalender"
            className="hidden items-center gap-1 rounded-lg bg-zinc-100 p-1 lg:flex dark:bg-zinc-900"
          >
            {sectionTabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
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

          {/* Zone 3: Theme + Cloud Sync + Free 300 DPI PDF Export */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 sm:h-9 sm:w-9 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              disabled={syncingCloud || !record}
              onClick={handleSyncCloud}
              title="Simpan / perbarui kalender di Cloud myCertiCraft"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {syncingCloud ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CloudUpload className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Cloud</span>
            </button>

            <button
              type="button"
              disabled={exporting || !record}
              onClick={handleExportPdf}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap shrink-0 sm:h-9 sm:px-3.5"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{exportProgress || 'PDF...'}</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Unduh PDF 300 DPI</span>
                  <span className="sm:hidden">PDF</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Section Nav */}
        <div className="border-t border-zinc-100 px-2.5 py-1.5 lg:hidden dark:border-zinc-900">
          <nav className="grid grid-cols-5 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
            {sectionTabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`flex h-8 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Full-Screen Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left Settings Sidebar */}
        <aside className="max-h-[42dvh] shrink-0 overflow-y-auto border-b border-zinc-200 bg-white lg:max-h-none lg:w-[340px] lg:border-r lg:border-b-0 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="space-y-4 p-4">
            {section === 'format' && (
              <>
                <div>
                  <label
                    htmlFor="calendar-quick-preset"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Preset Cepat
                  </label>
                  <select
                    id="calendar-quick-preset"
                    value={effectiveSpan === 'academic' ? 'academic_school' : 'yearly_id_hijri_java'}
                    onChange={(e) => {
                      const presetId = e.target.value as 'yearly_id_hijri_java' | 'academic_school';
                      const presetMeta = CALENDAR_QUICK_PRESETS.find((p) => p.id === presetId);
                      const nextCfg = createCalendarStarterConfig(presetId, config.year);
                      setConfig((prev) => ({
                        ...nextCfg,
                        monthsPerPage: getEffectiveMonthsPerPage(prev),
                        media: getEffectiveCalendarMedia(prev),
                      }));
                      setPageIdx(0);
                      setIncludeSchoolPreset(presetId === 'academic_school');
                      if (presetMeta) {
                        toast(`Preset "${presetMeta.label}" diterapkan.`, 'info');
                      }
                    }}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {CALENDAR_QUICK_PRESETS.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="calendar-layout-mode"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Mode Tata Letak
                  </label>
                  <select
                    id="calendar-layout-mode"
                    value={effectiveMonthsPerPage}
                    onChange={(e) => {
                      const nextCount = Number(e.target.value) as CalendarMonthsPerPage;
                      setConfig((prev) => {
                        const span = getEffectiveCalendarSpan(prev);
                        return {
                          ...prev,
                          monthsPerPage: nextCount,
                          mode:
                            span === 'academic'
                              ? 'academic'
                              : nextCount === 12
                              ? 'yearly'
                              : nextCount === 1
                              ? 'monthly'
                              : 'desk_cards',
                        };
                      });
                      setPageIdx(0);
                    }}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {CALENDAR_MONTHS_PER_PAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="calendar-year-select"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    {effectiveSpan === 'academic' ? 'Tahun Ajaran' : 'Tahun Kalender'}
                  </label>
                  <select
                    id="calendar-year-select"
                    value={config.year}
                    onChange={(e) => {
                      const nextYear = Number(e.target.value);
                      if (!Number.isNaN(nextYear)) {
                        setConfig((prev) => {
                          const span = getEffectiveCalendarSpan(prev);
                          const oldDefaultAcademic = `Kalender Akademik ${prev.year}/${prev.year + 1}`;
                          const oldDefaultNational = `Kalender Nasional ${prev.year}`;
                          let nextTitle = prev.title;
                          if (span === 'academic' && prev.title === oldDefaultAcademic) {
                            nextTitle = `Kalender Akademik ${nextYear}/${nextYear + 1}`;
                          } else if (span === 'gregorian' && prev.title === oldDefaultNational) {
                            nextTitle = `Kalender Nasional ${nextYear}`;
                          }
                          return { ...prev, year: nextYear, title: nextTitle };
                        });
                      }
                    }}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs font-semibold tabular-nums text-zinc-800 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {!dynamicYearOptions.includes(config.year) && (
                      <option value={config.year}>
                        {effectiveSpan === 'academic'
                          ? `${config.year}/${config.year + 1}`
                          : config.year}
                      </option>
                    )}
                    {dynamicYearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        {effectiveSpan === 'academic' ? `${yr}/${yr + 1}` : yr}
                      </option>
                    ))}
                  </select>
                  {effectiveSpan === 'academic' && (
                    <p className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      Periode Juli {config.year} – Juni {config.year + 1}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Judul pada Lembar Kalender
                  </label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => updateConfig('title', e.target.value)}
                    placeholder="Contoh: Kalender SMA Negeri 1 2026/2027"
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Subjudul / Keterangan
                  </label>
                  <input
                    type="text"
                    value={config.subtitle}
                    onChange={(e) => updateConfig('subtitle', e.target.value)}
                    placeholder="Contoh: Masehi · Hijriyah · Pasaran Jawa"
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>

                <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset ke bawaan
                  </button>
                </div>
              </>
            )}

            {section === 'calendar' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Bahasa Nama Bulan &amp; Hari
                  </label>
                  <select
                    value={LOCALE_PRESETS.some((p) => p.code === config.locale) ? config.locale : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') updateConfig('locale', e.target.value);
                    }}
                    className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    {LOCALE_PRESETS.map((loc) => (
                      <option key={loc.code} value={loc.code}>
                        {loc.nativeLabel} ({loc.code})
                      </option>
                    ))}
                    {!LOCALE_PRESETS.some((p) => p.code === config.locale) && (
                      <option value="__custom__">Kustom ({config.locale})</option>
                    )}
                  </select>
                  <div className="mt-2 flex gap-1.5">
                    <input
                      type="text"
                      value={customLocaleDraft}
                      onChange={(e) => setCustomLocaleDraft(e.target.value)}
                      placeholder="Kode BCP-47 lain (mis. nl-NL, hi-IN)"
                      className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const code = customLocaleDraft.trim();
                        if (!code) return;
                        updateConfig('locale', code);
                        setCustomLocaleDraft('');
                        toast(`Bahasa diubah ke ${code}.`, 'info');
                      }}
                      className="h-8 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Pakai
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Awal Minggu
                    </label>
                    <select
                      value={config.weekStart}
                      onChange={(e) => updateConfig('weekStart', Number(e.target.value) as 0 | 1 | 6)}
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value={0}>Minggu</option>
                      <option value={1}>Senin</option>
                      <option value={6}>Sabtu</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Akhir Pekan
                    </label>
                    <select
                      value={config.weekendPattern}
                      onChange={(e) =>
                        updateConfig('weekendPattern', e.target.value as CalendarConfig['weekendPattern'])
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="sun">Minggu saja</option>
                      <option value="sat_sun">Sabtu – Minggu</option>
                      <option value="fri_sat">Jumat – Sabtu</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <label className="flex cursor-pointer items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      Tampilkan Kalender Hijriyah
                    </span>
                    <input
                      type="checkbox"
                      checked={config.showHijri}
                      onChange={(e) => updateConfig('showHijri', e.target.checked)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </label>
                  {config.showHijri && (
                    <div className="space-y-2 pl-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-zinc-600 dark:text-zinc-400">Koreksi Hilal</span>
                        <div className="inline-flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800">
                          {([-1, 0, 1] as const).map((off) => (
                            <button
                              key={off}
                              type="button"
                              onClick={() => updateConfig('hijriOffset', off)}
                              className={`h-7 rounded px-2 font-mono text-[11px] font-medium tabular-nums ${
                                config.hijriOffset === off
                                  ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {off > 0 ? `+${off}` : off} hr
                            </button>
                          ))}
                        </div>
                      </div>
                      <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
                        <span>Nama bulan aksara Arab</span>
                        <input
                          type="checkbox"
                          checked={config.hijriUseArabicNames}
                          onChange={(e) => updateConfig('hijriUseArabicNames', e.target.checked)}
                          className="h-3.5 w-3.5 accent-indigo-600"
                        />
                      </label>
                    </div>
                  )}

                  <label className="flex cursor-pointer items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      Tampilkan Kalender Jawa (Pasaran)
                    </span>
                    <input
                      type="checkbox"
                      checked={config.showJavanese}
                      onChange={(e) => updateConfig('showJavanese', e.target.checked)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </label>
                  {config.showJavanese && (
                    <label className="flex cursor-pointer items-center justify-between pl-2 text-xs text-zinc-600 dark:text-zinc-400">
                      <span>Sertakan nama Wuku (bulanan/meja)</span>
                      <input
                        type="checkbox"
                        checked={config.showWuku}
                        onChange={(e) => updateConfig('showWuku', e.target.checked)}
                        className="h-3.5 w-3.5 accent-indigo-600"
                      />
                    </label>
                  )}

                  <label className="flex cursor-pointer items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      Nomor Minggu (ISO)
                    </span>
                    <input
                      type="checkbox"
                      checked={config.showWeekNumbers}
                      onChange={(e) => updateConfig('showWeekNumbers', e.target.checked)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </label>
                </div>
              </>
            )}

            {section === 'notes' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Preset Hari Libur Otomatis
                  </label>
                  <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                    {(
                      [
                        { id: 'id', label: 'Indonesia' },
                        { id: 'global', label: 'Global' },
                        { id: 'none', label: 'Kosong' },
                      ] as const
                    ).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => updateConfig('holidayPreset', h.id)}
                        className={`h-8 rounded-md text-xs font-medium ${
                          config.holidayPreset === h.id
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div>
                    <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Agenda Sekolah / Madrasah
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      MPLS/Matsama, STS/PTS, SAS/PAS, Ujian Sekolah, Rapor, dan Libur Semester.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeSchoolPreset}
                    onChange={(e) => setIncludeSchoolPreset(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    Tampilkan Panel Legenda &amp; Agenda
                  </span>
                  <input
                    type="checkbox"
                    checked={config.showLegend}
                    onChange={(e) => updateConfig('showLegend', e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>

                <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Catatan Kustom ({customNotesList.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => openDateEditor(`${config.year}-01-15`)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <Plus className="h-3 w-3" />
                      Tambah
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Klik tanggal langsung di pratinjau kanan untuk menambah atau menyunting catatan.
                  </p>
                  {customNotesList.length > 0 && (
                    <ul className="mt-2.5 divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
                      {customNotesList.map((n) => (
                        <li key={n.dateIso} className="flex items-center justify-between gap-2 py-2">
                          <button
                            type="button"
                            onClick={() => openDateEditor(n.dateIso)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: n.color }}
                              />
                              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                {n.dateIso}
                              </span>
                              {n.isHoliday && (
                                <span className="text-[10px] font-semibold text-red-600">Libur</span>
                              )}
                            </div>
                            <div className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                              {n.label}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomNote(n.dateIso)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}

            {section === 'media' && (
              <CalendarMediaTab
                config={config}
                pages={pages}
                activePageIdx={safePageIdx}
                imageCache={imageCacheRef.current}
                imagesVersion={imagesVersion}
                onSelectPage={(idx) => setPageIdx(idx)}
                onUpdateMedia={handleUpdateMedia}
                onToast={toast}
              />
            )}

            {section === 'design' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Tema Warna Kalender
                  </label>
                  <div className="mt-1.5 grid grid-cols-1 gap-1.5">
                    {(Object.keys(CALENDAR_THEMES) as CalendarThemeId[]).map((tid) => {
                      const th = CALENDAR_THEMES[tid];
                      const active = config.themeId === tid;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => {
                            updateConfig('themeId', tid);
                            updateConfig('accentColor', th.accent);
                          }}
                          className={`flex h-9 items-center justify-between rounded-lg border px-3 text-xs font-medium transition-colors ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/50 text-zinc-900 dark:border-indigo-400 dark:bg-indigo-950/30 dark:text-zinc-100'
                              : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          <span>{th.label}</span>
                          <span className="flex items-center gap-1">
                            <span
                              className="h-3.5 w-3.5 rounded-sm border border-black/10"
                              style={{ backgroundColor: th.headerBg }}
                            />
                            <span
                              className="h-3.5 w-3.5 rounded-sm border border-black/10"
                              style={{ backgroundColor: th.accent }}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">Warna Aksen</span>
                  <input
                    type="color"
                    value={config.accentColor}
                    onChange={(e) => updateConfig('accentColor', e.target.value)}
                    className="h-7 w-10 cursor-pointer rounded border border-zinc-300 bg-transparent"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Ukuran Kertas
                    </label>
                    <select
                      value={config.paperPreset}
                      onChange={(e) => updateConfig('paperPreset', e.target.value as CalendarPaperPreset)}
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      {Object.entries(CALENDAR_PAPER_PRESETS).map(([id, p]) => (
                        <option key={id} value={id}>
                          {p.label}
                        </option>
                      ))}
                      <option value="custom">Kustom (mm)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Orientasi
                    </label>
                    <select
                      value={config.orientation}
                      disabled={config.paperPreset === 'custom'}
                      onChange={(e) =>
                        updateConfig('orientation', e.target.value as CalendarConfig['orientation'])
                      }
                      className="mt-1.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="landscape">Landscape</option>
                      <option value="portrait">Portrait</option>
                    </select>
                  </div>
                </div>

                {config.paperPreset === 'custom' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-500">Lebar (mm)</label>
                      <input
                        type="number"
                        min={80}
                        max={1000}
                        value={config.customWidthMm}
                        onChange={(e) => updateConfig('customWidthMm', Number(e.target.value))}
                        className="mt-1 h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500">Tinggi (mm)</label>
                      <input
                        type="number"
                        min={80}
                        max={1000}
                        value={config.customHeightMm}
                        onChange={(e) => updateConfig('customHeightMm', Number(e.target.value))}
                        className="mt-1 h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                  </div>
                )}

                {/* Margin Tepi (Seragam / 4 Sisi + Preset Ruang Jilid) */}
                {(() => {
                  const effMargins = getEffectiveCalendarMarginsMm(config);
                  const isCustomMargin = config.marginMode === 'custom';
                  const setMarginSide = (
                    side: 'top' | 'right' | 'bottom' | 'left',
                    val: number
                  ) => {
                    const clamped = Math.max(0, Math.min(40, Math.round(val)));
                    setConfig((prev) => {
                      const cur = getEffectiveCalendarMarginsMm(prev);
                      return {
                        ...prev,
                        marginMode: 'custom',
                        marginsMm: { ...cur, [side]: clamped },
                      };
                    });
                  };
                  return (
                    <div className="space-y-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Margin Tepi
                        </span>
                        <div className="inline-flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-900">
                          <button
                            type="button"
                            onClick={() =>
                              setConfig((prev) => {
                                const cur = getEffectiveCalendarMarginsMm(prev);
                                const uniform = Math.min(35, cur.left);
                                return {
                                  ...prev,
                                  marginMode: 'uniform',
                                  marginMm: uniform,
                                  marginsMm: {
                                    top: uniform,
                                    right: uniform,
                                    bottom: uniform,
                                    left: uniform,
                                  },
                                };
                              })
                            }
                            className={`h-6 rounded px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              !isCustomMargin
                                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            Seragam
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig((prev) => ({
                                ...prev,
                                marginMode: 'custom',
                                marginsMm: getEffectiveCalendarMarginsMm(prev),
                              }))
                            }
                            className={`h-6 rounded px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              isCustomMargin
                                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            4 Sisi
                          </button>
                        </div>
                      </div>

                      {/* Quick binding / edge margin presets */}
                      <div className="grid grid-cols-2 gap-1.5">
                        {CALENDAR_MARGIN_PRESETS.map((preset) => {
                          const isPresetActive =
                            effMargins.top === preset.marginsMm.top &&
                            effMargins.right === preset.marginsMm.right &&
                            effMargins.bottom === preset.marginsMm.bottom &&
                            effMargins.left === preset.marginsMm.left;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={preset.hint}
                              onClick={() => {
                                setConfig((prev) => ({
                                  ...prev,
                                  marginMode: preset.marginMode,
                                  marginMm: preset.marginMm,
                                  marginsMm: { ...preset.marginsMm },
                                }));
                                toast(`Preset margin "${preset.label}" diterapkan.`, 'info');
                              }}
                              className={`flex h-7 items-center justify-between rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isPresetActive
                                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500/70 dark:bg-indigo-950/40 dark:text-indigo-300'
                                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                              }`}
                            >
                              <span>{preset.label}</span>
                              <span className="font-mono text-[10px] opacity-70 tabular-nums">
                                {preset.id === 'bind_top'
                                  ? 'A 22'
                                  : preset.id === 'bind_left'
                                  ? 'Ki 22'
                                  : `${preset.marginMm}mm`}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {!isCustomMargin ? (
                        <div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-zinc-500 dark:text-zinc-400">Semua sisi</span>
                            <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-200">
                              {effMargins.top} mm
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={35}
                            value={effMargins.top}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setConfig((prev) => ({
                                ...prev,
                                marginMode: 'uniform',
                                marginMm: v,
                                marginsMm: { top: v, right: v, bottom: v, left: v },
                              }));
                            }}
                            className="mt-1 w-full accent-indigo-600"
                          />
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                          {(
                            [
                              { key: 'top', label: 'Atas' },
                              { key: 'bottom', label: 'Bawah' },
                              { key: 'left', label: 'Kiri' },
                              { key: 'right', label: 'Kanan' },
                            ] as const
                          ).map((side) => (
                            <div key={side.key}>
                              <div className="flex items-center justify-between gap-1 text-[11px]">
                                <label
                                  htmlFor={`cal-margin-${side.key}`}
                                  className="font-medium text-zinc-600 dark:text-zinc-400"
                                >
                                  {side.label}
                                </label>
                                <div className="flex items-center gap-0.5">
                                  <input
                                    id={`cal-margin-${side.key}`}
                                    type="number"
                                    min={0}
                                    max={40}
                                    value={effMargins[side.key]}
                                    onChange={(e) => {
                                      const v = parseInt(e.target.value, 10);
                                      if (!Number.isNaN(v)) setMarginSide(side.key, v);
                                    }}
                                    className="h-6 w-12 rounded border border-zinc-200 bg-white px-1 text-right font-mono text-[11px] font-semibold tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
                                  />
                                  <span className="text-[10px] text-zinc-400">mm</span>
                                </div>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={40}
                                value={effMargins[side.key]}
                                onChange={(e) => setMarginSide(side.key, Number(e.target.value))}
                                className="mt-1 w-full accent-indigo-600"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <Scissors className="h-3.5 w-3.5 text-zinc-500" />
                    Garis Potong Cetak
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                    {(
                      [
                        { id: 'crop_marks', label: 'Crop Marks' },
                        { id: 'dashed', label: 'Garis Putus' },
                        { id: 'both', label: 'Keduanya' },
                        { id: 'none', label: 'Tanpa Garis' },
                      ] as { id: CuttingGuideStyle; label: string }[]
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => updateConfig('cuttingGuides', g.id)}
                        className={`h-8 rounded-md text-xs font-medium whitespace-nowrap ${
                          config.cuttingGuides === g.id
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Right Full Canvas Area */}
        <main className="studio-canvas-bg relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/85 px-4 py-2 text-xs backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/75">
            <div className="text-zinc-600 dark:text-zinc-400">
              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                {Math.round(paperDims.widthMm)}×{Math.round(paperDims.heightMm)} mm
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="tabular-nums">{pages.length} halaman</span>
              <span className="hidden sm:inline">
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>Klik tanggal untuk menambah agenda · Gratis tanpa watermark</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {pages.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePageIdx <= 0}
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[48px] text-center font-mono text-xs font-medium tabular-nums">
                    {safePageIdx + 1} / {pages.length}
                  </span>
                  <button
                    type="button"
                    disabled={safePageIdx >= pages.length - 1}
                    onClick={() => setPageIdx((p) => Math.min(pages.length - 1, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Zoom controls (matching PhotoLayoutEditorPage) */}
              <div className="flex items-center gap-1 border-l border-zinc-200 pl-2 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => handleZoomStep(-0.15)}
                  title="Perkecil tampilan (Ctrl + Scroll)"
                  aria-label="Perkecil tampilan"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomMode('manual');
                    setZoomScale(1);
                  }}
                  title="Reset zoom ke 100%"
                  className="h-7 min-w-[46px] rounded-md border border-zinc-200 bg-white px-1.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {Math.round(effectiveZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(0.15)}
                  title="Perbesar tampilan (Ctrl + Scroll)"
                  aria-label="Perbesar tampilan"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('fit')}
                  title="Pas dengan layar"
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    zoomMode === 'fit'
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500/70 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Pas</span>
                </button>
              </div>
            </div>
          </div>

          <div
            ref={canvasViewportRef}
            className="flex min-h-0 flex-1 overflow-auto p-5 sm:p-6"
          >
            <div className="m-auto shrink-0">
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                style={{ width: displayWidthPx, height: displayHeightPx }}
                title="Klik tanggal untuk menambah atau menyunting catatan"
                className="block cursor-pointer rounded-sm bg-white shadow-xl ring-1 ring-black/10"
              />
            </div>
          </div>
        </main>
      </div>

      {/* Modal Editor Catatan Per Tanggal */}
      <Modal
        open={Boolean(editingDateIso)}
        onClose={() => setEditingDateIso(null)}
        title={`Catatan Tanggal ${editingDateIso ?? ''}`}
        subtitle={
          editingInfo
            ? `${editingInfo.hijri.day} ${editingInfo.hijri.monthName} ${editingInfo.hijri.year} H · ${editingInfo.jav.pasaran} (${editingInfo.jav.wuku})`
            : undefined
        }
        footer={
          <>
            {editingDateIso && editingInfo?.hasCustom && (
              <button
                type="button"
                onClick={() => handleDeleteCustomNote(editingDateIso)}
                className="mr-auto h-9 rounded-lg border border-red-200 px-3 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30"
              >
                Hapus Catatan
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditingDateIso(null)}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="submit"
              form="calendar-note-form"
              className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Simpan Catatan
            </button>
          </>
        }
      >
        <form id="calendar-note-form" onSubmit={handleSaveNote} className="space-y-4">
          {editingDateIso && (
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Ubah Tanggal
              </label>
              <input
                type="date"
                value={editingDateIso}
                onChange={(e) => {
                  if (e.target.value) openDateEditor(e.target.value);
                }}
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
          )}

          {editingInfo?.presetItem && editingDateIso && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
              <div className="min-w-0">
                <div className="text-[11px] text-zinc-500">Event Bawaan</div>
                <div className={`font-medium ${editingInfo.presetDisabled ? 'line-through opacity-50' : ''}`}>
                  {editingInfo.presetItem.label}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleTogglePresetDisabled(editingDateIso)}
                className="shrink-0 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium dark:border-zinc-700 dark:bg-zinc-900"
              >
                {editingInfo.presetDisabled ? 'Tampilkan' : 'Sembunyikan'}
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Label Singkat
            </label>
            <input
              type="text"
              value={noteLabel}
              onChange={(e) => setNoteLabel(e.target.value)}
              placeholder="Contoh: Rapat Wali Murid / Ujian Praktik"
              className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Catatan Detail (Opsional)
            </label>
            <textarea
              rows={2}
              value={noteDetail}
              onChange={(e) => setNoteDetail(e.target.value)}
              placeholder="Ditampilkan pada panel agenda / legenda cetak..."
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Kategori
              </label>
              <select
                value={noteCategory}
                onChange={(e) => setNoteCategory(e.target.value as DateNoteCategory)}
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="school">Agenda Sekolah</option>
                <option value="personal">Catatan Pribadi</option>
                <option value="national">Hari Besar / Libur</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Warna Penanda
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {NOTE_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => setNoteColor(sw)}
                    className={`h-6 w-6 rounded-md border transition-transform ${
                      noteColor === sw ? 'scale-110 border-zinc-900 ring-2 ring-indigo-500/40 dark:border-white' : 'border-black/15'
                    }`}
                    style={{ backgroundColor: sw }}
                  />
                ))}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={noteIsHoliday}
              onChange={(e) => setNoteIsHoliday(e.target.checked)}
              className="h-4 w-4 accent-red-600"
            />
            <span>Tandai sebagai hari libur (angka merah)</span>
          </label>
        </form>
      </Modal>

      {/* Modal Reset */}
      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="Reset Kalender ke Bawaan?"
        subtitle="Semua pengaturan dan catatan tanggal kustom pada proyek ini akan dikembalikan."
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium dark:border-zinc-700"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              className="h-9 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700"
            >
              Reset Sekarang
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          Gunakan tindakan ini bila ingin memulai ulang tata letak kalender ini dari awal.
        </p>
      </Modal>

      <QuotaUpgradeModal
        reason={upgradeReason}
        onClose={() => setUpgradeReason(null)}
        onNavigatePricing={() => onNavigate('/paket')}
      />
    </div>
  );
}
