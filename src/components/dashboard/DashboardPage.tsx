import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Upload,
  HardDrive,
  Search,
  RotateCcw,
  FileArchive,
  AlertTriangle,
  CloudDownload,
  Trash2,
  Cloud,
  Loader2,
  X,
  Award,
  CalendarDays,
  LayoutGrid,
  Calculator,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import {
  getTemplateKind,
  type PaperOrientation,
  type PaperPreset,
  type TemplateKind,
  type TemplateRecord,
} from '@/src/types/template';
import type { StorageUsageInfo } from '@/src/types/session';
import type { CloudTemplateRecord } from '@/src/types/cloud';
import { storageRepo, formatBytes } from '@/src/lib/storage';
import { createStarterTemplates } from '@/src/lib/starters/starter-templates';
import {
  createCalendarAndPhotoStarters,
  createCalendarTemplateRecord,
  createPhotoLayoutTemplateRecord,
} from '@/src/lib/starters/tool-starters';
import {
  CALENDAR_MONTHS_PER_PAGE_OPTIONS,
  CALENDAR_PAPER_PRESETS,
  getDynamicCalendarYearOptions,
} from '@/src/lib/calendar/presets';
import {
  CALENDAR_QUICK_PRESETS,
  createCalendarStarterConfig,
} from '@/src/lib/calendar/starters';
import type {
  CalendarMonthsPerPage,
  CalendarPaperPreset,
  CuttingGuideStyle,
} from '@/src/lib/calendar/types';
import { PHOTO_PAPER_PRESETS } from '@/src/lib/photo-layout/presets';
import { createSamplePhotoStarter } from '@/src/lib/photo-layout/crop-renderer';
import type { PhotoPaperPresetId } from '@/src/lib/photo-layout/types';
import { createPaperConfig, PAPER_PRESETS } from '@/src/lib/canvas/coordinate-math';
import {
  BUILT_IN_FRAMES,
  FRAME_CATEGORIES,
  frameSvgToDataUrl,
  type FrameCategory,
} from '@/src/lib/frames/built-in-frames';
import {
  buildCertpackBlob,
  commitCertpackImport,
  inspectCertpackFile,
  type InspectedCertpack,
} from '@/src/lib/export/certpack';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import {
  deleteCloudTemplate,
  downloadCloudTemplateToLocal,
  listCloudTemplates,
  syncTemplateToCloud,
} from '@/src/lib/cloud/cloud-service';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { CloudStorageCard } from '@/src/components/cloud/CloudStorageCard';
import { QuotaUpgradeModal, type UpgradeReason } from '@/src/components/cloud/QuotaUpgradeModal';
import { Modal } from '@/src/components/ui/Modal';
import { createId } from '@/src/lib/utils/id';
import { TemplateCard } from './TemplateCard';
import { PublishPublicTemplateModal } from '@/src/components/gallery/PublishPublicTemplateModal';
import {
  ToolLoginGateModal,
  consumePendingToolRoute,
  type GatedToolKind,
} from '@/src/components/tools/ToolAuthGate';

type TemplateGatedToolKind = Extract<GatedToolKind, 'calendar' | 'photo_layout'>;

type PendingToolAction =
  | {
      type: 'open';
      kind: TemplateGatedToolKind;
      templateId: string;
      projectName: string;
      route: string;
    }
  | {
      type: 'duplicate';
      kind: TemplateGatedToolKind;
      templateId: string;
      projectName: string;
    }
  | {
      type: 'open_create';
      kind: TemplateGatedToolKind;
    }
  | {
      type: 'switch_create';
      kind: TemplateGatedToolKind;
    }
  | {
      type: 'open_calculator';
      kind: 'print_calculator';
      route: '/kalkulator-cetak';
    };

interface DashboardPageProps {
  onOpenEditor: (templateId: string) => void;
  onNavigate: (path: string) => void;
}

const STARTER_SEED_FLAG = 'certicraft_starters_seeded_v1';
const TOOL_STARTER_SEED_FLAG = 'certicraft_tool_starters_seeded_v1';
const ITEMS_PER_PAGE = 12;
const MAX_CERTPACK_BYTES = 100 * 1024 * 1024; // 100 MB safety cap

function readLocalFlag(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalFlag(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage mode
  }
}

function formatCloudDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function DashboardPage({ onOpenEditor, onNavigate }: DashboardPageProps) {
  const toast = useUiStore((s) => s.toast);
  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const subscription = useAccountStore((s) => s.subscription);
  const pricing = useAccountStore((s) => s.pricing);
  const sessionError = useAccountStore((s) => s.sessionError);
  const clearSessionError = useAccountStore((s) => s.clearSessionError);
  const signInWithGoogle = useAccountStore((s) => s.signInWithGoogle);
  const refreshAccount = useAccountStore((s) => s.refreshAccount);
  const getCloudUsageBytes = useAccountStore((s) => s.getCloudUsageBytes);
  const isGracefulCloudReadOnly = useAccountStore((s) => s.isGracefulCloudReadOnly);

  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [cloudTemplates, setCloudTemplates] = useState<CloudTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | TemplateKind>('all');
  const [query, setQuery] = useState('');
  const [pageFilter, setPageFilter] = useState<'all' | '1' | '2'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [storage, setStorage] = useState<StorageUsageInfo | null>(null);

  // Action busy locks
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [confirmDeleteCloudId, setConfirmDeleteCloudId] = useState<string | null>(null);

  // Modals
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TemplateRecord | null>(null);
  const [publishTarget, setPublishTarget] = useState<TemplateRecord | null>(null);
  const [importConflict, setImportConflict] = useState<InspectedCertpack | null>(null);
  const [pendingToolAction, setPendingToolAction] = useState<PendingToolAction | null>(null);

  // Calendar dynamic years (computed once per mount)
  const calDynamicYears = useMemo(() => getDynamicCalendarYearOptions(), []);
  const defaultCalYear = calDynamicYears[0];
  const defaultCalendarName = `Kalender Baru ${defaultCalYear}`;

  // Create form state
  const [newKind, setNewKind] = useState<TemplateKind>('certificate');
  const [newName, setNewName] = useState('Sertifikat Baru');
  const [newPreset, setNewPreset] = useState<PaperPreset>('a4');
  const [newOrientation, setNewOrientation] = useState<PaperOrientation>('landscape');
  const [customWInput, setCustomWInput] = useState('297');
  const [customHInput, setCustomHInput] = useState('210');
  const [selectedFrameId, setSelectedFrameId] = useState<string>('classic-gold');
  const [frameAccent, setFrameAccent] = useState<string>('#A67C37');
  const [frameCategory, setFrameCategory] = useState<'all' | FrameCategory>('all');
  const [frameSearch, setFrameSearch] = useState('');
  const [twoPages, setTwoPages] = useState(false);

  // Calendar create state
  const [calPreset, setCalPreset] = useState<'yearly_id_hijri_java' | 'academic_school'>(
    'yearly_id_hijri_java'
  );
  const [calMonthsPerPage, setCalMonthsPerPage] = useState<CalendarMonthsPerPage>(12);
  const [calYear, setCalYear] = useState<number>(defaultCalYear);
  const [calPaper, setCalPaper] = useState<CalendarPaperPreset>('a4');
  const [calOrientation, setCalOrientation] = useState<PaperOrientation>('landscape');
  const [calShowHijri, setCalShowHijri] = useState(true);
  const [calShowJavanese, setCalShowJavanese] = useState(true);
  const [calIncludeSchool, setCalIncludeSchool] = useState(false);

  // Photo layout create state
  const [photoStarterChoice, setPhotoStarterChoice] = useState<'empty' | 'pasfoto_mix' | 'postcard_pack'>(
    'pasfoto_mix'
  );
  const [photoPaper, setPhotoPaper] = useState<PhotoPaperPresetId>('a4');
  const [photoOrientation, setPhotoOrientation] = useState<PaperOrientation>('portrait');
  const [photoAutoRotate, setPhotoAutoRotate] = useState(true);
  const [photoCuttingGuides, setPhotoCuttingGuides] = useState<CuttingGuideStyle>('both');

  const importInputRef = useRef<HTMLInputElement>(null);
  const localLoadSeqRef = useRef(0);
  const cloudLoadSeqRef = useRef(0);

  const filteredFrames = useMemo(() => {
    const q = frameSearch.trim().toLowerCase();
    return BUILT_IN_FRAMES.filter((frame) => {
      if (frameCategory !== 'all' && frame.category !== frameCategory) return false;
      if (!q) return true;
      return (
        frame.name.toLowerCase().includes(q) ||
        frame.description.toLowerCase().includes(q) ||
        frame.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [frameCategory, frameSearch]);

  const resetCreateForm = useCallback(
    (kind: TemplateKind = 'certificate') => {
      setNewKind(kind);
      setCreateError(null);
      if (kind === 'calendar') {
        setNewName(defaultCalendarName);
      } else if (kind === 'photo_layout') {
        setNewName('Tata Letak Foto Baru');
      } else {
        setNewName('Sertifikat Baru');
      }
      setNewPreset('a4');
      setNewOrientation('landscape');
      setCustomWInput('297');
      setCustomHInput('210');
      setSelectedFrameId('classic-gold');
      setFrameAccent('#A67C37');
      setFrameCategory('all');
      setFrameSearch('');
      setTwoPages(false);
      setCalPreset('yearly_id_hijri_java');
      setCalMonthsPerPage(12);
      setCalYear(defaultCalYear);
      setCalPaper('a4');
      setCalOrientation('landscape');
      setCalShowHijri(true);
      setCalShowJavanese(true);
      setCalIncludeSchool(false);
      setPhotoStarterChoice('pasfoto_mix');
      setPhotoPaper('a4');
      setPhotoOrientation('portrait');
      setPhotoAutoRotate(true);
      setPhotoCuttingGuides('both');
    },
    [defaultCalYear, defaultCalendarName]
  );

  const closeCreateModal = useCallback(() => {
    if (creating || pendingToolAction) return;
    setCreateOpen(false);
    resetCreateForm('certificate');
  }, [creating, pendingToolAction, resetCreateForm]);

  const refreshData = useCallback(async () => {
    const seq = ++localLoadSeqRef.current;
    setLoadError(null);
    try {
      let list = await storageRepo.listTemplates();
      let changed = false;

      if (list.length === 0 && !readLocalFlag(STARTER_SEED_FLAG)) {
        const starters = createStarterTemplates();
        for (const s of starters) {
          await storageRepo.saveTemplate(s);
        }
        writeLocalFlag(STARTER_SEED_FLAG, '1');
        changed = true;
      }

      if (!readLocalFlag(TOOL_STARTER_SEED_FLAG)) {
        const toolStarters = createCalendarAndPhotoStarters();
        for (const s of toolStarters) {
          const exists = list.some((t) => t.id === s.id);
          if (!exists) {
            await storageRepo.saveTemplate(s);
            changed = true;
          }
        }
        writeLocalFlag(TOOL_STARTER_SEED_FLAG, '1');
      }

      if (changed) {
        list = await storageRepo.listTemplates();
      }
      const usage = await storageRepo.getStorageUsage();
      if (seq !== localLoadSeqRef.current) return;
      setTemplates(list);
      setStorage(usage);
    } catch (err) {
      if (seq !== localLoadSeqRef.current) return;
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat template lokal dari penyimpanan browser.'
      );
    } finally {
      if (seq === localLoadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const refreshCloudTemplates = useCallback(async () => {
    const seq = ++cloudLoadSeqRef.current;
    if (!user) {
      setCloudTemplates([]);
      setCloudError(null);
      setLoadingCloud(false);
      return;
    }
    setLoadingCloud(true);
    setCloudError(null);
    try {
      const list = await listCloudTemplates(user.uid);
      if (seq !== cloudLoadSeqRef.current) return;
      setCloudTemplates(list);
    } catch (err) {
      if (seq !== cloudLoadSeqRef.current) return;
      setCloudError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat daftar template Cloud. Periksa koneksi internet Anda.'
      );
    } finally {
      if (seq === cloudLoadSeqRef.current) {
        setLoadingCloud(false);
      }
    }
  }, [user]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    void refreshCloudTemplates();
  }, [refreshCloudTemplates]);

  // Auto-close Cloud modal if user signs out or session expires
  useEffect(() => {
    if (!user && cloudModalOpen) {
      setCloudModalOpen(false);
      setConfirmDeleteCloudId(null);
    }
  }, [user, cloudModalOpen]);

  // Reset pagination to page 1 whenever search or filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [query, kindFilter, pageFilter]);

  // Resume pending Calendar / Photo Layout / Print Calculator destination after Google redirect fallback login
  useEffect(() => {
    if (!authReady || !user) return;
    const pendingRoute = consumePendingToolRoute();
    if (pendingRoute) {
      onNavigate(pendingRoute);
    }
  }, [authReady, user, onNavigate]);

  const handleOpenCloudModal = useCallback(() => {
    if (!authReady) {
      toast('Memeriksa sesi akun...', 'info');
      return;
    }
    if (!user) {
      toast('Masuk dengan Google terlebih dahulu untuk mengelola template Cloud.', 'info');
      return;
    }
    setConfirmDeleteCloudId(null);
    setCloudModalOpen(true);
    void refreshCloudTemplates();
  }, [authReady, user, toast, refreshCloudTemplates]);

  const handleCloseCloudModal = useCallback(() => {
    if (syncingId) return;
    setCloudModalOpen(false);
    setConfirmDeleteCloudId(null);
  }, [syncingId]);

  const handleSyncToCloud = async (tpl: TemplateRecord) => {
    if (!authReady) {
      toast('Memeriksa sesi akun...', 'info');
      return;
    }
    if (!user) {
      try {
        const signedIn = await signInWithGoogle();
        if (signedIn) {
          toast('Berhasil masuk. Klik ikon awan lagi untuk menyinkronkan template.', 'info');
        }
      } catch (err) {
        toast(
          err instanceof Error
            ? err.message
            : 'Masuk dengan Google terlebih dahulu untuk menggunakan Cloud Sync.',
          'info'
        );
      }
      return;
    }
    if (!user.emailVerified) {
      toast(
        'Email akun Anda belum terverifikasi. Verifikasi email terlebih dahulu untuk menggunakan Cloud Sync.',
        'error'
      );
      return;
    }
    if (isGracefulCloudReadOnly()) {
      setUpgradeReason('cloud_full');
      return;
    }
    if (syncingId) return;
    setSyncingId(tpl.id);
    try {
      await syncTemplateToCloud({
        uid: user.uid,
        template: tpl,
        subscription,
        pricing,
        currentUsageBytes: getCloudUsageBytes(),
      });
      await Promise.all([refreshCloudTemplates(), refreshAccount()]);
      toast(`Template "${tpl.name}" berhasil disinkronkan ke Cloud.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan ke Cloud.';
      toast(msg, 'error');
      if (msg.includes('Kuota') || msg.includes('baca-saja')) {
        setUpgradeReason('cloud_full');
      }
    } finally {
      setSyncingId(null);
    }
  };

  const handlePullCloudTemplate = async (ct: CloudTemplateRecord) => {
    if (!user || syncingId) return;
    setSyncingId(ct.id);
    try {
      const saved = await downloadCloudTemplateToLocal(ct);
      await refreshData();
      toast(`Template "${saved.name}" berhasil diunduh ke browser ini.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengunduh template Cloud.', 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteCloudTemplate = async (ct: CloudTemplateRecord) => {
    if (!authReady || !user || syncingId) return;
    if (!user.emailVerified) {
      toast('Email akun Anda belum terverifikasi untuk menghapus data Cloud.', 'error');
      return;
    }
    setSyncingId(ct.id);
    try {
      await deleteCloudTemplate(user.uid, ct.id);
      setConfirmDeleteCloudId(null);
      await Promise.all([refreshCloudTemplates(), refreshAccount()]);
      toast(`Template "${ct.name}" dihapus dari Cloud & kuota dibebaskan.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus template Cloud.', 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const handleRestoreStarters = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      const certStarters = createStarterTemplates();
      const toolStarters = createCalendarAndPhotoStarters();
      const allStarters = [...certStarters, ...toolStarters];
      const now = new Date().toISOString();
      for (const s of allStarters) {
        await storageRepo.saveTemplate({ ...s, updatedAt: now });
      }
      toast(`${allStarters.length} template starter (Sertifikat, Kalender & Foto) dipulihkan.`, 'success');
      await refreshData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal memulihkan template starter.',
        'error'
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleOpenCalculator = useCallback(() => {
    if (!authReady) {
      toast('Memeriksa sesi akun...', 'info');
      return;
    }
    if (!user) {
      setPendingToolAction({
        type: 'open_calculator',
        kind: 'print_calculator',
        route: '/kalkulator-cetak',
      });
      return;
    }
    onNavigate('/kalkulator-cetak');
  }, [authReady, user, toast, onNavigate]);

  const handleOpenTemplate = useCallback(
    (id: string) => {
      const found = templates.find((t) => t.id === id);
      const kind = getTemplateKind(found);
      if (kind === 'calendar' || kind === 'photo_layout') {
        if (!authReady) {
          toast('Memeriksa sesi akun...', 'info');
          return;
        }
        const route =
          kind === 'calendar'
            ? `/kalender/${encodeURIComponent(id)}`
            : `/foto/${encodeURIComponent(id)}`;
        if (!user) {
          setPendingToolAction({
            type: 'open',
            kind,
            templateId: id,
            projectName: found?.name || (kind === 'calendar' ? 'Kalender' : 'Tata Letak Foto'),
            route,
          });
          return;
        }
        onNavigate(route);
      } else {
        onOpenEditor(id);
      }
    },
    [templates, authReady, user, toast, onNavigate, onOpenEditor]
  );

  const applyCreateDefaultsAndOpen = useCallback(
    (kind: TemplateKind = 'certificate') => {
      resetCreateForm(kind);
      setCreateOpen(true);
    },
    [resetCreateForm]
  );

  const openCreateModalWithDefaults = (kind: TemplateKind = 'certificate') => {
    if (kind === 'calendar' || kind === 'photo_layout') {
      if (!authReady) {
        toast('Memeriksa sesi akun...', 'info');
        return;
      }
      if (!user) {
        setPendingToolAction({ type: 'open_create', kind });
        return;
      }
    }
    applyCreateDefaultsAndOpen(kind);
  };

  const applySwitchCreateKind = useCallback(
    (kind: TemplateKind) => {
      setNewKind(kind);
      setCreateError(null);
      if (
        newName === 'Sertifikat Baru' ||
        newName === defaultCalendarName ||
        newName === 'Tata Letak Foto Baru'
      ) {
        if (kind === 'calendar') setNewName(defaultCalendarName);
        else if (kind === 'photo_layout') setNewName('Tata Letak Foto Baru');
        else setNewName('Sertifikat Baru');
      }
    },
    [newName, defaultCalendarName]
  );

  const handleSwitchCreateKind = (kind: TemplateKind) => {
    if (creating) return;
    if (kind === 'calendar' || kind === 'photo_layout') {
      if (!authReady) {
        toast('Memeriksa sesi akun...', 'info');
        return;
      }
      if (!user) {
        setPendingToolAction({ type: 'switch_create', kind });
        return;
      }
    }
    applySwitchCreateKind(kind);
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreateError(null);

    const titleClean = newName.trim();
    if (!titleClean) {
      setCreateError('Nama proyek wajib diisi.');
      return;
    }
    if (titleClean.length > 120) {
      setCreateError('Nama proyek maksimal 120 karakter.');
      return;
    }

    if (newKind === 'calendar' || newKind === 'photo_layout') {
      if (!authReady) {
        setCreateError('Sesi akun sedang diperiksa. Coba lagi sebentar.');
        return;
      }
      if (!user) {
        setPendingToolAction({ type: 'open_create', kind: newKind });
        return;
      }
    }

    let parsedCustomW = 297;
    let parsedCustomH = 210;
    if (newKind === 'certificate' && newPreset === 'custom') {
      parsedCustomW = Math.round(Number(customWInput));
      parsedCustomH = Math.round(Number(customHInput));
      if (
        !Number.isFinite(parsedCustomW) ||
        !Number.isFinite(parsedCustomH) ||
        parsedCustomW < 50 ||
        parsedCustomW > 1000 ||
        parsedCustomH < 50 ||
        parsedCustomH > 1000
      ) {
        setCreateError('Ukuran kertas custom harus antara 50 mm hingga 1000 mm.');
        return;
      }
    }

    setCreating(true);
    try {
      if (newKind === 'calendar') {
        const isAcademic = calPreset === 'academic_school';
        const baseCfg = createCalendarStarterConfig(calPreset, calYear);
        const tpl = createCalendarTemplateRecord({
          id: createId(),
          name: titleClean,
          includeSchoolPreset: calIncludeSchool || isAcademic,
          config: {
            ...baseCfg,
            calendarSpan: isAcademic ? 'academic' : 'gregorian',
            monthsPerPage: calMonthsPerPage,
            mode: isAcademic
              ? 'academic'
              : calMonthsPerPage === 12
              ? 'yearly'
              : calMonthsPerPage === 1
              ? 'monthly'
              : 'desk_cards',
            year: calYear,
            title: titleClean,
            paperPreset: calPaper,
            orientation: calOrientation,
            showHijri: calShowHijri,
            showJavanese: calShowJavanese,
          },
        });
        await storageRepo.saveTemplate(tpl);
        setCreateOpen(false);
        resetCreateForm('certificate');
        toast('Proyek kalender baru berhasil dibuat.', 'success');
        onNavigate(`/kalender/${encodeURIComponent(tpl.id)}`);
        return;
      }

      if (newKind === 'photo_layout') {
        const items =
          photoStarterChoice === 'empty' ? [] : createSamplePhotoStarter(photoStarterChoice);
        const tpl = createPhotoLayoutTemplateRecord({
          id: createId(),
          name: titleClean,
          config: {
            paperPreset: photoPaper,
            orientation: photoOrientation,
            autoRotate: photoAutoRotate,
            cuttingGuides: photoCuttingGuides,
          },
          items,
        });
        await storageRepo.saveTemplate(tpl);
        setCreateOpen(false);
        resetCreateForm('certificate');
        toast('Proyek tata letak foto baru berhasil dibuat.', 'success');
        onNavigate(`/foto/${encodeURIComponent(tpl.id)}`);
        return;
      }

      const paper = createPaperConfig(newPreset, newOrientation, parsedCustomW, parsedCustomH);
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
        name: titleClean,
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
      resetCreateForm('certificate');
      toast('Template baru berhasil dibuat.', 'success');
      onOpenEditor(tpl.id);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Gagal menyimpan proyek baru. Coba lagi.'
      );
    } finally {
      setCreating(false);
    }
  };

  const executeDuplicate = async (id: string) => {
    if (busyTemplateId) return;
    setBusyTemplateId(id);
    try {
      const dup = await storageRepo.duplicateTemplate(id);
      if (dup) {
        toast(`Template "${dup.name}" berhasil diduplikasi.`, 'success');
        await refreshData();
      } else {
        toast('Template sumber tidak ditemukan.', 'error');
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menduplikasi template.',
        'error'
      );
    } finally {
      setBusyTemplateId(null);
    }
  };

  const handleDuplicate = async (id: string) => {
    const found = templates.find((t) => t.id === id);
    const kind = getTemplateKind(found);
    if (kind === 'calendar' || kind === 'photo_layout') {
      if (!authReady) {
        toast('Memeriksa sesi akun...', 'info');
        return;
      }
      if (!user) {
        setPendingToolAction({
          type: 'duplicate',
          kind,
          templateId: id,
          projectName: found?.name || (kind === 'calendar' ? 'Kalender' : 'Tata Letak Foto'),
        });
        return;
      }
    }
    await executeDuplicate(id);
  };

  const handleRequestPublish = useCallback(
    (tpl: TemplateRecord) => {
      if (getTemplateKind(tpl) !== 'certificate') {
        toast('Hanya template sertifikat yang dapat dipublikasikan ke Galeri Publik.', 'info');
        return;
      }
      setPublishTarget(tpl);
    },
    [toast]
  );

  const handleToolAuthSuccess = async () => {
    const action = pendingToolAction;
    setPendingToolAction(null);
    if (!action) return;

    if (action.type === 'open') {
      toast('Berhasil masuk. Membuka editor...', 'success');
      onNavigate(action.route);
    } else if (action.type === 'open_calculator') {
      toast('Berhasil masuk. Membuka Kalkulator Harga Cetak...', 'success');
      onNavigate(action.route);
    } else if (action.type === 'duplicate') {
      await executeDuplicate(action.templateId);
    } else if (action.type === 'open_create') {
      toast('Berhasil masuk. Silakan lanjutkan membuat proyek baru.', 'success');
      applyCreateDefaultsAndOpen(action.kind);
    } else if (action.type === 'switch_create') {
      toast('Berhasil masuk.', 'success');
      applySwitchCreateKind(action.kind);
    }
  };

  const handleExportPack = async (id: string) => {
    if (busyTemplateId) return;
    setBusyTemplateId(id);
    try {
      const { blob, filename } = await buildCertpackBlob(id);
      triggerBlobDownload(blob, filename);
      toast(`Paket ${filename} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengekspor .certpack', 'error');
    } finally {
      setBusyTemplateId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const deletedName = deleteTarget.name;
      await storageRepo.deleteTemplate(deleteTarget.id);
      setDeleteTarget(null);
      toast(`Template "${deletedName}" telah dihapus.`, 'info');
      await refreshData();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menghapus template.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || importing) return;

    if (file.size > MAX_CERTPACK_BYTES) {
      toast('Ukuran file .certpack terlalu besar (maksimal 100 MB).', 'error');
      return;
    }

    setImporting(true);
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
    } finally {
      setImporting(false);
    }
  };

  const handleResolveConflict = async (strategy: 'copy' | 'overwrite') => {
    if (!importConflict || resolvingConflict) return;
    setResolvingConflict(true);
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
    } finally {
      setResolvingConflict(false);
    }
  };

  const counts = useMemo(() => {
    let cert = 0;
    let cal = 0;
    let photo = 0;
    let onePage = 0;
    let twoPagesCount = 0;
    for (const t of templates) {
      const kind = getTemplateKind(t);
      if (kind === 'certificate') {
        cert += 1;
        if (t.pages.length === 1) onePage += 1;
        else if (t.pages.length >= 2) twoPagesCount += 1;
      } else if (kind === 'calendar') {
        cal += 1;
      } else if (kind === 'photo_layout') {
        photo += 1;
      }
    }
    return { cert, cal, photo, onePage, twoPages: twoPagesCount };
  }, [templates]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      const kind = getTemplateKind(t);
      if (kindFilter !== 'all' && kind !== kindFilter) return false;
      if (q && !t.name.toLowerCase().includes(q)) return false;
      if (kindFilter === 'certificate') {
        if (pageFilter === '1') return t.pages.length === 1;
        if (pageFilter === '2') return t.pages.length >= 2;
      }
      return true;
    });
  }, [templates, kindFilter, query, pageFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTemplates = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, safePage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const usedPercent =
    storage && storage.quotaBytes
      ? Math.min(100, (storage.usedBytes / storage.quotaBytes) * 100)
      : 0;

  const syncedIdSet = useMemo(
    () => new Set(cloudTemplates.map((c) => c.id)),
    [cloudTemplates]
  );

  const pageRangeStart = filtered.length === 0 ? 0 : (safePage - 1) * ITEMS_PER_PAGE + 1;
  const pageRangeEnd = Math.min(filtered.length, safePage * ITEMS_PER_PAGE);

  return (
    <div className="studio-page flex min-h-screen flex-col overflow-x-clip">
      <AppHeader
        currentPath="/studio"
        onNavigate={onNavigate}
        rightSlot={
          <button
            type="button"
            onClick={() => openCreateModalWithDefaults(kindFilter === 'all' ? 'certificate' : kindFilter)}
            aria-label="Buat template baru"
            title="Buat template baru"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap sm:w-auto sm:px-4"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Buat Baru</span>
          </button>
        }
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".certpack,.zip"
        onChange={handleImportFile}
        className="hidden"
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        {/* Session recovery banner (expired token / 401 / 403) */}
        {sessionError && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-300/80 bg-amber-50 px-4 py-3.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-xs leading-relaxed sm:text-sm">{sessionError}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    clearSessionError();
                    void signInWithGoogle().catch((err) => {
                      toast(
                        err instanceof Error ? err.message : 'Gagal masuk dengan Google.',
                        'error'
                      );
                    });
                  }}
                  className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-amber-700"
                >
                  Masuk Ulang
                </button>
              )}
              <button
                type="button"
                aria-label="Tutup peringatan sesi"
                onClick={clearSessionError}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-amber-700 transition-colors hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Studio Header & Dual Storage Meters */}
        <section className="space-y-6 border-b border-zinc-200/85 pb-8 dark:border-zinc-800/85">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] sm:leading-tight dark:text-zinc-50">
              Studio Template myCertiCraft
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 sm:text-[15px] dark:text-zinc-400">
              Pilih template sertifikat, kalender multi-sistem, atau tata letak pasfoto &amp;
              cetak foto siap pakai. Semua desain tersimpan lokal di browser dan dapat disinkronkan
              ke Cloud sesuai kuota akun Anda.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Local Storage Meter (IndexedDB) */}
            <div className="studio-surface flex min-w-0 flex-col justify-between rounded-2xl p-5 sm:p-6">
              <div>
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-zinc-800 dark:text-zinc-200">
                    <HardDrive className="h-4 w-4 shrink-0 text-zinc-500" />
                    <span className="truncate">Penyimpanan Lokal Browser (IndexedDB)</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                    {storage ? formatBytes(storage.usedBytes) : '—'}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Penggunaan penyimpanan lokal browser"
                  aria-valuenow={Math.round(usedPercent)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
                >
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${Math.max(2, usedPercent)}%` }}
                  />
                </div>
              </div>
              {storage && (
                <p className="mt-3.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  <span>Aset {formatBytes(storage.breakdown.assetsBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Font {formatBytes(storage.breakdown.fontsBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Sesi {formatBytes(storage.breakdown.sessionsBytes)}</span>
                </p>
              )}
            </div>

            {/* Cloud Storage Meter */}
            <CloudStorageCard
              onOpenPricing={() => onNavigate('/paket')}
              onOpenCloudDrawer={handleOpenCloudModal}
              onSignIn={() => {
                void signInWithGoogle().catch((err) => {
                  toast(
                    err instanceof Error ? err.message : 'Gagal masuk dengan Google.',
                    'error'
                  );
                });
              }}
            />
          </div>

          {/* Quick Tool Card: Kalkulator Harga Cetak Percetakan */}
          <div className="studio-surface flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex min-w-0 items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                <Calculator className="h-5 w-5" />
              </div>
              <div className="min-w-0 max-w-3xl">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
                  Kalkulator Harga Cetak Percetakan (PDF &amp; DOCX)
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Hitung otomatis harga cetak pelanggan berdasarkan cakupan warna (Hitam Putih, ≤30%, ≤60%, &gt;60%), dupleks, N-up/Booklet, cover jilid, jasa potong, edit file, dan nota PDF/WhatsApp.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenCalculator}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-[13px] font-semibold text-white whitespace-nowrap transition-colors hover:bg-indigo-700"
            >
              <span>Buka Kalkulator</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* Toolbar: Search + Unified Kind Filter + Page Filter (Certificates) + Quick Import */}
        <section className="mt-8 flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-68">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama template..."
                aria-label="Cari nama template"
                className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white pr-9 pl-10 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-100"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Hapus kata kunci pencarian"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter jenis template"
              className="grid w-full grid-cols-2 gap-1 rounded-xl border border-zinc-200/80 bg-zinc-200/50 p-1 sm:inline-flex sm:h-10 sm:w-auto sm:items-center sm:gap-0 dark:border-zinc-800 dark:bg-zinc-900/90"
            >
              {(
                [
                  { id: 'all', label: 'Semua', count: templates.length },
                  { id: 'certificate', label: 'Sertifikat', count: counts.cert },
                  { id: 'calendar', label: 'Kalender', count: counts.cal },
                  { id: 'photo_layout', label: 'Foto', count: counts.photo },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={kindFilter === opt.id}
                  onClick={() => {
                    setKindFilter(opt.id);
                    if (opt.id !== 'certificate') setPageFilter('all');
                  }}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-all whitespace-nowrap shrink-0 sm:h-8 sm:px-3.5 ${
                    kindFilter === opt.id
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-[#1B212E] dark:text-zinc-50'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[11px] opacity-65 tabular-nums">
                    {opt.count}
                  </span>
                </button>
              ))}
            </div>

            {kindFilter === 'certificate' && (
              <div
                role="group"
                aria-label="Filter jumlah halaman sertifikat"
                className="grid w-full grid-cols-3 gap-1 rounded-xl border border-zinc-200/80 bg-zinc-200/50 p-1 sm:inline-flex sm:h-10 sm:w-auto sm:items-center sm:gap-0 dark:border-zinc-800 dark:bg-zinc-900/90"
              >
                {(
                  [
                    { id: 'all', label: 'Semua', count: counts.cert },
                    { id: '1', label: '1 Hal.', count: counts.onePage },
                    { id: '2', label: '2 Hal.', count: counts.twoPages },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={pageFilter === opt.id}
                    onClick={() => setPageFilter(opt.id)}
                    className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-all whitespace-nowrap shrink-0 sm:h-8 sm:px-3 ${
                      pageFilter === opt.id
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-[#1B212E] dark:text-zinc-50'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[11px] opacity-65 tabular-nums">
                      {opt.count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <button
              type="button"
              disabled={importing}
              onClick={() => importInputRef.current?.click()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : (
                <Upload className="h-4 w-4 shrink-0" />
              )}
              <span>{importing ? 'Mengimpor...' : 'Impor .certpack'}</span>
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => void handleRestoreStarters()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {restoring ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4 shrink-0" />
              )}
              <span>{restoring ? 'Memulihkan...' : 'Template Starter'}</span>
            </button>
          </div>
        </section>

        {/* Unified Template Grid */}
        <section className="mt-7">
          {loading ? (
            <div
              aria-busy="true"
              aria-label="Memuat daftar template"
              className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
            >
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-76 animate-pulse rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-[#131720]"
                />
              ))}
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="flex flex-col items-center justify-center rounded-2xl border border-red-200/80 bg-red-50/50 px-6 py-16 text-center dark:border-red-900/50 dark:bg-red-950/20"
            >
              <AlertTriangle className="h-10 w-10 text-red-500" />
              <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Gagal Memuat Daftar Template
              </h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void refreshData();
                }}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Coba Lagi</span>
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/80 px-6 py-20 text-center dark:border-zinc-800 dark:bg-[#131720]/60">
              <FileArchive className="h-10 w-10 text-zinc-400" />
              <h2 className="mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {query || kindFilter !== 'all' || pageFilter !== 'all'
                  ? 'Template tidak ditemukan'
                  : 'Belum ada template tersimpan'}
              </h2>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                {query || kindFilter !== 'all' || pageFilter !== 'all'
                  ? 'Coba ubah kata kunci pencarian, reset filter jenis, atau buat template baru.'
                  : 'Mulai dengan membuat template baru, mengimpor paket .certpack, atau memulihkan template starter.'}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                {(kindFilter !== 'all' || pageFilter !== 'all' || query) && (
                  <button
                    type="button"
                    onClick={() => {
                      setKindFilter('all');
                      setPageFilter('all');
                      setQuery('');
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <span>Tampilkan Semua</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openCreateModalWithDefaults(kindFilter === 'all' ? 'certificate' : kindFilter)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>Buat Template Baru</span>
                </button>
                {!query && kindFilter === 'all' && pageFilter === 'all' && (
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleRestoreStarters()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {restoring ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    <span>Muat Template Starter</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {paginatedTemplates.map((tpl) => (
                  <TemplateCard
                    key={tpl.id}
                    template={tpl}
                    onOpen={handleOpenTemplate}
                    onDuplicate={(id) => void handleDuplicate(id)}
                    onExportPack={(id) => void handleExportPack(id)}
                    onDelete={setDeleteTarget}
                    onSyncCloud={(t) => void handleSyncToCloud(t)}
                    onPublishPublic={handleRequestPublish}
                    isSyncedToCloud={syncedIdSet.has(tpl.id.replace(/[^a-zA-Z0-9_-]/g, ''))}
                    syncing={syncingId === tpl.id}
                    busy={busyTemplateId === tpl.id}
                  />
                ))}
              </div>

              {filtered.length > ITEMS_PER_PAGE && (
                <nav
                  aria-label="Navigasi halaman template"
                  className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-zinc-200/80 pt-5 sm:flex-row dark:border-zinc-800/80"
                >
                  <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    Menampilkan{' '}
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {pageRangeStart}–{pageRangeEnd}
                    </span>{' '}
                    dari{' '}
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {filtered.length}
                    </span>{' '}
                    template
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-45 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span>Sebelumnya</span>
                    </button>
                    <span className="px-2 font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                      {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-45 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </nav>
              )}
            </>
          )}
        </section>
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Modal Buat Template Baru */}
      <Modal
        open={createOpen}
        onClose={closeCreateModal}
        disableClose={creating || Boolean(pendingToolAction)}
        title="Buat Proyek Baru"
        subtitle="Pilih jenis template, lalu atur ukuran kertas dan pengaturan awal sebelum masuk editor layar penuh."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              disabled={creating}
              onClick={closeCreateModal}
              className="h-10 rounded-xl border border-zinc-200 px-4 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              form="create-template-form"
              disabled={creating}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 sm:h-9"
            >
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Membuat...</span>
                </>
              ) : (
                <span>Buat &amp; Buka Editor</span>
              )}
            </button>
          </>
        }
      >
        <form id="create-template-form" onSubmit={handleCreateTemplate} className="space-y-5">
          {createError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{createError}</span>
            </div>
          )}

          {/* Kind Selector */}
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Jenis Proyek
            </label>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'certificate',
                    title: 'Sertifikat',
                    desc: 'Piagam, QR & data massal',
                    icon: Award,
                  },
                  {
                    id: 'calendar',
                    title: 'Kalender',
                    desc: 'Hijriyah, Jawa & agenda',
                    icon: CalendarDays,
                  },
                  {
                    id: 'photo_layout',
                    title: 'Tata Letak Foto',
                    desc: 'Pasfoto, ID & hemat kertas',
                    icon: LayoutGrid,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = newKind === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    disabled={creating}
                    onClick={() => handleSwitchCreateKind(opt.id)}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950/35 dark:text-zinc-100'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${
                        active ? 'text-indigo-600 dark:text-indigo-400' : 'text-zinc-500'
                      }`}
                    />
                    <span className="mt-2 text-xs font-semibold">{opt.title}</span>
                    <span className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="studio-create-name"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              {newKind === 'calendar'
                ? 'Nama Proyek Kalender'
                : newKind === 'photo_layout'
                ? 'Nama Proyek Tata Letak Foto'
                : 'Nama Template'}
            </label>
            <input
              id="studio-create-name"
              type="text"
              required
              maxLength={120}
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder={
                newKind === 'calendar'
                  ? `Contoh: Kalender Akademik ${defaultCalYear}/${defaultCalYear + 1}`
                  : newKind === 'photo_layout'
                  ? 'Contoh: Pasfoto Wisuda Kelas XII'
                  : `Contoh: Piagam Seminar Nasional ${defaultCalYear}`
              }
              className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {newKind === 'calendar' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Preset Cepat
                </label>
                <select
                  value={calPreset}
                  onChange={(e) => {
                    const next = e.target.value as 'yearly_id_hijri_java' | 'academic_school';
                    setCalPreset(next);
                    if (next === 'academic_school') setCalIncludeSchool(true);
                  }}
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  {CALENDAR_QUICK_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Mode Tata Letak
                  </label>
                  <select
                    value={calMonthsPerPage}
                    onChange={(e) =>
                      setCalMonthsPerPage(Number(e.target.value) as CalendarMonthsPerPage)
                    }
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {CALENDAR_MONTHS_PER_PAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {calPreset === 'academic_school' ? 'Tahun Ajaran' : 'Tahun Kalender'}
                  </label>
                  <select
                    value={calYear}
                    onChange={(e) => setCalYear(Number(e.target.value))}
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 font-mono text-sm tabular-nums text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {calDynamicYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {calPreset === 'academic_school' ? `${yr}/${yr + 1}` : yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Ukuran Kertas
                  </label>
                  <select
                    value={calPaper}
                    onChange={(e) => setCalPaper(e.target.value as CalendarPaperPreset)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {Object.entries(CALENDAR_PAPER_PRESETS).map(([key, spec]) => (
                      <option key={key} value={key}>
                        {spec.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Orientasi
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    {(['landscape', 'portrait'] as PaperOrientation[]).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        aria-pressed={calOrientation === ori}
                        onClick={() => setCalOrientation(ori)}
                        className={`h-9 rounded-lg text-xs font-medium transition-colors sm:h-8 ${
                          calOrientation === ori
                            ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                        }`}
                      >
                        {ori === 'landscape' ? 'Landscape' : 'Portrait'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium dark:border-zinc-800">
                  <span>Hijriyah</span>
                  <input
                    type="checkbox"
                    checked={calShowHijri}
                    onChange={(e) => setCalShowHijri(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium dark:border-zinc-800">
                  <span>Pasaran Jawa</span>
                  <input
                    type="checkbox"
                    checked={calShowJavanese}
                    onChange={(e) => setCalShowJavanese(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-medium dark:border-zinc-800">
                  <span>Agenda Sekolah</span>
                  <input
                    type="checkbox"
                    checked={calIncludeSchool}
                    onChange={(e) => setCalIncludeSchool(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>
              </div>
            </div>
          )}

          {newKind === 'photo_layout' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Isi Awal
                </label>
                <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { id: 'empty', label: 'Lembar Kosong', desc: 'Langsung unggah foto sendiri' },
                      { id: 'pasfoto_mix', label: 'Contoh Pasfoto', desc: 'Campuran 2×3, 3×4, 4×6 cm' },
                      { id: 'postcard_pack', label: 'Contoh Postcard', desc: '4R & Polaroid siap cetak' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={photoStarterChoice === opt.id}
                      onClick={() => setPhotoStarterChoice(opt.id)}
                      className={`rounded-xl border p-2.5 text-left transition-colors ${
                        photoStarterChoice === opt.id
                          ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/35'
                          : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {opt.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-zinc-500 dark:text-zinc-400">
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Ukuran Kertas
                  </label>
                  <select
                    value={photoPaper}
                    onChange={(e) => setPhotoPaper(e.target.value as PhotoPaperPresetId)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    {Object.entries(PHOTO_PAPER_PRESETS).map(([key, spec]) => (
                      <option key={key} value={key}>
                        {spec.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Orientasi
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    {(['portrait', 'landscape'] as PaperOrientation[]).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        aria-pressed={photoOrientation === ori}
                        onClick={() => setPhotoOrientation(ori)}
                        className={`h-9 rounded-lg text-xs font-medium transition-colors sm:h-8 ${
                          photoOrientation === ori
                            ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                        }`}
                      >
                        {ori === 'portrait' ? 'Portrait' : 'Landscape'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
                  <div>
                    <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Rotasi Otomatis 90°
                    </span>
                    <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                      Hemat kertas maksimal
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={photoAutoRotate}
                    onChange={(e) => setPhotoAutoRotate(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Garis Potong
                  </label>
                  <select
                    value={photoCuttingGuides}
                    onChange={(e) => setPhotoCuttingGuides(e.target.value as CuttingGuideStyle)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none sm:h-9 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    <option value="both">Tanda Sudut + Garis Putus</option>
                    <option value="crop_marks">Tanda Sudut Saja</option>
                    <option value="dashed">Garis Putus Saja</option>
                    <option value="none">Tanpa Garis Potong</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {newKind === 'certificate' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Ukuran Kertas Cetak
                  </label>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    {(['a4', 'f4', 'custom'] as PaperPreset[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={newPreset === p}
                        onClick={() => {
                          setNewPreset(p);
                          if (createError) setCreateError(null);
                        }}
                        className={`h-9 rounded-lg text-xs font-medium transition-colors sm:h-8 ${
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
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                    {(['landscape', 'portrait'] as PaperOrientation[]).map((ori) => (
                      <button
                        key={ori}
                        type="button"
                        aria-pressed={newOrientation === ori}
                        disabled={newPreset === 'custom'}
                        onClick={() => setNewOrientation(ori)}
                        className={`h-9 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 sm:h-8 ${
                          newOrientation === ori
                            ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {ori === 'landscape' ? 'Landscape' : 'Portrait'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {newPreset === 'custom' && (
                <div className="grid grid-cols-2 gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
                  <div>
                    <label
                      htmlFor="studio-custom-w"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Lebar (mm)
                    </label>
                    <input
                      id="studio-custom-w"
                      type="number"
                      min={50}
                      max={1000}
                      value={customWInput}
                      onChange={(e) => {
                        setCustomWInput(e.target.value);
                        if (createError) setCreateError(null);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm tabular-nums sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="studio-custom-h"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Tinggi (mm)
                    </label>
                    <input
                      id="studio-custom-h"
                      type="number"
                      min={50}
                      max={1000}
                      value={customHInput}
                      onChange={(e) => {
                        setCustomHInput(e.target.value);
                        if (createError) setCreateError(null);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm tabular-nums sm:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Bingkai Vektor Bawaan
                    </label>
                    <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      {filteredFrames.length === BUILT_IN_FRAMES.length
                        ? `${BUILT_IN_FRAMES.length} bingkai`
                        : `${filteredFrames.length} / ${BUILT_IN_FRAMES.length}`}
                    </span>
                  </div>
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

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900">
                    {FRAME_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={frameCategory === cat.id}
                        onClick={() => setFrameCategory(cat.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                          frameCategory === cat.id
                            ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative flex-1 sm:max-w-[200px]">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                    <input
                      type="text"
                      value={frameSearch}
                      onChange={(e) => setFrameSearch(e.target.value)}
                      placeholder="Cari bingkai..."
                      aria-label="Cari bingkai vektor bawaan"
                      className="h-9 w-full rounded-xl border border-zinc-200 bg-white pr-7 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none sm:h-8 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    {frameSearch && (
                      <button
                        type="button"
                        aria-label="Hapus pencarian bingkai"
                        onClick={() => setFrameSearch('')}
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {filteredFrames.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-200 px-3 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                    <p>Tidak ada bingkai yang cocok dengan pencarian Anda.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setFrameCategory('all');
                        setFrameSearch('');
                      }}
                      className="mt-2 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Reset Pencarian
                    </button>
                  </div>
                ) : (
                  <div className="grid max-h-56 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-5">
                    {frameCategory === 'all' && !frameSearch.trim() && (
                      <button
                        type="button"
                        aria-pressed={selectedFrameId === 'blank'}
                        onClick={() => setSelectedFrameId('blank')}
                        className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors ${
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
                    )}

                    {filteredFrames.map((frame) => (
                      <button
                        key={frame.id}
                        type="button"
                        aria-pressed={selectedFrameId === frame.id}
                        title={frame.description}
                        onClick={() => {
                          setSelectedFrameId(frame.id);
                          setFrameAccent(frame.defaultAccent);
                        }}
                        className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors ${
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
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="aspect-[4/3] w-full rounded border border-zinc-200 object-cover"
                        />
                        <span className="line-clamp-1 text-[11px] font-medium">{frame.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
                <div className="min-w-0">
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
                  className="h-4 w-4 shrink-0 accent-indigo-600"
                />
              </label>
            </>
          )}
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        disableClose={deleting}
        title="Hapus Template?"
        subtitle="Template beserta seluruh aset background dan sesi sementara miliknya akan dihapus dari browser."
        footer={
          <>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="h-10 rounded-xl border border-zinc-200 px-4 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60 sm:h-9"
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Menghapus...</span>
                </>
              ) : (
                <span>Hapus Permanen</span>
              )}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          Anda akan menghapus{' '}
          <strong className="break-words font-semibold text-zinc-900 dark:text-zinc-100">
            {deleteTarget?.name}
          </strong>
          {getTemplateKind(deleteTarget) === 'certificate' ? (
            <>
              . Pastikan Anda sudah mengekspor file{' '}
              <code className="font-mono text-xs">.certpack</code> jika masih memerlukan cadangan.
            </>
          ) : (
            '. Pastikan Anda sudah menyinkronkan ke Cloud jika masih memerlukan cadangan.'
          )}
        </p>
      </Modal>

      {/* Modal Konflik Duplikat Impor .certpack */}
      <Modal
        open={Boolean(importConflict)}
        onClose={() => {
          if (!resolvingConflict) setImportConflict(null);
        }}
        disableClose={resolvingConflict}
        title="Template Serupa Sudah Ada"
        subtitle="UUID template di dalam paket .certpack cocok dengan template yang sudah tersimpan di browser ini."
        footer={
          <>
            <button
              type="button"
              disabled={resolvingConflict}
              onClick={() => setImportConflict(null)}
              className="h-10 rounded-xl border border-zinc-200 px-3.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={resolvingConflict}
              onClick={() => void handleResolveConflict('copy')}
              className="h-10 rounded-xl border border-indigo-600 px-3.5 text-sm font-semibold text-indigo-600 transition-colors hover:bg-indigo-50 disabled:opacity-50 sm:h-9 dark:border-indigo-400 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
            >
              Buat Salinan Baru
            </button>
            <button
              type="button"
              disabled={resolvingConflict}
              onClick={() => void handleResolveConflict('overwrite')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60 sm:h-9"
            >
              {resolvingConflict && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Timpa yang Lama</span>
            </button>
          </>
        }
      >
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 space-y-1">
            <p className="break-words font-medium">
              Paket Impor: {importConflict?.template.name}
            </p>
            <p className="text-xs leading-relaxed opacity-90">
              Template lokal saat ini: {importConflict?.existingTemplate?.name}. Pilih{' '}
              <strong>Buat Salinan Baru</strong> agar keduanya tetap tersimpan, atau{' '}
              <strong>Timpa yang Lama</strong> untuk memperbarui template lokal.
            </p>
          </div>
        </div>
      </Modal>

      {/* Modal Kelola Template Cloud */}
      <Modal
        open={cloudModalOpen && Boolean(user)}
        onClose={handleCloseCloudModal}
        disableClose={Boolean(syncingId)}
        title="Template Tersimpan di Cloud myCertiCraft"
        subtitle="Tarik template ke perangkat ini atau hapus salinan Cloud untuk membebaskan kuota penyimpanan."
        maxWidthClass="max-w-xl"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <button
              type="button"
              disabled={loadingCloud || Boolean(syncingId)}
              onClick={() => void refreshCloudTemplates()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingCloud ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              disabled={Boolean(syncingId)}
              onClick={handleCloseCloudModal}
              className="h-10 rounded-xl border border-zinc-200 px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 sm:h-9 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Tutup
            </button>
          </div>
        }
      >
        {loadingCloud ? (
          <div className="flex flex-col items-center justify-center py-10 text-xs text-zinc-500 dark:text-zinc-400">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
            <p className="mt-2.5">Memuat daftar template Cloud...</p>
          </div>
        ) : cloudError ? (
          <div
            role="alert"
            className="flex flex-col items-center rounded-xl border border-red-200 bg-red-50/70 px-4 py-6 text-center text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            <AlertTriangle className="h-6 w-6" />
            <p className="mt-2 font-medium">{cloudError}</p>
            <button
              type="button"
              onClick={() => void refreshCloudTemplates()}
              className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 font-semibold text-white hover:bg-red-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : cloudTemplates.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            <Cloud className="h-8 w-8 text-zinc-400" />
            <p className="mt-2 max-w-xs leading-relaxed">
              Belum ada template di Cloud. Klik ikon awan pada kartu template lokal untuk
              menyinkronkan.
            </p>
          </div>
        ) : (
          <div className="max-h-80 divide-y divide-zinc-200 overflow-y-auto text-xs dark:divide-zinc-800">
            {cloudTemplates.map((ct) => {
              const isRowBusy = syncingId === ct.id;
              const isAnyBusy = Boolean(syncingId);
              const isConfirmingDelete = confirmDeleteCloudId === ct.id;

              return (
                <div
                  key={ct.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                      {ct.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      {formatBytes(ct.sizeBytes)} · {formatCloudDate(ct.updatedAt)}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {isConfirmingDelete ? (
                      <>
                        <span className="text-[11px] font-medium text-red-600 dark:text-red-400">
                          Hapus dari Cloud?
                        </span>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => setConfirmDeleteCloudId(null)}
                          className="h-9 rounded-lg border border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 sm:h-8 dark:border-zinc-700 dark:text-zinc-300"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => void handleDeleteCloudTemplate(ct)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50 sm:h-8"
                        >
                          {isRowBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                          <span>Ya, Hapus</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => void handlePullCloudTemplate(ct)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[11px] font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 sm:h-8 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          {isRowBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CloudDownload className="h-3.5 w-3.5" />
                          )}
                          <span>Tarik ke Lokal</span>
                        </button>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => setConfirmDeleteCloudId(ct.id)}
                          aria-label={`Hapus ${ct.name} dari Cloud`}
                          title="Hapus dari Cloud"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 sm:h-8 sm:w-8 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      <QuotaUpgradeModal
        reason={upgradeReason}
        onClose={() => setUpgradeReason(null)}
        onNavigatePricing={() => onNavigate('/paket')}
      />

      <PublishPublicTemplateModal
        template={publishTarget}
        onClose={() => setPublishTarget(null)}
        onNavigatePricing={() => onNavigate('/paket')}
      />

      <ToolLoginGateModal
        open={Boolean(pendingToolAction)}
        kind={pendingToolAction?.kind ?? 'photo_layout'}
        projectName={
          pendingToolAction && 'projectName' in pendingToolAction
            ? pendingToolAction.projectName
            : undefined
        }
        actionHint={
          pendingToolAction?.type === 'duplicate'
            ? 'Masuk dengan akun Google untuk menduplikasi proyek ini ke Studio Anda.'
            : pendingToolAction?.type === 'open_create' ||
              pendingToolAction?.type === 'switch_create'
            ? 'Masuk dengan akun Google untuk membuat proyek baru dan membukanya di editor.'
            : undefined
        }
        pendingRoute={
          pendingToolAction?.type === 'open' || pendingToolAction?.type === 'open_calculator'
            ? pendingToolAction.route
            : undefined
        }
        onClose={() => setPendingToolAction(null)}
        onAuthenticated={handleToolAuthSuccess}
      />
    </div>
  );
}
