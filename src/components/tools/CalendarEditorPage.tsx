import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Sun,
  Trash2,
  X,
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
  getLocalizedMonthName,
  getLocalizedWeekdayNames,
  isRtlLocale,
  normalizeBcp47Locale,
  pad2,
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
  isValidIsoDate,
  mergeDateNotes,
  sanitizeCustomNotes,
  sanitizeDisabledPresetDates,
} from '@/src/lib/calendar/presets';
import {
  collectCalendarMediaUrls,
  computeCalendarPages,
  isSafeCalendarImageSrc,
  renderCalendarPageToCanvas,
  type RenderedDateHitbox,
} from '@/src/lib/calendar/sheet-renderer';
import { exportCalendarToPdf300Dpi } from '@/src/lib/calendar/pdf-exporter';
import {
  CALENDAR_QUICK_PRESETS,
  DEFAULT_CALENDAR_CONFIG,
  createCalendarStarterConfig,
  normalizeCalendarConfig,
  type CalendarStarterId,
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
import { getTemplateKind, type TemplateKind, type TemplateRecord } from '@/src/types/template';
import {
  buildCalendarEditorRoute,
  buildCertificateEditorRoute,
  buildPhotoEditorRoute,
  type AppNavigate,
  type CalendarEditorTab,
} from '@/src/lib/routing/app-routes';

const MAX_PROJECT_TITLE_LEN = 120;
const MAX_SHEET_TITLE_LEN = 120;
const MAX_SHEET_SUBTITLE_LEN = 160;
const MAX_NOTE_LABEL_LEN = 80;
const MAX_NOTE_DETAIL_LEN = 300;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const NOTE_CATEGORY_LABELS: Record<DateNoteCategory, string> = {
  national: 'Hari Besar',
  school: 'Sekolah',
  personal: 'Pribadi',
};

const NOTE_COLOR_SWATCHES: { hex: string; label: string }[] = [
  { hex: '#DC2626', label: 'Merah' },
  { hex: '#2563EB', label: 'Biru' },
  { hex: '#059669', label: 'Hijau' },
  { hex: '#7C3AED', label: 'Ungu' },
  { hex: '#EA580C', label: 'Oranye' },
  { hex: '#0D9488', label: 'Teal' },
  { hex: '#C026D3', label: 'Magenta' },
  { hex: '#475569', label: 'Abu-abu' },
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
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toast = useUiStore((s) => s.toast);

  const user = useAccountStore((s) => s.user);
  const authReady = useAccountStore((s) => s.authReady);
  const signingIn = useAccountStore((s) => s.signingIn);
  const sessionError = useAccountStore((s) => s.sessionError);
  const clearSessionError = useAccountStore((s) => s.clearSessionError);
  const subscription = useAccountStore((s) => s.subscription);
  const pricing = useAccountStore((s) => s.pricing);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const refreshAccount = useAccountStore((s) => s.refreshAccount);
  const getCloudUsageBytes = useAccountStore((s) => s.getCloudUsageBytes);
  const isGracefulCloudReadOnly = useAccountStore((s) => s.isGracefulCloudReadOnly);

  const [record, setRecord] = useState<TemplateRecord | null>(null);
  const [loadStatus, setLoadStatus] = useState<
    'loading' | 'ready' | 'not-found' | 'wrong-kind' | 'error'
  >('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mismatchKind, setMismatchKind] = useState<TemplateKind | null>(null);
  const [retryTick, setRetryTick] = useState(0);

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
  const zoomModeRef = useRef<'fit' | 'manual'>('fit');
  const fitScaleRef = useRef(1);
  zoomModeRef.current = zoomMode;
  fitScaleRef.current = fitScale;

  // Preloaded media image cache
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imagesVersion, setImagesVersion] = useState(0);

  // Date editor modal & notes filter state
  const [editingDateIso, setEditingDateIso] = useState<string | null>(null);
  const [confirmDeleteNoteIso, setConfirmDeleteNoteIso] = useState<string | null>(null);
  const [noteLabel, setNoteLabel] = useState('');
  const [noteDetail, setNoteDetail] = useState('');
  const [noteCategory, setNoteCategory] = useState<DateNoteCategory>('personal');
  const [noteColor, setNoteColor] = useState('#2563EB');
  const [noteIsHoliday, setNoteIsHoliday] = useState(false);
  const [noteSearchQuery, setNoteSearchQuery] = useState('');
  const [noteCategoryFilter, setNoteCategoryFilter] = useState<'all' | DateNoteCategory>('all');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitboxesRef = useRef<RenderedDateHitbox[]>([]);
  const hydratedRef = useRef(false);
  const mountedRef = useRef(true);
  const saveTimerRef = useRef<number | null>(null);
  const recordRef = useRef<TemplateRecord | null>(null);
  recordRef.current = record;

  const dynamicYearOptions = useMemo(() => getDynamicCalendarYearOptions(), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Auto-close quota modal if user signs out
  useEffect(() => {
    if (!user && upgradeReason === 'cloud_full') {
      setUpgradeReason(null);
    }
  }, [user, upgradeReason]);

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
        name: title.trim().slice(0, MAX_PROJECT_TITLE_LEN) || 'Kalender Tanpa Judul',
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

  const buildUpdatedRecordRef = useRef(buildUpdatedRecord);
  buildUpdatedRecordRef.current = buildUpdatedRecord;

  // Load project from IndexedDB with wrong-kind & error protection
  useEffect(() => {
    let active = true;
    hydratedRef.current = false;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    setRecord(null);
    setLoadStatus('loading');
    setLoadError(null);
    setMismatchKind(null);
    setEditingTitle(false);
    setEditingDateIso(null);
    setConfirmDeleteNoteIso(null);
    setConfirmResetOpen(false);
    setUpgradeReason(null);
    setCustomLocaleDraft('');
    setNoteSearchQuery('');
    setNoteCategoryFilter('all');
    setIsSaving(false);

    storageRepo
      .getTemplate(templateId)
      .then((tpl) => {
        if (!active) return;
        if (!tpl) {
          setLoadStatus('not-found');
          return;
        }
        const kind = getTemplateKind(tpl);
        if (kind !== 'calendar') {
          setMismatchKind(kind);
          setLoadStatus('wrong-kind');
          return;
        }
        const proj = tpl.calendarProject;
        setRecord(tpl);
        setTitle(tpl.name || 'Kalender');
        setConfig(normalizeCalendarConfig(proj?.config));
        setCustomNotes(sanitizeCustomNotes(proj?.customNotes));
        setDisabledPresetDates(sanitizeDisabledPresetDates(proj?.disabledPresetDates));
        setIncludeSchoolPreset(Boolean(proj?.includeSchoolPreset));
        setPageIdx(0);
        setZoomMode('fit');
        hydratedRef.current = true;
        setLoadStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat proyek kalender dari penyimpanan lokal browser.'
        );
        setLoadStatus('error');
      });

    return () => {
      active = false;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        if (hydratedRef.current && recordRef.current) {
          const pending = buildUpdatedRecordRef.current(recordRef.current);
          void storageRepo.saveTemplate(pending).catch(() => {});
        }
      }
    };
  }, [templateId, retryTick]);

  const persistNow = useCallback(async (): Promise<TemplateRecord | null> => {
    const base = recordRef.current;
    if (!base || !hydratedRef.current) return null;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (mountedRef.current) setIsSaving(true);
    try {
      const updated = buildUpdatedRecordRef.current(base);
      await storageRepo.saveTemplate(updated);
      recordRef.current = updated;
      if (mountedRef.current) setRecord(updated);
      return updated;
    } catch {
      if (mountedRef.current) {
        toast('Gagal menyimpan perubahan ke penyimpanan lokal browser.', 'error');
      }
      return null;
    } finally {
      if (mountedRef.current) setIsSaving(false);
    }
  }, [toast]);

  // Debounced auto-save to IndexedDB
  useEffect(() => {
    const base = recordRef.current;
    if (!base || !hydratedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setIsSaving(true);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const latestBase = recordRef.current;
      if (!latestBase || !hydratedRef.current) {
        if (mountedRef.current) setIsSaving(false);
        return;
      }
      const updated = buildUpdatedRecordRef.current(latestBase);
      void storageRepo
        .saveTemplate(updated)
        .then(() => {
          recordRef.current = updated;
        })
        .catch(() => {
          if (mountedRef.current) {
            toast('Penyimpanan otomatis lokal gagal. Coba simpan ulang atau periksa ruang browser.', 'error');
          }
        })
        .finally(() => {
          if (mountedRef.current) setIsSaving(false);
        });
    }, 450);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [title, config, customNotes, disabledPresetDates, includeSchoolPreset, toast]);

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
      if (!recordRef.current || exporting) return;
      setConfig((prev) => ({
        ...prev,
        media: updater(getEffectiveCalendarMedia(prev)),
      }));
    },
    [exporting]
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

  // Preload calendar media images & header logo into cache (scheme-validated)
  const mediaUrlsKey = useMemo(() => collectCalendarMediaUrls(config).join('|'), [config]);
  useEffect(() => {
    let active = true;
    const urls = mediaUrlsKey ? mediaUrlsKey.split('|').filter(isSafeCalendarImageSrc) : [];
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
      img.onerror = () => {
        imageCacheRef.current.delete(src);
      };
      img.src = src;
    });

    return () => {
      active = false;
    };
  }, [mediaUrlsKey]);

  // Observe canvas viewport dimensions for Auto-Fit Zoom
  useEffect(() => {
    if (loadStatus !== 'ready') return;
    const el = canvasViewportRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadStatus]);

  const BASE_PX_PER_MM = 3.2;
  const baseCanvasWidthPx = Math.max(1, paperDims.widthMm * BASE_PX_PER_MM);
  const baseCanvasHeightPx = Math.max(1, paperDims.heightMm * BASE_PX_PER_MM);

  useEffect(() => {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    const availW = Math.max(120, viewportSize.width - 32);
    const availH = Math.max(120, viewportSize.height - 32);
    const nextFit = Math.min(availW / baseCanvasWidthPx, availH / baseCanvasHeightPx);
    setFitScale(Math.max(0.25, Math.min(2.5, nextFit)));
  }, [viewportSize, baseCanvasWidthPx, baseCanvasHeightPx]);

  const effectiveZoom = zoomMode === 'fit' ? fitScale : zoomScale;
  const displayWidthPx = Math.max(1, Math.round(baseCanvasWidthPx * effectiveZoom));
  const displayHeightPx = Math.max(1, Math.round(baseCanvasHeightPx * effectiveZoom));

  const handleZoomStep = useCallback((delta: number) => {
    const wasFit = zoomModeRef.current === 'fit';
    const currentFit = fitScaleRef.current;
    zoomModeRef.current = 'manual';
    setZoomMode('manual');
    setZoomScale((prev) => {
      const base = wasFit ? currentFit : prev;
      return Math.max(0.35, Math.min(3.0, Math.round((base + delta) * 100) / 100));
    });
  }, []);

  // Ctrl/Cmd + Wheel zoom inside canvas viewport (stable single listener via refs)
  useEffect(() => {
    if (loadStatus !== 'ready') return;
    const el = canvasViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const wasFit = zoomModeRef.current === 'fit';
      const currentFit = fitScaleRef.current;
      zoomModeRef.current = 'manual';
      setZoomMode('manual');
      setZoomScale((prev) => {
        const base = wasFit ? currentFit : prev;
        return Math.max(0.35, Math.min(3.0, Math.round((base + delta) * 100) / 100));
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [loadStatus]);

  useEffect(() => {
    if (loadStatus !== 'ready') return;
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
  }, [loadStatus, config, currentPage, paperDims, editingDateIso, imagesVersion]);

  const closeDateEditor = useCallback(() => {
    setEditingDateIso(null);
    setNoteLabel('');
    setNoteDetail('');
    setNoteIsHoliday(false);
  }, []);

  const jumpToDatePage = useCallback(
    (iso: string) => {
      if (!isValidIsoDate(iso)) return;
      const [yStr, mStr] = iso.split('-');
      const targetYear = parseInt(yStr, 10);
      const targetMonth = parseInt(mStr, 10);
      const idx = pages.findIndex((p) =>
        p.months.some((m) => m.year === targetYear && m.month === targetMonth)
      );
      if (idx !== -1) setPageIdx(idx);
    },
    [pages]
  );

  const openDateEditor = useCallback(
    (iso: string) => {
      if (!isValidIsoDate(iso)) return;
      setEditingDateIso(iso);
      const existing = customNotes[iso];
      if (existing) {
        setNoteLabel(existing.label.slice(0, MAX_NOTE_LABEL_LEN));
        setNoteDetail((existing.note ?? '').slice(0, MAX_NOTE_DETAIL_LEN));
        setNoteCategory(existing.category);
        setNoteColor(HEX_COLOR_RE.test(existing.color) ? existing.color : '#2563EB');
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

  const handleDateEditorDateChange = useCallback(
    (nextIso: string) => {
      if (!isValidIsoDate(nextIso)) return;
      if (customNotes[nextIso]) {
        openDateEditor(nextIso);
        return;
      }
      const editingExisting = Boolean(editingDateIso && customNotes[editingDateIso]);
      if (editingExisting) {
        openDateEditor(nextIso);
        return;
      }
      // Creating a brand-new note: preserve user's unsaved draft when adjusting date
      setEditingDateIso(nextIso);
    },
    [customNotes, editingDateIso, openDateEditor]
  );

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!record || exporting) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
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
    if (!record || exporting) return;
    if (!editingDateIso || !isValidIsoDate(editingDateIso)) {
      toast('Tanggal catatan tidak valid.', 'error');
      return;
    }
    const trimmed = noteLabel.trim().slice(0, MAX_NOTE_LABEL_LEN);
    if (!trimmed) {
      toast('Isi label singkat untuk tanggal ini terlebih dahulu.', 'info');
      return;
    }
    const safeDetail = noteDetail.trim().slice(0, MAX_NOTE_DETAIL_LEN);
    const safeColor = HEX_COLOR_RE.test(noteColor) ? noteColor : '#2563EB';
    const safeCategory: DateNoteCategory =
      noteCategory === 'national' || noteCategory === 'school' || noteCategory === 'personal'
        ? noteCategory
        : 'personal';
    setCustomNotes((prev) => ({
      ...prev,
      [editingDateIso]: {
        dateIso: editingDateIso,
        label: trimmed,
        note: safeDetail || undefined,
        category: safeCategory,
        color: safeColor,
        isHoliday: Boolean(noteIsHoliday),
      },
    }));
    jumpToDatePage(editingDateIso);
    toast(`Catatan tanggal ${editingDateIso} tersimpan.`, 'success');
    closeDateEditor();
  };

  const handleDeleteCustomNote = (iso: string) => {
    if (!record || exporting || !isValidIsoDate(iso)) return;
    setCustomNotes((prev) => {
      if (!prev[iso]) return prev;
      const next = { ...prev };
      delete next[iso];
      return next;
    });
    if (confirmDeleteNoteIso === iso) setConfirmDeleteNoteIso(null);
    if (editingDateIso === iso) closeDateEditor();
    toast(`Catatan tanggal ${iso} dihapus.`, 'info');
  };

  const handleTogglePresetDisabled = (iso: string) => {
    if (!record || exporting || !isValidIsoDate(iso)) return;
    setDisabledPresetDates((prev) =>
      prev.includes(iso) ? prev.filter((d) => d !== iso) : [...prev, iso]
    );
  };

  const handleRestoreAllPresetDates = () => {
    if (!record || exporting || disabledPresetDates.length === 0) return;
    setDisabledPresetDates([]);
    toast('Semua event bawaan yang disembunyikan telah ditampilkan kembali.', 'info');
  };

  const handleSyncCloud = async () => {
    if (syncingCloud || signingIn || !record || !authReady) return;
    if (!user) {
      try {
        await signInWithGoogle();
        toast('Berhasil masuk. Klik tombol Cloud lagi untuk menyinkronkan kalender.', 'info');
      } catch {
        toast('Masuk dengan Google terlebih dahulu untuk Cloud Sync.', 'info');
      }
      return;
    }
    if (!user.emailVerified) {
      toast(
        'Email akun Google Anda belum terverifikasi. Verifikasi email terlebih dahulu untuk menyinkronkan ke Cloud.',
        'error'
      );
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
      if (mountedRef.current) {
        toast(`Kalender "${saved.name}" tersinkron ke Cloud.`, 'success');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan kalender ke Cloud.';
      toast(msg, 'error');
      if (msg.includes('Kuota') || msg.includes('baca-saja')) setUpgradeReason('cloud_full');
    } finally {
      if (mountedRef.current) setSyncingCloud(false);
    }
  };

  const handleExportPdf = async () => {
    if (exporting || !record) return;
    setExporting(true);
    setExportProgress(`Menyiapkan 1/${pages.length}...`);
    try {
      const blob = await exportCalendarToPdf300Dpi(config, allNotesMap, (cur, total) => {
        if (mountedRef.current) {
          setExportProgress(`${cur}/${total}`);
        }
      });
      const safeTitle =
        (title || `Kalender_${config.year}`)
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 60) || `Kalender_${config.year}`;
      triggerBlobDownload(blob, `${safeTitle}_300DPI.pdf`);
      if (mountedRef.current) {
        toast(
          `PDF kalender ${pages.length} halaman (300 DPI, tanpa watermark) siap dicetak.`,
          'success'
        );
      }
    } catch (err) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Gagal mengekspor PDF kalender.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setExporting(false);
        setExportProgress('');
      }
    }
  };

  const handleCommitTitle = () => {
    const trimmed = titleDraft.trim().slice(0, MAX_PROJECT_TITLE_LEN);
    if (trimmed) {
      setTitle(trimmed);
    } else if (titleDraft !== title) {
      toast('Nama proyek tidak boleh kosong.', 'info');
    }
    setEditingTitle(false);
  };

  const handleResetAll = () => {
    if (exporting || syncingCloud) return;
    setConfig(createCalendarStarterConfig('yearly_id_hijri_java'));
    setCustomNotes({});
    setDisabledPresetDates([]);
    setIncludeSchoolPreset(false);
    setPageIdx(0);
    setZoomMode('fit');
    setCustomLocaleDraft('');
    setNoteSearchQuery('');
    setNoteCategoryFilter('all');
    setConfirmDeleteNoteIso(null);
    closeDateEditor();
    setConfirmResetOpen(false);
    toast('Pengaturan dan catatan kalender dikembalikan ke bawaan.', 'info');
  };

  const editingInfo = useMemo(() => {
    if (!editingDateIso || !isValidIsoDate(editingDateIso)) return null;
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

  const calendarPeriodBounds = useMemo(() => {
    const firstMonth = pages[0]?.months[0];
    const lastPage = pages[pages.length - 1];
    const lastMonth = lastPage?.months[lastPage.months.length - 1];
    if (!firstMonth || !lastMonth) {
      return {
        minIso: `${config.year}-01-01`,
        maxIso: `${effectiveSpan === 'academic' ? config.year + 1 : config.year}-12-31`,
      };
    }
    const lastDay = new Date(Date.UTC(lastMonth.year, lastMonth.month, 0)).getUTCDate();
    return {
      minIso: `${firstMonth.year}-${pad2(firstMonth.month)}-01`,
      maxIso: `${lastMonth.year}-${pad2(lastMonth.month)}-${pad2(lastDay)}`,
    };
  }, [pages, config.year, effectiveSpan]);

  const defaultAddDateIso = useMemo(() => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const pageMonths = currentPage?.months ?? [];
    if (
      pageMonths.some(
        (m) => m.year === now.getFullYear() && m.month === now.getMonth() + 1
      )
    ) {
      return todayIso;
    }
    const firstVisible = pageMonths[0];
    if (firstVisible) {
      return `${firstVisible.year}-${pad2(firstVisible.month)}-15`;
    }
    return effectiveSpan === 'academic' ? `${config.year}-07-15` : `${config.year}-01-15`;
  }, [currentPage, config.year, effectiveSpan]);

  const customNotesList = useMemo(
    () => Object.values(customNotes).sort((a, b) => a.dateIso.localeCompare(b.dateIso)),
    [customNotes]
  );

  const filteredCustomNotes = useMemo(() => {
    const q = noteSearchQuery.trim().toLowerCase();
    return customNotesList.filter((item) => {
      if (noteCategoryFilter !== 'all' && item.category !== noteCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.dateIso.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        (item.note ?? '').toLowerCase().includes(q)
      );
    });
  }, [customNotesList, noteCategoryFilter, noteSearchQuery]);

  const { activePresetCount, hiddenPresetItems } = useMemo(() => {
    const disabledSet = new Set(disabledPresetDates);
    const hidden: DateNoteRecord[] = [];
    let activeCount = 0;
    for (const [iso, rec] of Object.entries(presetNotes)) {
      if (iso < calendarPeriodBounds.minIso || iso > calendarPeriodBounds.maxIso) continue;
      if (disabledSet.has(iso)) {
        hidden.push(rec);
      } else {
        activeCount += 1;
      }
    }
    hidden.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    return { activePresetCount: activeCount, hiddenPresetItems: hidden };
  }, [presetNotes, disabledPresetDates, calendarPeriodBounds]);

  const pendingDeleteNote = confirmDeleteNoteIso ? customNotes[confirmDeleteNoteIso] ?? null : null;

  const sectionTabs: { id: typeof section; label: string; icon: typeof CalendarDays }[] = [
    { id: 'format', label: 'Format', icon: CalendarDays },
    { id: 'calendar', label: 'Sistem', icon: Globe2 },
    { id: 'notes', label: 'Agenda', icon: BookOpen },
    { id: 'media', label: 'Gambar', icon: ImageIcon },
    { id: 'design', label: 'Cetak', icon: Palette },
  ];

  if (loadStatus === 'loading') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#F6F6F4] p-6 text-zinc-600 dark:bg-[#0D1015] dark:text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400" />
        <span className="text-sm font-medium">Memuat studio kalender...</span>
      </div>
    );
  }

  if (loadStatus === 'error') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Gagal Memuat Proyek Kalender
        </h1>
        <p className="max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          {loadError || 'Terjadi kendala saat membaca penyimpanan lokal browser.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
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

  if (loadStatus === 'wrong-kind' && mismatchKind) {
    const targetRoute =
      mismatchKind === 'certificate'
        ? buildCertificateEditorRoute(templateId, 'design')
        : buildPhotoEditorRoute(templateId, 'photos');
    const kindLabel = mismatchKind === 'certificate' ? 'Sertifikat / Piagam' : 'Layout Pas Foto';
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <CalendarDays className="h-10 w-10 text-zinc-400" />
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Jenis Proyek Berbeda
        </h1>
        <p className="max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          Proyek ini berjenis{' '}
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">{kindLabel}</span> dan
          tidak dapat dibuka di Generator Kalender agar data aslinya tetap aman.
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

  if (loadStatus === 'not-found') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#F6F6F4] p-6 text-center dark:bg-[#0D1015]">
        <CalendarDays className="h-10 w-10 text-zinc-400" />
        <h1 className="mt-3 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Proyek kalender tidak ditemukan
        </h1>
        <p className="mt-1 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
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

  const activePaperLabel =
    config.paperPreset === 'custom'
      ? `Kustom (${Math.round(paperDims.widthMm)}×${Math.round(paperDims.heightMm)} mm)`
      : `${config.paperPreset.toUpperCase()} ${config.orientation === 'landscape' ? 'Landscape' : 'Portrait'}`;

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
              aria-label="Kembali ke Studio"
              className="group flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
                    maxLength={MAX_PROJECT_TITLE_LEN}
                    aria-label="Nama proyek kalender"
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
                        setTitleDraft(title);
                        setEditingTitle(false);
                      }
                    }}
                    className="h-8 w-full min-w-0 rounded-md border border-indigo-500 bg-white px-2 text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    aria-label="Simpan nama proyek"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleCommitTitle}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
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
                  className="block max-w-full truncate rounded-md px-1.5 py-1 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {title}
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
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setSection(tab.id)}
                  className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:h-9 sm:w-9 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              disabled={!authReady || syncingCloud || signingIn || !record}
              onClick={() => void handleSyncCloud()}
              aria-label="Sinkronkan kalender ke Cloud"
              title="Simpan / perbarui kalender di Cloud myCertiCraft"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:h-9 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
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
              onClick={() => void handleExportPdf()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:h-9 sm:px-3.5"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="font-mono tabular-nums">{exportProgress || 'PDF...'}</span>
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
          <nav
            aria-label="Navigasi Panel Kalender"
            className="grid grid-cols-5 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900"
          >
            {sectionTabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setSection(tab.id)}
                  className={`flex h-9 items-center justify-center gap-1 rounded-md px-1 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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

      {/* Session expiry / auth warning banner */}
      {sessionError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">{sessionError}</span>
          </div>
          <button
            type="button"
            onClick={clearSessionError}
            aria-label="Tutup peringatan sesi"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Full-Screen Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left Settings Sidebar */}
        <aside className="max-h-[46dvh] shrink-0 overflow-y-auto overscroll-contain border-b border-zinc-200 bg-white sm:max-h-[44dvh] lg:max-h-none lg:w-[340px] lg:border-r lg:border-b-0 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="space-y-4 p-4">
            {section === 'format' && (
              <>
                <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200/80 pb-3 dark:border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Format &amp; Struktur
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                      {pages.length} halaman · {activePaperLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('design')}
                    className="shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    Ubah kertas
                  </button>
                </div>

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
                      const presetId = e.target.value as CalendarStarterId;
                      const presetMeta = CALENDAR_QUICK_PRESETS.find((p) => p.id === presetId);
                      const nextCfg = createCalendarStarterConfig(presetId, config.year);
                      setConfig((prev) => {
                        const preservedPerPage = getEffectiveMonthsPerPage(prev);
                        const nextSpan = getEffectiveCalendarSpan(nextCfg);
                        const syncedMode: CalendarConfig['mode'] =
                          nextSpan === 'academic'
                            ? 'academic'
                            : preservedPerPage === 12
                            ? 'yearly'
                            : preservedPerPage === 1
                            ? 'monthly'
                            : 'desk_cards';
                        return {
                          ...nextCfg,
                          mode: syncedMode,
                          monthsPerPage: preservedPerPage,
                          deskCardsPerSheet: preservedPerPage === 3 ? 3 : 2,
                          media: getEffectiveCalendarMedia(prev),
                        };
                      });
                      setPageIdx(0);
                      setIncludeSchoolPreset(presetId === 'academic_school');
                      if (presetMeta) {
                        toast(`Preset "${presetMeta.label}" diterapkan.`, 'info');
                      }
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {CALENDAR_QUICK_PRESETS.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Menyesuaikan judul bawaan, tema, dan agenda tanpa menghapus foto atau jumlah bulan per halaman.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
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
                        if (
                          nextCount !== 1 &&
                          nextCount !== 2 &&
                          nextCount !== 3 &&
                          nextCount !== 4 &&
                          nextCount !== 6 &&
                          nextCount !== 12
                        ) {
                          return;
                        }
                        setConfig((prev) => {
                          const span = getEffectiveCalendarSpan(prev);
                          return {
                            ...prev,
                            monthsPerPage: nextCount,
                            deskCardsPerSheet: nextCount === 3 ? 3 : 2,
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
                      className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      {CALENDAR_MONTHS_PER_PAGE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      Menghasilkan {pages.length} lembar cetak ({effectiveMonthsPerPage} bulan/halaman).
                    </p>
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
                        if (Number.isInteger(nextYear) && nextYear >= 1970 && nextYear <= 2100) {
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
                      className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs font-semibold tabular-nums text-zinc-800 focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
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
                    <p className="mt-1 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      {effectiveSpan === 'academic'
                        ? `Periode Juli ${config.year} – Juni ${config.year + 1}`
                        : `Periode Januari – Desember ${config.year}`}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="calendar-sheet-title"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Judul pada Lembar Kalender
                    </label>
                    {config.title.length >= MAX_SHEET_TITLE_LEN - 20 && (
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {config.title.length}/{MAX_SHEET_TITLE_LEN}
                      </span>
                    )}
                  </div>
                  <input
                    id="calendar-sheet-title"
                    type="text"
                    maxLength={MAX_SHEET_TITLE_LEN}
                    value={config.title}
                    onChange={(e) =>
                      updateConfig('title', e.target.value.slice(0, MAX_SHEET_TITLE_LEN))
                    }
                    placeholder="Contoh: Kalender SMA Negeri 1 2026/2027"
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="calendar-sheet-subtitle"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Subjudul / Keterangan
                    </label>
                    {config.subtitle.length >= MAX_SHEET_SUBTITLE_LEN - 25 && (
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {config.subtitle.length}/{MAX_SHEET_SUBTITLE_LEN}
                      </span>
                    )}
                  </div>
                  <input
                    id="calendar-sheet-subtitle"
                    type="text"
                    maxLength={MAX_SHEET_SUBTITLE_LEN}
                    value={config.subtitle}
                    onChange={(e) =>
                      updateConfig('subtitle', e.target.value.slice(0, MAX_SHEET_SUBTITLE_LEN))
                    }
                    placeholder="Contoh: Masehi · Hijriyah · Pasaran Jawa"
                    className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>

                <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <button
                    type="button"
                    disabled={exporting || syncingCloud}
                    onClick={() => setConfirmResetOpen(true)}
                    className="-ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset ke bawaan
                  </button>
                </div>
              </>
            )}

            {section === 'calendar' && (() => {
              const isPresetLocale = LOCALE_PRESETS.some((p) => p.code === config.locale);
              const rtlActive = isRtlLocale(config.locale);
              const isCompactLayout = effectiveMonthsPerPage >= 6;
              const sampleMonth = getLocalizedMonthName(config.year, 1, config.locale);
              const sampleWeekdays = getLocalizedWeekdayNames(config.locale, config.weekStart, 'short')
                .slice(0, 3)
                .map((d) => d.label)
                .join(', ');

              const handleApplyCustomLocale = (e: React.FormEvent) => {
                e.preventDefault();
                const normalized = normalizeBcp47Locale(customLocaleDraft);
                if (!normalized) {
                  toast('Kode bahasa BCP-47 tidak valid. Contoh yang benar: nl-NL, hi-IN, atau en-GB.', 'error');
                  return;
                }
                updateConfig('locale', normalized);
                setCustomLocaleDraft('');
                toast(`Bahasa kalender diubah ke ${normalized}.`, 'info');
              };

              return (
                <>
                  <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200 pb-2.5 dark:border-zinc-800">
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Sistem Kalender
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        Bahasa, aturan minggu, Hijriyah, dan Pasaran Jawa.
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                      {config.locale}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="calendar-locale-select"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Bahasa Nama Bulan &amp; Hari
                      </label>
                      {rtlActive && (
                        <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                          Arah teks RTL
                        </span>
                      )}
                    </div>
                    <select
                      id="calendar-locale-select"
                      value={isPresetLocale ? config.locale : '__custom__'}
                      onChange={(e) => {
                        const next = normalizeBcp47Locale(e.target.value);
                        if (next) updateConfig('locale', next);
                      }}
                      className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      {LOCALE_PRESETS.map((loc) => (
                        <option key={loc.code} value={loc.code}>
                          {loc.nativeLabel} ({loc.code})
                        </option>
                      ))}
                      {!isPresetLocale && (
                        <option value="__custom__">Kustom ({config.locale})</option>
                      )}
                    </select>
                    <p
                      dir={rtlActive ? 'rtl' : 'ltr'}
                      className="mt-1.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400"
                    >
                      Contoh: {sampleMonth} · {sampleWeekdays}…
                    </p>
                    <form onSubmit={handleApplyCustomLocale} className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={customLocaleDraft}
                        onChange={(e) => setCustomLocaleDraft(e.target.value)}
                        maxLength={35}
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-label="Kode bahasa BCP-47 kustom"
                        placeholder="Kode BCP-47 lain (mis. nl-NL, hi-IN)"
                        className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                      />
                      <button
                        type="submit"
                        disabled={!customLocaleDraft.trim()}
                        className="h-10 shrink-0 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 sm:h-9 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Pakai
                      </button>
                    </form>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="calendar-week-start"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Awal Minggu
                      </label>
                      <select
                        id="calendar-week-start"
                        value={config.weekStart}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (parsed === 0 || parsed === 1 || parsed === 6) {
                            updateConfig('weekStart', parsed);
                          }
                        }}
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <option value={0}>Minggu</option>
                        <option value={1}>Senin</option>
                        <option value={6}>Sabtu</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="calendar-weekend-pattern"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                      >
                        Akhir Pekan
                      </label>
                      <select
                        id="calendar-weekend-pattern"
                        value={config.weekendPattern}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'sun' || v === 'sat_sun' || v === 'fri_sat') {
                            updateConfig('weekendPattern', v);
                          }
                        }}
                        className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <option value="sun">Minggu saja</option>
                        <option value="sat_sun">Sabtu – Minggu</option>
                        <option value="fri_sat">Jumat – Sabtu</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <label className="flex min-h-[38px] cursor-pointer items-center justify-between gap-3 py-1 text-xs sm:min-h-[32px]">
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        Tampilkan Kalender Hijriyah
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showHijri}
                        onChange={(e) => updateConfig('showHijri', e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-indigo-600"
                      />
                    </label>
                    {config.showHijri && (
                      <div className="space-y-1.5 border-l-2 border-zinc-200 pl-3 dark:border-zinc-800">
                        <div className="flex items-center justify-between gap-2 py-1 text-xs">
                          <span className="text-zinc-600 dark:text-zinc-400">Koreksi Hilal</span>
                          <div
                            role="group"
                            aria-label="Koreksi Hilal"
                            className="inline-flex rounded-md bg-zinc-100 p-0.5 dark:bg-zinc-800"
                          >
                            {([-1, 0, 1] as const).map((off) => (
                              <button
                                key={off}
                                type="button"
                                aria-pressed={config.hijriOffset === off}
                                onClick={() => updateConfig('hijriOffset', off)}
                                className={`h-9 rounded px-2.5 font-mono text-[11px] font-medium tabular-nums sm:h-7 sm:px-2 ${
                                  config.hijriOffset === off
                                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                                }`}
                              >
                                {off > 0 ? `+${off}` : off} hr
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 py-1 text-xs text-zinc-600 sm:min-h-[30px] dark:text-zinc-400">
                          <span>Nama bulan aksara Arab</span>
                          <input
                            type="checkbox"
                            checked={config.hijriUseArabicNames}
                            onChange={(e) => updateConfig('hijriUseArabicNames', e.target.checked)}
                            className="h-4 w-4 shrink-0 accent-indigo-600 sm:h-3.5 sm:w-3.5"
                          />
                        </label>
                      </div>
                    )}

                    <label className="flex min-h-[38px] cursor-pointer items-center justify-between gap-3 py-1 text-xs sm:min-h-[32px]">
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        Tampilkan Kalender Jawa (Pasaran)
                      </span>
                      <input
                        type="checkbox"
                        checked={config.showJavanese}
                        onChange={(e) => updateConfig('showJavanese', e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-indigo-600"
                      />
                    </label>
                    {config.showJavanese && (
                      <div className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-800">
                        <label className="flex min-h-[36px] cursor-pointer items-center justify-between gap-3 py-1 text-xs text-zinc-600 sm:min-h-[30px] dark:text-zinc-400">
                          <span>Sertakan nama Wuku</span>
                          <input
                            type="checkbox"
                            checked={config.showWuku}
                            onChange={(e) => updateConfig('showWuku', e.target.checked)}
                            className="h-4 w-4 shrink-0 accent-indigo-600 sm:h-3.5 sm:w-3.5"
                          />
                        </label>
                        {config.showWuku && isCompactLayout && (
                          <p className="pb-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                            Wuku tampil pada tata letak 1–4 bulan per halaman.{' '}
                            <button
                              type="button"
                              onClick={() => setSection('format')}
                              className="font-medium text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                            >
                              Ubah di Format
                            </button>
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <label className="flex min-h-[38px] cursor-pointer items-center justify-between gap-3 py-1 text-xs sm:min-h-[32px]">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          Nomor Minggu (ISO)
                        </span>
                        <input
                          type="checkbox"
                          checked={config.showWeekNumbers}
                          onChange={(e) => updateConfig('showWeekNumbers', e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-indigo-600"
                        />
                      </label>
                      {config.showWeekNumbers && isCompactLayout && (
                        <p className="pb-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                          Kolom nomor minggu tampil pada tata letak 1–4 bulan per halaman.{' '}
                          <button
                            type="button"
                            onClick={() => setSection('format')}
                            className="font-medium text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                          >
                            Ubah di Format
                          </button>
                        </p>
                      )}
                    </div>
                  </div>
                </>
              );
            })()}

            {section === 'notes' && (
              <>
                <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200 pb-2.5 dark:border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Libur &amp; Catatan
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Hari libur otomatis, agenda sekolah, dan catatan tanggal.
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                    {activePresetCount} bawaan · {customNotesList.length} kustom
                  </span>
                </div>

                <div>
                  <span
                    id="calendar-holiday-preset-label"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Preset Hari Libur Otomatis
                  </span>
                  <div
                    role="group"
                    aria-labelledby="calendar-holiday-preset-label"
                    className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900"
                  >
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
                        aria-pressed={config.holidayPreset === h.id}
                        onClick={() => updateConfig('holidayPreset', h.id)}
                        className={`h-10 rounded-md text-xs font-medium whitespace-nowrap transition-colors sm:h-8 ${
                          config.holidayPreset === h.id
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-zinc-200 p-3 transition-colors hover:bg-zinc-50/70 dark:border-zinc-800 dark:hover:bg-zinc-900/50">
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Agenda Sekolah / Madrasah
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      MPLS/Matsama, STS/PTS, SAS/PAS, Ujian Sekolah, Rapor, dan Libur Semester.
                    </span>
                    {includeSchoolPreset && effectiveSpan === 'gregorian' && (
                      <span className="mt-1 block text-[11px] text-indigo-600 dark:text-indigo-400">
                        Jadwal akademik mencakup Juli {config.year} – Juni {config.year + 1}.
                      </span>
                    )}
                  </div>
                  <input
                    type="checkbox"
                    checked={includeSchoolPreset}
                    onChange={(e) => setIncludeSchoolPreset(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <label className="flex min-h-[38px] cursor-pointer items-center justify-between gap-3 py-1 text-xs sm:min-h-[32px]">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    Tampilkan Panel Legenda &amp; Agenda
                  </span>
                  <input
                    type="checkbox"
                    checked={config.showLegend}
                    onChange={(e) => updateConfig('showLegend', e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Catatan Kustom{' '}
                      <span className="font-mono font-normal text-zinc-500 tabular-nums">
                        ({customNotesList.length})
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => openDateEditor(defaultAddDateIso)}
                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium whitespace-nowrap text-zinc-800 hover:bg-zinc-50 disabled:opacity-45 sm:h-8 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah
                    </button>
                  </div>

                  {customNotesList.length === 0 ? (
                    <div className="mt-2.5 rounded-lg border border-dashed border-zinc-200 px-3 py-4 text-center dark:border-zinc-800">
                      <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Belum ada catatan kustom
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                        Klik tanggal langsung di pratinjau kanvas atau tekan tombol Tambah untuk menandai acara khusus.
                      </p>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => openDateEditor(defaultAddDateIso)}
                        className="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45 sm:h-8"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Catatan Pertama
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        Klik baris di bawah atau tanggal di kanvas untuk menyunting.
                      </p>

                      {(customNotesList.length >= 3 || noteSearchQuery || noteCategoryFilter !== 'all') && (
                        <div className="mt-2.5 space-y-2">
                          <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                            <input
                              type="text"
                              value={noteSearchQuery}
                              onChange={(e) => setNoteSearchQuery(e.target.value)}
                              aria-label="Cari catatan kustom"
                              placeholder="Cari tanggal atau judul agenda..."
                              className="h-9 w-full rounded-lg border border-zinc-200 bg-white pr-8 pl-8 text-xs focus:border-indigo-500 focus:outline-none sm:h-8 dark:border-zinc-700 dark:bg-zinc-900"
                            />
                            {noteSearchQuery && (
                              <button
                                type="button"
                                aria-label="Hapus pencarian catatan"
                                onClick={() => setNoteSearchQuery('')}
                                className="absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <div
                            role="group"
                            aria-label="Filter kategori catatan"
                            className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-900"
                          >
                            {(
                              [
                                { id: 'all', label: 'Semua' },
                                { id: 'school', label: 'Sekolah' },
                                { id: 'personal', label: 'Pribadi' },
                                { id: 'national', label: 'Libur' },
                              ] as const
                            ).map((cat) => (
                              <button
                                key={cat.id}
                                type="button"
                                aria-pressed={noteCategoryFilter === cat.id}
                                onClick={() => setNoteCategoryFilter(cat.id)}
                                className={`h-8 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors sm:h-7 ${
                                  noteCategoryFilter === cat.id
                                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                                }`}
                              >
                                {cat.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {filteredCustomNotes.length === 0 ? (
                        <div className="mt-2.5 rounded-lg border border-zinc-200 px-3 py-3 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                          <p>Tidak ada catatan yang cocok dengan filter.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setNoteSearchQuery('');
                              setNoteCategoryFilter('all');
                            }}
                            className="mt-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            Reset filter
                          </button>
                        </div>
                      ) : (
                        <ul className="mt-2.5 max-h-[320px] divide-y divide-zinc-200 overflow-y-auto overscroll-contain pr-0.5 text-xs dark:divide-zinc-800">
                          {filteredCustomNotes.map((n) => {
                            const outOfPeriod =
                              n.dateIso < calendarPeriodBounds.minIso ||
                              n.dateIso > calendarPeriodBounds.maxIso;
                            return (
                              <li
                                key={n.dateIso}
                                className="flex items-center justify-between gap-2 py-2"
                              >
                                <button
                                  type="button"
                                  disabled={exporting}
                                  onClick={() => {
                                    jumpToDatePage(n.dateIso);
                                    openDateEditor(n.dateIso);
                                  }}
                                  className="min-w-0 flex-1 rounded-md py-0.5 text-left transition-colors hover:text-indigo-600 disabled:opacity-50 dark:hover:text-indigo-400"
                                >
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-xs"
                                      style={{ backgroundColor: n.color }}
                                      aria-hidden="true"
                                    />
                                    <span className="font-mono tabular-nums">{n.dateIso}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{NOTE_CATEGORY_LABELS[n.category]}</span>
                                    {n.isHoliday && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-medium text-red-600 dark:text-red-400">
                                          Libur
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate font-medium text-zinc-800 dark:text-zinc-200">
                                    {n.label}
                                  </div>
                                  {n.note && (
                                    <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                      {n.note}
                                    </div>
                                  )}
                                  {outOfPeriod && (
                                    <div className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                                      Di luar periode kalender aktif
                                    </div>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={exporting}
                                  aria-label={`Hapus catatan ${n.label} pada ${n.dateIso}`}
                                  title="Hapus catatan"
                                  onClick={() => setConfirmDeleteNoteIso(n.dateIso)}
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 sm:h-7 sm:w-7 dark:hover:bg-red-950/30"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </>
                  )}
                </div>

                {hiddenPresetItems.length > 0 && (
                  <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Event Bawaan Disembunyikan{' '}
                        <span className="font-mono font-normal text-zinc-500 tabular-nums">
                          ({hiddenPresetItems.length})
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={handleRestoreAllPresetDates}
                        className="text-[11px] font-medium text-indigo-600 hover:underline disabled:opacity-45 dark:text-indigo-400"
                      >
                        Tampilkan semua
                      </button>
                    </div>
                    <ul className="mt-2 max-h-[160px] divide-y divide-zinc-200 overflow-y-auto overscroll-contain text-xs dark:divide-zinc-800">
                      {hiddenPresetItems.map((ev) => (
                        <li
                          key={ev.dateIso}
                          className="flex items-center justify-between gap-2 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                              {ev.dateIso}
                            </span>
                            <div className="truncate text-zinc-600 line-through dark:text-zinc-400">
                              {ev.label}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => handleTogglePresetDisabled(ev.dateIso)}
                            className="h-8 shrink-0 rounded-md border border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-45 sm:h-7 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            Tampilkan
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            {section === 'media' && (
              <CalendarMediaTab
                config={config}
                pages={pages}
                activePageIdx={safePageIdx}
                imageCache={imageCacheRef.current}
                imagesVersion={imagesVersion}
                disabled={exporting || syncingCloud}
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
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/85 px-3 py-2 text-xs backdrop-blur sm:px-4 dark:border-zinc-800 dark:bg-zinc-950/75">
            <div className="min-w-0 text-zinc-600 dark:text-zinc-400">
              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                {Math.round(paperDims.widthMm)}×{Math.round(paperDims.heightMm)} mm
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="tabular-nums">{pages.length} hal.</span>
              <span className="hidden md:inline">
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>Klik tanggal untuk menambah agenda · Gratis tanpa watermark</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {pages.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePageIdx <= 0}
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 sm:h-7 sm:w-7 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-xs font-medium tabular-nums">
                    {safePageIdx + 1}/{pages.length}
                  </span>
                  <button
                    type="button"
                    disabled={safePageIdx >= pages.length - 1}
                    onClick={() => setPageIdx((p) => Math.min(pages.length - 1, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 disabled:opacity-40 sm:h-7 sm:w-7 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Zoom controls (matching PhotoLayoutEditorPage) */}
              <div
                className={`flex items-center gap-1 ${
                  pages.length > 1 ? 'border-l border-zinc-200 pl-2 dark:border-zinc-800' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep(-0.15)}
                  title="Perkecil tampilan (Ctrl + Scroll)"
                  aria-label="Perkecil tampilan"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 sm:h-7 sm:w-7 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    zoomModeRef.current = 'manual';
                    setZoomMode('manual');
                    setZoomScale(1);
                  }}
                  title="Reset zoom ke 100%"
                  aria-label={`Zoom ${Math.round(effectiveZoom * 100)}%, klik untuk reset ke 100%`}
                  className="h-8 min-w-[46px] rounded-md border border-zinc-200 bg-white px-1.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-700 hover:bg-zinc-50 sm:h-7 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {Math.round(effectiveZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomStep(0.15)}
                  title="Perbesar tampilan (Ctrl + Scroll)"
                  aria-label="Perbesar tampilan"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 sm:h-7 sm:w-7 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    zoomModeRef.current = 'fit';
                    setZoomMode('fit');
                  }}
                  title="Pas dengan layar"
                  aria-pressed={zoomMode === 'fit'}
                  className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors sm:h-7 ${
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
            className="flex min-h-0 flex-1 overflow-auto p-3 sm:p-6"
          >
            <div className="m-auto shrink-0">
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                style={{ width: displayWidthPx, height: displayHeightPx }}
                title="Klik tanggal untuk menambah atau menyunting catatan"
                className="block cursor-pointer touch-manipulation rounded-sm bg-white shadow-xl ring-1 ring-black/10"
              />
            </div>
          </div>
        </main>
      </div>

      {/* Modal Editor Catatan Per Tanggal */}
      <Modal
        open={Boolean(editingDateIso)}
        onClose={closeDateEditor}
        title={`Catatan Tanggal ${editingDateIso ?? ''}`}
        subtitle={
          editingInfo
            ? `${editingInfo.hijri.day} ${
                config.hijriUseArabicNames
                  ? editingInfo.hijri.monthNameAr
                  : editingInfo.hijri.monthName
              } ${editingInfo.hijri.year} H · ${editingInfo.jav.pasaran} (${editingInfo.jav.wuku})`
            : undefined
        }
        footer={
          <>
            {editingDateIso && editingInfo?.hasCustom && (
              <button
                type="button"
                disabled={exporting}
                onClick={() => setConfirmDeleteNoteIso(editingDateIso)}
                className="mr-auto h-10 rounded-lg border border-red-200 px-3 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-45 sm:h-9 dark:border-red-900/50 dark:hover:bg-red-950/30"
              >
                Hapus Catatan
              </button>
            )}
            <button
              type="button"
              onClick={closeDateEditor}
              className="h-10 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              form="calendar-note-form"
              disabled={exporting || !noteLabel.trim()}
              className="h-10 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 sm:h-9"
            >
              Simpan Catatan
            </button>
          </>
        }
      >
        <form id="calendar-note-form" onSubmit={handleSaveNote} className="space-y-4">
          {editingDateIso && (
            <div>
              <label
                htmlFor="calendar-note-date"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Tanggal Catatan
              </label>
              <input
                id="calendar-note-date"
                type="date"
                min="1970-01-01"
                max="2100-12-31"
                value={editingDateIso}
                onChange={(e) => handleDateEditorDateChange(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs tabular-nums focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950"
              />
              {(editingDateIso < calendarPeriodBounds.minIso ||
                editingDateIso > calendarPeriodBounds.maxIso) && (
                <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                  Tanggal ini berada di luar periode kalender aktif ({calendarPeriodBounds.minIso} s.d.{' '}
                  {calendarPeriodBounds.maxIso}), sehingga belum tampil pada lembar cetak saat ini.
                </p>
              )}
            </div>
          )}

          {editingInfo?.presetItem && editingDateIso && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
              <div className="min-w-0">
                <div className="text-[11px] text-zinc-500">Event Bawaan</div>
                <div
                  className={`font-medium ${
                    editingInfo.presetDisabled ? 'line-through opacity-50' : ''
                  }`}
                >
                  {editingInfo.presetItem.label}
                </div>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={() => handleTogglePresetDisabled(editingDateIso)}
                className="shrink-0 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-zinc-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
              >
                {editingInfo.presetDisabled ? 'Tampilkan' : 'Sembunyikan'}
              </button>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calendar-note-label"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Label Singkat
              </label>
              <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                {noteLabel.length}/{MAX_NOTE_LABEL_LEN}
              </span>
            </div>
            <input
              id="calendar-note-label"
              type="text"
              maxLength={MAX_NOTE_LABEL_LEN}
              required
              value={noteLabel}
              onChange={(e) => setNoteLabel(e.target.value.slice(0, MAX_NOTE_LABEL_LEN))}
              placeholder="Contoh: Rapat Wali Murid / Ujian Praktik"
              className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="calendar-note-detail"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Catatan Detail (Opsional)
              </label>
              {noteDetail.length > 0 && (
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  {noteDetail.length}/{MAX_NOTE_DETAIL_LEN}
                </span>
              )}
            </div>
            <textarea
              id="calendar-note-detail"
              rows={2}
              maxLength={MAX_NOTE_DETAIL_LEN}
              value={noteDetail}
              onChange={(e) => setNoteDetail(e.target.value.slice(0, MAX_NOTE_DETAIL_LEN))}
              placeholder="Ditampilkan pada panel agenda / legenda cetak..."
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="calendar-note-category"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Kategori
              </label>
              <select
                id="calendar-note-category"
                value={noteCategory}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'school' || v === 'personal' || v === 'national') {
                    setNoteCategory(v);
                  }
                }}
                className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="school">Agenda Sekolah</option>
                <option value="personal">Catatan Pribadi</option>
                <option value="national">Hari Besar / Libur</option>
              </select>
            </div>
            <div>
              <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Warna Penanda
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Pilih warna penanda">
                {NOTE_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    aria-label={`Warna ${sw.label}`}
                    aria-pressed={noteColor === sw.hex}
                    onClick={() => setNoteColor(sw.hex)}
                    className={`h-8 w-8 rounded-md border transition-transform sm:h-7 sm:w-7 ${
                      noteColor === sw.hex
                        ? 'scale-105 border-zinc-900 ring-2 ring-indigo-500/40 dark:border-white'
                        : 'border-black/15'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 py-1 text-xs text-zinc-700 sm:min-h-[32px] dark:text-zinc-300">
            <input
              type="checkbox"
              checked={noteIsHoliday}
              onChange={(e) => setNoteIsHoliday(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-red-600"
            />
            <span>Tandai sebagai hari libur (angka merah)</span>
          </label>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Catatan Kustom */}
      <Modal
        open={Boolean(confirmDeleteNoteIso && pendingDeleteNote)}
        onClose={() => setConfirmDeleteNoteIso(null)}
        disableClose={exporting || syncingCloud}
        maxWidthClass="max-w-md"
        title="Hapus Catatan Tanggal?"
        subtitle={
          pendingDeleteNote
            ? `${pendingDeleteNote.dateIso} · ${pendingDeleteNote.label}`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              disabled={exporting || syncingCloud}
              onClick={() => setConfirmDeleteNoteIso(null)}
              className="h-10 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={exporting || syncingCloud || !confirmDeleteNoteIso}
              onClick={() => {
                if (confirmDeleteNoteIso) handleDeleteCustomNote(confirmDeleteNoteIso);
              }}
              className="h-10 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40 sm:h-9"
            >
              Hapus Catatan
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          Catatan kustom ini akan dihapus dari kalender dan panel legenda. Event hari libur bawaan
          pada tanggal yang sama tidak ikut terhapus.
        </p>
      </Modal>

      {/* Modal Reset */}
      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        disableClose={exporting || syncingCloud}
        title="Reset Kalender ke Bawaan?"
        subtitle="Pengaturan format, sistem kalender, tema, media, dan catatan tanggal kustom pada proyek ini akan dikembalikan."
        footer={
          <>
            <button
              type="button"
              disabled={exporting || syncingCloud}
              onClick={() => setConfirmResetOpen(false)}
              className="h-10 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={exporting || syncingCloud}
              onClick={handleResetAll}
              className="h-10 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40 sm:h-9"
            >
              Reset Sekarang
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
          Nama proyek kalender ini dan proyek lain di Studio tetap aman. Gunakan tindakan ini bila
          ingin memulai ulang tata letak kalender dari awal.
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
