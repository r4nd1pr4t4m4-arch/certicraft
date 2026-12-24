import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Unlink2,
  RefreshCw,
  Image as ImageIcon,
  FolderOpen,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Link2,
} from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { getPhotoMatchSummary } from '@/src/lib/excel/validator';
import {
  optimizeParticipantPhotoBlob,
  suggestPhotosForSlot,
  type ZipDuplicateWarning,
} from '@/src/lib/excel/photo-zip';
import { Modal } from '@/src/components/ui/Modal';

export interface ZipSkippedSummary {
  skippedUnsupportedCount: number;
  heicCount: number;
  corruptCount: number;
}

interface PhotoMapperModalProps {
  open: boolean;
  onClose: () => void;
  duplicateWarnings?: ZipDuplicateWarning[];
  skippedSummary?: ZipSkippedSummary | null;
}

interface UnmappedItem {
  slotKey: string;
  rowIndex: number;
  rowId: string;
  recipientLabel: string;
  variableKey: string;
  variableLabel: string;
  expectedFilename: string;
  kind: 'missing' | 'empty';
}

const PARTICIPANTS_PER_PAGE = 40;
const MAX_SINGLE_UPLOAD_BYTES = 25 * 1024 * 1024;

export function PhotoMapperModal({
  open,
  onClose,
  duplicateWarnings = [],
  skippedSummary = null,
}: PhotoMapperModalProps) {
  const template = useEditorStore((s) => s.template);
  const bulkRows = useSessionStore((s) => s.bulkRows);
  const bulkPhotoMap = useSessionStore((s) => s.bulkPhotoMap);
  const bulkPhotoNames = useSessionStore((s) => s.bulkPhotoNames);
  const updateBulkCell = useSessionStore((s) => s.updateBulkCell);
  const addBulkPhotoEntries = useSessionStore((s) => s.addBulkPhotoEntries);
  const setPreviewIndex = useSessionStore((s) => s.setPreviewIndex);
  const toast = useUiStore((s) => s.toast);

  const [activeTab, setActiveTab] = useState<'unmapped' | 'matched'>('unmapped');
  const [varFilter, setVarFilter] = useState<string>('all');
  const [participantQuery, setParticipantQuery] = useState('');
  const [photoQuery, setPhotoQuery] = useState('');
  const [showUsedPhotos, setShowUsedPhotos] = useState(false);
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);
  const [replacingMatchedKey, setReplacingMatchedKey] = useState<string | null>(null);
  const [uploadingSlotKey, setUploadingSlotKey] = useState<string | null>(null);
  const [listPage, setListPage] = useState(1);

  // Reset all transient modal states cleanly when closed
  useEffect(() => {
    if (!open) {
      setActiveTab('unmapped');
      setVarFilter('all');
      setParticipantQuery('');
      setPhotoQuery('');
      setShowUsedPhotos(false);
      setSelectedSlotKey(null);
      setReplacingMatchedKey(null);
      setUploadingSlotKey(null);
      setListPage(1);
    }
  }, [open]);

  // Reset participant pagination when filter/tab/query changes
  useEffect(() => {
    setListPage(1);
  }, [activeTab, varFilter, participantQuery]);

  // Manage thumbnail Object URLs cleanly without memory leaks
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) {
      setThumbUrls({});
      return;
    }
    const created: Record<string, string> = {};
    for (const [k, blob] of Object.entries(bulkPhotoMap)) {
      created[k] = URL.createObjectURL(blob);
    }
    setThumbUrls(created);
    return () => {
      Object.values(created).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [open, bulkPhotoMap]);

  const activeKeys = useMemo(
    () => (template ? getActiveVariableKeys(template) : new Set<string>()),
    [template]
  );

  const imageVars = useMemo(() => {
    if (!template) return [];
    return Object.values(template.variables).filter(
      (v) => v.scope === 'recipient' && v.type === 'image' && activeKeys.has(v.key)
    );
  }, [template, activeKeys]);

  const summary = useMemo(() => {
    if (!template) {
      return {
        totalSlots: 0,
        matched: [],
        missing: [],
        emptyCells: [],
        usedPhotoKeys: new Set<string>(),
        unusedPhotoKeys: [],
      };
    }
    return getPhotoMatchSummary(template, bulkRows, bulkPhotoMap);
  }, [template, bulkRows, bulkPhotoMap]);

  const unmappedItems = useMemo<UnmappedItem[]>(() => {
    const list: UnmappedItem[] = [
      ...summary.missing.map((m) => ({
        slotKey: `${m.rowId}::${m.variableKey}`,
        rowIndex: m.rowIndex,
        rowId: m.rowId,
        recipientLabel: m.recipientLabel,
        variableKey: m.variableKey,
        variableLabel: m.variableLabel,
        expectedFilename: m.expectedFilename,
        kind: 'missing' as const,
      })),
      ...summary.emptyCells.map((e) => ({
        slotKey: `${e.rowId}::${e.variableKey}`,
        rowIndex: e.rowIndex,
        rowId: e.rowId,
        recipientLabel: e.recipientLabel,
        variableKey: e.variableKey,
        variableLabel: e.variableLabel,
        expectedFilename: '',
        kind: 'empty' as const,
      })),
    ];
    list.sort((a, b) => a.rowIndex - b.rowIndex || a.variableKey.localeCompare(b.variableKey));
    return list;
  }, [summary]);

  const filteredUnmapped = useMemo(() => {
    const q = participantQuery.trim().toLowerCase();
    return unmappedItems.filter((item) => {
      if (varFilter !== 'all' && item.variableKey !== varFilter) return false;
      if (!q) return true;
      return (
        item.recipientLabel.toLowerCase().includes(q) ||
        item.expectedFilename.toLowerCase().includes(q) ||
        item.variableLabel.toLowerCase().includes(q)
      );
    });
  }, [unmappedItems, varFilter, participantQuery]);

  const filteredMatched = useMemo(() => {
    const q = participantQuery.trim().toLowerCase();
    return summary.matched.filter((item) => {
      if (varFilter !== 'all' && item.variableKey !== varFilter) return false;
      if (!q) return true;
      return (
        item.recipientLabel.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.variableLabel.toLowerCase().includes(q)
      );
    });
  }, [summary.matched, varFilter, participantQuery]);

  const currentListCount =
    activeTab === 'unmapped' ? filteredUnmapped.length : filteredMatched.length;
  const totalPages = Math.max(1, Math.ceil(currentListCount / PARTICIPANTS_PER_PAGE));
  const safePage = Math.min(listPage, totalPages);

  useEffect(() => {
    if (listPage > totalPages) {
      setListPage(totalPages);
    }
  }, [listPage, totalPages]);

  const pagedUnmapped = useMemo(() => {
    const start = (safePage - 1) * PARTICIPANTS_PER_PAGE;
    return filteredUnmapped.slice(start, start + PARTICIPANTS_PER_PAGE);
  }, [filteredUnmapped, safePage]);

  const pagedMatched = useMemo(() => {
    const start = (safePage - 1) * PARTICIPANTS_PER_PAGE;
    return filteredMatched.slice(start, start + PARTICIPANTS_PER_PAGE);
  }, [filteredMatched, safePage]);

  // Keep a sensible default target selected in Unmapped tab
  useEffect(() => {
    if (!open) return;
    if (activeTab === 'unmapped') {
      setReplacingMatchedKey(null);
      if (
        filteredUnmapped.length > 0 &&
        (!selectedSlotKey || !filteredUnmapped.some((u) => u.slotKey === selectedSlotKey))
      ) {
        setSelectedSlotKey(filteredUnmapped[0].slotKey);
      } else if (filteredUnmapped.length === 0) {
        setSelectedSlotKey(null);
      }
    }
  }, [open, activeTab, filteredUnmapped, selectedSlotKey]);

  const galleryKeys = useMemo(() => {
    const baseKeys = showUsedPhotos ? Object.keys(bulkPhotoMap) : summary.unusedPhotoKeys;
    const q = photoQuery.trim().toLowerCase();
    return baseKeys
      .filter((k) => {
        if (!q) return true;
        const disp = (bulkPhotoNames[k] || k).toLowerCase();
        return disp.includes(q) || k.includes(q);
      })
      .sort((a, b) => (bulkPhotoNames[a] || a).localeCompare(bulkPhotoNames[b] || b));
  }, [showUsedPhotos, bulkPhotoMap, summary.unusedPhotoKeys, photoQuery, bulkPhotoNames]);

  const candidatePoolForSuggestions = useMemo(
    () => (showUsedPhotos ? Object.keys(bulkPhotoMap) : summary.unusedPhotoKeys),
    [showUsedPhotos, bulkPhotoMap, summary.unusedPhotoKeys]
  );

  // Compute fuzzy suggestions ONLY for the currently visible page of unmapped items
  const pageSuggestionsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof suggestPhotosForSlot>[0] | undefined>();
    if (!open || activeTab !== 'unmapped' || candidatePoolForSuggestions.length === 0) {
      return map;
    }
    for (const item of pagedUnmapped) {
      const suggestions = suggestPhotosForSlot(
        item.expectedFilename,
        item.recipientLabel,
        candidatePoolForSuggestions,
        bulkPhotoNames
      );
      map.set(item.slotKey, suggestions[0]);
    }
    return map;
  }, [open, activeTab, pagedUnmapped, candidatePoolForSuggestions, bulkPhotoNames]);

  const activeTarget = useMemo(() => {
    if (activeTab === 'matched' && replacingMatchedKey) {
      const m = summary.matched.find(
        (x) => `${x.rowId}::${x.variableKey}` === replacingMatchedKey
      );
      if (!m) return null;
      return {
        slotKey: replacingMatchedKey,
        rowId: m.rowId,
        rowIndex: m.rowIndex,
        variableKey: m.variableKey,
        recipientLabel: m.recipientLabel,
        variableLabel: m.variableLabel,
      };
    }
    if (activeTab === 'unmapped' && selectedSlotKey) {
      const u = unmappedItems.find((x) => x.slotKey === selectedSlotKey);
      if (!u) return null;
      return {
        slotKey: u.slotKey,
        rowId: u.rowId,
        rowIndex: u.rowIndex,
        variableKey: u.variableKey,
        recipientLabel: u.recipientLabel,
        variableLabel: u.variableLabel,
      };
    }
    return null;
  }, [activeTab, replacingMatchedKey, selectedSlotKey, summary.matched, unmappedItems]);

  if (!template) return null;

  const handleAssignPhotoToTarget = (
    rowId: string,
    rowIndex: number,
    variableKey: string,
    photoKey: string
  ) => {
    const displayName = bulkPhotoNames[photoKey] || photoKey;
    updateBulkCell(rowId, variableKey, displayName);
    setPreviewIndex(rowIndex);

    if (activeTab === 'matched') {
      setReplacingMatchedKey(null);
      toast(`Foto berhasil diganti ke "${displayName}".`, 'success');
      return;
    }

    // Advance automatically to the next unmapped item for rapid mapping
    const currentIdx = filteredUnmapped.findIndex(
      (u) => u.rowId === rowId && u.variableKey === variableKey
    );
    const nextItem =
      filteredUnmapped[currentIdx + 1] ?? filteredUnmapped[currentIdx - 1] ?? null;
    setSelectedSlotKey(nextItem ? nextItem.slotKey : null);
    toast(`Foto "${displayName}" dipasangkan dan tabel disinkronkan.`, 'success');
  };

  const handleUnmapPhoto = (rowId: string, variableKey: string, recipientLabel: string) => {
    updateBulkCell(rowId, variableKey, '');
    if (replacingMatchedKey === `${rowId}::${variableKey}`) {
      setReplacingMatchedKey(null);
    }
    toast(`Foto untuk ${recipientLabel} dilepas.`, 'info');
  };

  const handleUploadSingleForSlot = async (
    slotKey: string,
    rowId: string,
    rowIndex: number,
    variableKey: string,
    expectedFilename: string,
    file: File
  ) => {
    if (uploadingSlotKey) return;
    if (file.size > MAX_SINGLE_UPLOAD_BYTES) {
      toast('Ukuran foto melebihi batas maksimal 25 MB.', 'error');
      return;
    }
    setUploadingSlotKey(slotKey);
    try {
      const targetName = expectedFilename.trim() || file.name.trim();
      const optimized = await optimizeParticipantPhotoBlob(file, file.name);
      addBulkPhotoEntries([{ filename: targetName, blob: optimized }]);
      updateBulkCell(rowId, variableKey, targetName);
      setPreviewIndex(rowIndex);
      toast(`Foto "${targetName}" diunggah dan langsung dipasangkan.`, 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'File gambar tidak dapat dibaca atau rusak.',
        'error'
      );
    } finally {
      setUploadingSlotKey(null);
    }
  };

  const totalGalleryCount = Object.keys(bulkPhotoMap).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={Boolean(uploadingSlotKey)}
      title="Studio Pemetaan Foto Peserta"
      subtitle="Pasangkan foto dari galeri .zip ke peserta yang belum cocok. Nama file pada tabel otomatis disinkronkan."
      maxWidthClass="max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            Status:{' '}
            <strong className="text-zinc-900 dark:text-zinc-100">
              {summary.matched.length}/{summary.totalSlots}
            </strong>{' '}
            slot cocok ·{' '}
            <strong className="text-zinc-900 dark:text-zinc-100">
              {summary.unusedPhotoKeys.length}
            </strong>{' '}
            foto belum terpakai
          </span>
          <button
            type="button"
            disabled={Boolean(uploadingSlotKey)}
            onClick={onClose}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Selesai &amp; Tutup
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        {/* Top Summary + Optional Image Variable Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Cocok: {summary.matched.length}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              Tidak Ditemukan: {summary.missing.length}
            </span>
            <span className="text-zinc-600 dark:text-zinc-400">
              Belum Ada Nama: {summary.emptyCells.length}
            </span>
            <span className="text-zinc-600 dark:text-zinc-400">
              Galeri Foto: {totalGalleryCount}
            </span>
          </div>

          {imageVars.length > 1 && (
            <select
              aria-label="Filter variabel foto"
              value={varFilter}
              onChange={(e) => setVarFilter(e.target.value)}
              className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <option value="all">Semua Variabel Foto ({imageVars.length})</option>
              {imageVars.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.displayLabel} ({`{{${v.key}}}`})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Subfolder Duplicate Warning Banner */}
        {duplicateWarnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/75 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-center gap-1.5 font-semibold">
              <FolderOpen className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {duplicateWarnings.length} nama file duplikat antar sub-folder di dalam .zip disimpan tanpa menimpa:
              </span>
            </div>
            <ul className="mt-1.5 max-h-20 list-disc space-y-0.5 overflow-y-auto pl-5 text-[11px]">
              {duplicateWarnings.map((d, i) => (
                <li key={i} className="break-all font-mono">
                  {d.originalPath} → <strong>{d.renamedAs}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Skipped / HEIC / Corrupt Summary Banner */}
        {skippedSummary &&
          (skippedSummary.skippedUnsupportedCount > 0 || skippedSummary.corruptCount > 0) && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              {skippedSummary.skippedUnsupportedCount > 0 && (
                <span>
                  {skippedSummary.skippedUnsupportedCount} file non-gambar / tidak didukung dilewati
                  {skippedSummary.heicCount > 0
                    ? ` (termasuk ${skippedSummary.heicCount} file .heic — konversi ke JPG/PNG agar terbaca)`
                    : ''}
                  .{' '}
                </span>
              )}
              {skippedSummary.corruptCount > 0 && (
                <span>{skippedSummary.corruptCount} file gambar rusak dilewati.</span>
              )}
            </div>
          )}

        {/* Main Split Layout: Left = Participants (2 Tabs), Right = Visual Photo Gallery */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT PANE: Participants */}
          <div className="flex flex-col rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800 dark:bg-zinc-950">
            {/* Tabs + Search */}
            <div className="space-y-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-900">
                <button
                  type="button"
                  aria-pressed={activeTab === 'unmapped'}
                  onClick={() => setActiveTab('unmapped')}
                  className={`h-9 sm:h-8 rounded-md tabular-nums transition-colors whitespace-nowrap ${
                    activeTab === 'unmapped'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Perlu Dipetakan ({unmappedItems.length})
                </button>
                <button
                  type="button"
                  aria-pressed={activeTab === 'matched'}
                  onClick={() => setActiveTab('matched')}
                  className={`h-9 sm:h-8 rounded-md tabular-nums transition-colors whitespace-nowrap ${
                    activeTab === 'matched'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  Sudah Cocok ({summary.matched.length})
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  aria-label="Cari peserta atau nama file acuan"
                  value={participantQuery}
                  onChange={(e) => setParticipantQuery(e.target.value)}
                  placeholder="Cari nama peserta atau nama file acuan..."
                  className="h-9 sm:h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-2.5 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Participant List */}
            <div className="max-h-[280px] flex-1 divide-y divide-zinc-200 overflow-y-auto lg:max-h-[420px] dark:divide-zinc-800">
              {bulkRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Belum ada data peserta. Unggah file Excel atau klik{' '}
                  <strong>+ Tambah Peserta Manual</strong> di Tab Data, lalu pasangkan foto dari galeri di sebelah kanan.
                </div>
              ) : activeTab === 'unmapped' ? (
                pagedUnmapped.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
                    <CheckCircle2 className="h-7 w-7 text-emerald-500" />
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {unmappedItems.length === 0
                        ? 'Semua peserta sudah memiliki foto yang cocok!'
                        : 'Tidak ada peserta cocok dengan pencarian.'}
                    </p>
                  </div>
                ) : (
                  pagedUnmapped.map((item) => {
                    const isSelected = selectedSlotKey === item.slotKey;
                    const isUploadingThis = uploadingSlotKey === item.slotKey;
                    const topSuggestion = pageSuggestionsMap.get(item.slotKey);

                    return (
                      <div
                        key={item.slotKey}
                        onClick={() => setSelectedSlotKey(item.slotKey)}
                        className={`cursor-pointer p-3 transition-colors ${
                          isSelected
                            ? 'bg-indigo-50/75 dark:bg-indigo-950/35'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                                #{item.rowIndex + 1}
                              </span>
                              <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {item.recipientLabel}
                              </span>
                              {imageVars.length > 1 && (
                                <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                                  · {item.variableLabel}
                                </span>
                              )}
                            </div>

                            {item.kind === 'missing' ? (
                              <p className="mt-0.5 truncate text-[11px] text-amber-700 dark:text-amber-400">
                                Acuan <span className="font-mono font-medium">{item.expectedFilename}</span> tidak ditemukan di galeri
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                Belum ada nama file — pilih foto di galeri atau unggah manual
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isSelected && (
                              <span className="hidden items-center gap-1 text-[10px] font-semibold text-indigo-600 sm:inline-flex dark:text-indigo-400">
                                Pilih foto <ArrowRight className="h-3 w-3" />
                              </span>
                            )}
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className={`inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 sm:px-2 text-[11px] font-medium text-zinc-700 hover:border-indigo-400 hover:text-indigo-700 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 ${
                                uploadingSlotKey ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                              }`}
                            >
                              {isUploadingThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Upload className="h-3 w-3" />
                              )}
                              <span>{isUploadingThis ? 'Memproses...' : 'Unggah'}</span>
                              <input
                                type="file"
                                disabled={Boolean(uploadingSlotKey)}
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    void handleUploadSingleForSlot(
                                      item.slotKey,
                                      item.rowId,
                                      item.rowIndex,
                                      item.variableKey,
                                      item.expectedFilename,
                                      f
                                    );
                                  }
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>

                        {/* 1-Click Smart Suggestion */}
                        {topSuggestion && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-white px-2.5 py-1.5 dark:border-indigo-900/60 dark:bg-zinc-900">
                            <div className="flex min-w-0 items-center gap-2">
                              {thumbUrls[topSuggestion.normalizedKey] && (
                                <img
                                  src={thumbUrls[topSuggestion.normalizedKey]}
                                  alt={topSuggestion.displayName}
                                  referrerPolicy="no-referrer"
                                  className="h-8 w-8 shrink-0 rounded border border-zinc-200 object-cover dark:border-zinc-700"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                  <Link2 className="h-3 w-3 shrink-0" />
                                  <span className="truncate font-mono">
                                    {topSuggestion.displayName}
                                  </span>
                                </div>
                                <div className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                                  {topSuggestion.reason}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAssignPhotoToTarget(
                                  item.rowId,
                                  item.rowIndex,
                                  item.variableKey,
                                  topSuggestion.normalizedKey
                                );
                              }}
                              className="h-8 sm:h-7 shrink-0 rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
                            >
                              Pasangkan
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : pagedMatched.length === 0 ? (
                <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Belum ada peserta yang cocok dengan foto di galeri.
                </div>
              ) : (
                pagedMatched.map((m) => {
                  const slotKey = `${m.rowId}::${m.variableKey}`;
                  const isReplacing = replacingMatchedKey === slotKey;
                  return (
                    <div
                      key={slotKey}
                      className={`flex flex-wrap items-center justify-between gap-2.5 p-2.5 transition-colors sm:flex-nowrap ${
                        isReplacing
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {thumbUrls[m.normalizedKey] ? (
                          <img
                            src={thumbUrls[m.normalizedKey]}
                            alt={m.filename}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 shrink-0 rounded-md border border-zinc-200 object-cover dark:border-zinc-700"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-zinc-400 dark:bg-zinc-800">
                            <ImageIcon className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                              #{m.rowIndex + 1}
                            </span>
                            <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {m.recipientLabel}
                            </span>
                            {imageVars.length > 1 && (
                              <span className="text-[10px] text-zinc-500">· {m.variableLabel}</span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                            {m.filename}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setReplacingMatchedKey(isReplacing ? null : slotKey)
                          }
                          className={`inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isReplacing
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                          }`}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>{isReplacing ? 'Pilih di Galeri' : 'Ganti'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUnmapPhoto(m.rowId, m.variableKey, m.recipientLabel)
                          }
                          title="Lepas foto dari peserta ini"
                          className="inline-flex h-8 sm:h-7 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-600 hover:border-red-300 hover:bg-red-50 hover:text-red-600 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                        >
                          <Unlink2 className="h-3 w-3" />
                          <span>Lepas</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Participant Pagination Footer (for large datasets) */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 border-t border-zinc-200 px-3 py-2 text-[11px] text-zinc-500 tabular-nums dark:border-zinc-800 dark:text-zinc-400">
                <span>
                  Hal. {safePage}/{totalPages} ({currentListCount} slot)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setListPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman peserta sebelumnya"
                    className="flex h-7 w-7 items-center justify-center rounded border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setListPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Halaman peserta berikutnya"
                    className="flex h-7 w-7 items-center justify-center rounded border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANE: Visual Photo Gallery from ZIP / Uploads */}
          <div className="flex flex-col rounded-xl border border-zinc-200 bg-white lg:col-span-5 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="space-y-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                  Galeri Foto ({galleryKeys.length})
                </h4>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <input
                    type="checkbox"
                    checked={showUsedPhotos}
                    onChange={(e) => setShowUsedPhotos(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  <span>Tampilkan yg terpakai</span>
                </label>
              </div>

              {activeTarget ? (
                <div className="rounded-md bg-indigo-50 px-2.5 py-1.5 text-[11px] text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200">
                  Klik foto di bawah untuk dipasang ke{' '}
                  <strong>
                    #{activeTarget.rowIndex + 1} {activeTarget.recipientLabel}
                  </strong>
                  {imageVars.length > 1 ? ` (${activeTarget.variableLabel})` : ''}.
                </div>
              ) : (
                <div className="rounded-md bg-zinc-100 px-2.5 py-1.5 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                  {activeTab === 'matched'
                    ? 'Klik tombol "Ganti" pada salah satu peserta untuk menukar fotonya.'
                    : 'Pilih salah satu peserta di sisi kiri terlebih dahulu.'}
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  aria-label="Cari nama file foto di galeri"
                  value={photoQuery}
                  onChange={(e) => setPhotoQuery(e.target.value)}
                  placeholder="Cari nama file foto..."
                  className="h-9 sm:h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-2.5 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="max-h-[260px] flex-1 overflow-y-auto p-3 lg:max-h-[380px]">
              {galleryKeys.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  <ImageIcon className="h-6 w-6 text-zinc-300 dark:text-zinc-600" />
                  <p>
                    {totalGalleryCount === 0
                      ? 'Belum ada foto di galeri. Unggah arsip .zip atau pilih file foto terlebih dahulu.'
                      : showUsedPhotos
                      ? 'Tidak ada foto cocok dengan pencarian.'
                      : 'Semua foto di galeri sudah terpakai. Centang "Tampilkan yg terpakai" untuk memakai ulang.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-3">
                  {galleryKeys.map((key) => {
                    const displayName = bulkPhotoNames[key] || key;
                    const isUsed = summary.usedPhotoKeys.has(key);
                    const canClick = Boolean(activeTarget);
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={!canClick}
                        onClick={() => {
                          if (!activeTarget) return;
                          handleAssignPhotoToTarget(
                            activeTarget.rowId,
                            activeTarget.rowIndex,
                            activeTarget.variableKey,
                            key
                          );
                        }}
                        title={
                          canClick
                            ? `Pasangkan ${displayName} ke ${activeTarget?.recipientLabel}`
                            : displayName
                        }
                        className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-all ${
                          canClick
                            ? 'cursor-pointer border-zinc-200 hover:border-indigo-500 hover:ring-2 hover:ring-indigo-500/20 dark:border-zinc-800 dark:hover:border-indigo-400'
                            : 'cursor-default border-zinc-200 opacity-80 dark:border-zinc-800'
                        }`}
                      >
                        <div className="relative aspect-square w-full bg-zinc-100 dark:bg-zinc-900">
                          {thumbUrls[key] && (
                            <img
                              src={thumbUrls[key]}
                              alt={displayName}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}
                          {isUsed && (
                            <span className="absolute right-1 bottom-1 rounded bg-zinc-900/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                              Terpakai
                            </span>
                          )}
                        </div>
                        <div className="w-full truncate px-1.5 py-1 font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                          {displayName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
