import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  ImagePlus,
  FileArchive,
  SlidersHorizontal,
  UserPlus,
  Loader2,
  Lock,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Check,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { fetchGoogleSheetCsv } from '@/src/lib/cloud/v4-service';
import type { BulkRow } from '@/src/types/session';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import {
  autoMatchColumns,
  downloadExcelTemplate,
  extractHeadersAndRows,
  parseExcelFile,
  type ParsedWorkbookInfo,
} from '@/src/lib/excel/parser';
import {
  findEmptyCellIssues,
  getPhotoMatchSummary,
} from '@/src/lib/excel/validator';
import {
  extractPhotosFromZip,
  optimizeParticipantPhotoBlob,
  type ZipDuplicateWarning,
} from '@/src/lib/excel/photo-zip';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { createId } from '@/src/lib/utils/id';
import { Modal } from '@/src/components/ui/Modal';
import { PhotoMapperModal, type ZipSkippedSummary } from './PhotoMapperModal';
import { GoogleSheetsImportModal } from '@/src/components/workspace/GoogleSheetsImportModal';

const MAX_EXCEL_FILE_BYTES = 25 * 1024 * 1024;
const MAX_SINGLE_PHOTO_BYTES = 25 * 1024 * 1024;
const EMPTY_ISSUES_PER_PAGE = 25;

interface ExcelUploadWizardProps {
  onNavigate?: (path: string) => void;
}

export function ExcelUploadWizard({ onNavigate }: ExcelUploadWizardProps) {
  const template = useEditorStore((s) => s.template);
  const setGoogleSheetUrl = useEditorStore((s) => s.setGoogleSheetUrl);

  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const isPaidActive = useAccountStore((s) => s.isPaidActive);

  const bulkRows = useSessionStore((s) => s.bulkRows);
  const bulkPhotoMap = useSessionStore((s) => s.bulkPhotoMap);
  const setBulkData = useSessionStore((s) => s.setBulkData);
  const addBulkRow = useSessionStore((s) => s.addBulkRow);
  const updateBulkCell = useSessionStore((s) => s.updateBulkCell);
  const updateBulkCellsBatch = useSessionStore((s) => s.updateBulkCellsBatch);
  const deleteBulkRow = useSessionStore((s) => s.deleteBulkRow);
  const addBulkPhotoEntries = useSessionStore((s) => s.addBulkPhotoEntries);
  const setManualBulkPhoto = useSessionStore((s) => s.setManualBulkPhoto);
  const clearBulkPhotos = useSessionStore((s) => s.clearBulkPhotos);
  const clearBulkData = useSessionStore((s) => s.clearBulkData);

  const toast = useUiStore((s) => s.toast);

  const excelInputRef = useRef<HTMLInputElement>(null);
  const photosInputRef = useRef<HTMLInputElement>(null);
  const zipPhotosInputRef = useRef<HTMLInputElement>(null);

  // Wizard state
  const [wbInfo, setWbInfo] = useState<ParsedWorkbookInfo | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [wizardStep, setWizardStep] = useState<'sheet' | 'map'>('sheet');
  const [parsingExcel, setParsingExcel] = useState(false);
  const [committingExcel, setCommittingExcel] = useState(false);

  // 2-step destructive confirmation states
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmClearPhotos, setConfirmClearPhotos] = useState(false);

  // Empty cell validation modal
  const [emptyModalOpen, setEmptyModalOpen] = useState(false);
  const [emptyDrafts, setEmptyDrafts] = useState<Record<string, string>>({});
  const [emptyPage, setEmptyPage] = useState(0);
  const [confirmDeleteIssueRowId, setConfirmDeleteIssueRowId] = useState<string | null>(null);

  // Google Sheets direct import modal (Pro, Instansi & Admin)
  const [sheetsModalOpen, setSheetsModalOpen] = useState(false);
  const [refreshingSheet, setRefreshingSheet] = useState(false);

  const paidOrAdmin = isAdmin || isPaidActive();
  const canUseSheets = Boolean(authReady && user && user.emailVerified && paidOrAdmin);

  // Photo ZIP & Mapper state
  const [photoMapperOpen, setPhotoMapperOpen] = useState(false);
  const [photoProgress, setPhotoProgress] = useState<{
    processed: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [uploadingMissingKey, setUploadingMissingKey] = useState<string | null>(null);
  const [zipDuplicates, setZipDuplicates] = useState<ZipDuplicateWarning[]>([]);
  const [zipSkipped, setZipSkipped] = useState<ZipSkippedSummary | null>(null);

  const activeKeys = useMemo(
    () => (template ? getActiveVariableKeys(template) : new Set<string>()),
    [template]
  );

  const recipientVars = useMemo(() => {
    if (!template) return [];
    return Object.values(template.variables).filter(
      (v) => v.scope === 'recipient' && activeKeys.has(v.key)
    );
  }, [template, activeKeys]);

  const liveEmptyIssues = useMemo(
    () => (template ? findEmptyCellIssues(template, bulkRows) : []),
    [template, bulkRows]
  );

  const photoSummary = useMemo(
    () =>
      template
        ? getPhotoMatchSummary(template, bulkRows, bulkPhotoMap)
        : { totalSlots: 0, matched: [], missing: [], emptyCells: [], unusedPhotoKeys: [] },
    [template, bulkRows, bulkPhotoMap]
  );

  const totalGalleryPhotos = Object.keys(bulkPhotoMap).length;

  // Auto-reset 2-step confirmations when datasets become empty
  useEffect(() => {
    if (bulkRows.length === 0) setConfirmClearData(false);
  }, [bulkRows.length]);

  useEffect(() => {
    if (totalGalleryPhotos === 0) setConfirmClearPhotos(false);
  }, [totalGalleryPhotos]);

  // Reset Empty Cell Validation modal state on close
  useEffect(() => {
    if (!emptyModalOpen) {
      setEmptyDrafts({});
      setEmptyPage(0);
      setConfirmDeleteIssueRowId(null);
    }
  }, [emptyModalOpen]);

  // Clamp empty issues page if rows are filled/deleted
  const emptyTotalPages = Math.max(1, Math.ceil(liveEmptyIssues.length / EMPTY_ISSUES_PER_PAGE));
  useEffect(() => {
    if (emptyPage >= emptyTotalPages) {
      setEmptyPage(Math.max(0, emptyTotalPages - 1));
    }
  }, [emptyPage, emptyTotalPages]);

  // Auto-close Google Sheets modal if auth/entitlement drops
  useEffect(() => {
    if (sheetsModalOpen && authReady && !canUseSheets) {
      setSheetsModalOpen(false);
    }
  }, [sheetsModalOpen, authReady, canUseSheets]);

  if (!template) return null;

  const hasImageVars = recipientVars.some((v) => v.type === 'image');

  const closeExcelWizard = () => {
    if (committingExcel) return;
    setWbInfo(null);
    setSelectedSheet('');
    setHeaderRowIdx(0);
    setMapping({});
    setWizardStep('sheet');
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || parsingExcel) return;

    if (file.size > MAX_EXCEL_FILE_BYTES) {
      toast('Ukuran file Excel/CSV terlalu besar (maksimum 25 MB).', 'error');
      return;
    }

    setParsingExcel(true);
    try {
      const info = await parseExcelFile(file);
      if (info.sheetNames.length === 0) {
        toast('File Excel tidak memiliki sheet.', 'error');
        return;
      }
      const firstSheet = info.sheetNames[0];
      setWbInfo(info);
      setSelectedSheet(firstSheet);
      setHeaderRowIdx(0);
      setMapping({});
      setWizardStep('sheet');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membaca file Excel', 'error');
    } finally {
      setParsingExcel(false);
    }
  };

  const currentMatrix = wbInfo && selectedSheet ? wbInfo.sheets[selectedSheet] ?? [] : [];

  const handleGoToMapping = () => {
    if (currentMatrix.length === 0) {
      toast('Sheet yang dipilih kosong dan tidak memiliki baris data.', 'error');
      return;
    }
    const { headers } = extractHeadersAndRows(currentMatrix, headerRowIdx);
    const matched = autoMatchColumns(template, headers);
    setMapping(matched);
    setWizardStep('map');
  };

  const handleCommitExcel = () => {
    if (committingExcel) return;
    setCommittingExcel(true);
    try {
      const { dataRows } = extractHeadersAndRows(currentMatrix, headerRowIdx);
      if (dataRows.length === 0) {
        toast(
          'Tidak ada baris peserta di bawah baris header yang dipilih. Silakan cek baris header di Langkah 1.',
          'error'
        );
        return;
      }

      const nextBulkRows: BulkRow[] = dataRows.map((raw) => {
        const values: Record<string, string> = {};
        for (const v of recipientVars) {
          const mappedCol = mapping[v.key];
          values[v.key] = mappedCol ? (raw[mappedCol] ?? '') : '';
        }
        return {
          rowId: createId(),
          values,
        };
      });

      setBulkData(nextBulkRows, mapping);
      setWbInfo(null);
      setSelectedSheet('');
      setHeaderRowIdx(0);
      setMapping({});
      setWizardStep('sheet');

      const issues = findEmptyCellIssues(template, nextBulkRows);
      if (issues.length > 0) {
        setEmptyModalOpen(true);
      } else {
        toast(`${nextBulkRows.length} baris peserta berhasil diimpor dari Excel.`, 'success');
      }
    } finally {
      setCommittingExcel(false);
    }
  };

  const handleOpenGoogleSheets = () => {
    if (!authReady) {
      toast('Memeriksa status sesi akun, silakan coba sesaat lagi.', 'info');
      return;
    }
    if (!user) {
      toast('Masuk ke akun Pro atau Instansi untuk mengimpor langsung dari Google Sheets.', 'info');
      onNavigate?.('/paket');
      return;
    }
    if (!user.emailVerified) {
      toast('Verifikasi alamat email akun Anda terlebih dahulu untuk memakai Google Sheets.', 'error');
      return;
    }
    if (!paidOrAdmin) {
      toast('Impor langsung Google Sheets tersedia di paket Pro & Instansi.', 'info');
      onNavigate?.('/paket');
      return;
    }
    setSheetsModalOpen(true);
  };

  const handleRefreshGoogleSheet = async () => {
    if (refreshingSheet || !template.googleSheetUrl) return;
    if (!canUseSheets) {
      handleOpenGoogleSheets();
      return;
    }
    setRefreshingSheet(true);
    try {
      const { csv } = await fetchGoogleSheetCsv(template.googleSheetUrl);
      const wb = XLSX.read(csv, { type: 'string', raw: true });
      const sheetNames = wb.SheetNames.length > 0 ? wb.SheetNames : ['GoogleSheets'];
      const sheets: Record<string, unknown[][]> = {};
      for (const name of sheetNames) {
        const ws = wb.Sheets[name];
        sheets[name] = ws
          ? XLSX.utils
              .sheet_to_json<unknown[]>(ws, { header: 1, defval: '' })
              .slice(0, 25000)
          : [];
      }
      const firstSheet = sheetNames[0];
      if (!sheets[firstSheet] || sheets[firstSheet].length === 0) {
        toast('Google Sheets tidak berisi baris data yang dapat dibaca.', 'error');
        return;
      }
      setWbInfo({ fileName: 'Google Sheets (CSV)', sheetNames, sheets });
      setSelectedSheet(firstSheet);
      setHeaderRowIdx(0);
      setMapping({});
      setWizardStep('sheet');
      toast('Data terbaru dari Google Sheets siap dipetakan.', 'success');
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal me-refresh Google Sheets.',
        'error'
      );
    } finally {
      setRefreshingSheet(false);
    }
  };

  const handleAddManualParticipant = () => {
    const initial: Record<string, string> = {};
    for (const v of recipientVars) {
      initial[v.key] = '';
    }
    addBulkRow(initial);
    toast('Baris peserta manual ditambahkan. Edit langsung pada tabel di bawah.', 'info');
  };

  const handleZipPhotosPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || photoProgress) return;

    setPhotoProgress({ processed: 0, total: 1, currentName: file.name });
    try {
      const result = await extractPhotosFromZip(file, (processed, total, currentName) => {
        setPhotoProgress({ processed, total: Math.max(1, total), currentName });
      });

      setZipDuplicates(result.duplicates);
      const nextSkipped: ZipSkippedSummary = {
        skippedUnsupportedCount: result.skippedUnsupported.length,
        heicCount: result.heicCount,
        corruptCount: result.corruptFiles.length,
      };
      setZipSkipped(
        nextSkipped.skippedUnsupportedCount > 0 || nextSkipped.corruptCount > 0
          ? nextSkipped
          : null
      );

      if (result.entries.length === 0) {
        const heicNote =
          result.heicCount > 0
            ? ` Ditemukan ${result.heicCount} file .heic yang perlu dikonversi ke JPG/PNG.`
            : '';
        toast(`Tidak ada file foto (.jpg/.png/.webp) yang terbaca di dalam ZIP.${heicNote}`, 'error');
        return;
      }

      addBulkPhotoEntries(
        result.entries.map((entry) => ({
          filename: entry.filename,
          blob: entry.blob,
        }))
      );

      // Evaluasi status pencocokan menggunakan peta foto terbaru setelah merge
      const mergedMap: Record<string, Blob> = { ...bulkPhotoMap };
      for (const entry of result.entries) {
        mergedMap[entry.normalizedKey] = entry.blob;
      }
      const postSummary = getPhotoMatchSummary(template, bulkRows, mergedMap);
      const needsMapping =
        result.duplicates.length > 0 ||
        (bulkRows.length > 0 &&
          (postSummary.missing.length > 0 || postSummary.emptyCells.length > 0));

      if (needsMapping) {
        setPhotoMapperOpen(true);
        toast(
          `${result.entries.length} foto diekstrak dari ZIP. Silakan selesaikan pemetaan yang belum cocok.`,
          'info'
        );
      } else if (bulkRows.length > 0) {
        toast(
          `${result.entries.length} foto dari ZIP selesai diproses — 100% peserta cocok!`,
          'success'
        );
      } else {
        toast(
          `${result.entries.length} foto berhasil dimuat ke galeri. Unggah Excel atau tambah peserta manual untuk mencocokkan.`,
          'success'
        );
      }
    } catch (err) {
      toast(
        err instanceof Error
          ? `Gagal membaca arsip ZIP: ${err.message}`
          : 'File ZIP tidak valid atau rusak.',
        'error'
      );
    } finally {
      setPhotoProgress(null);
    }
  };

  const handleMultiPhotosPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0 || photoProgress) return;

    setPhotoProgress({ processed: 0, total: files.length, currentName: files[0].name });
    try {
      const entries: Array<{ filename: string; blob: Blob }> = [];
      let failed = 0;

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setPhotoProgress({ processed: i + 1, total: files.length, currentName: f.name });
        if (f.size > MAX_SINGLE_PHOTO_BYTES) {
          failed += 1;
          continue;
        }
        try {
          const optimized = await optimizeParticipantPhotoBlob(f, f.name);
          entries.push({ filename: f.name.trim(), blob: optimized });
        } catch {
          failed += 1;
        }
      }

      if (entries.length > 0) {
        addBulkPhotoEntries(entries);
        toast(
          failed > 0
            ? `${entries.length} foto ditambahkan ke galeri (${failed} file tidak valid/melebihi 25 MB dilewati).`
            : `${entries.length} foto ditambahkan ke galeri pencocokan.`,
          'success'
        );
      } else {
        toast('Tidak ada foto valid yang dapat dimuat.', 'error');
      }
    } finally {
      setPhotoProgress(null);
    }
  };

  const commitSingleEmptyDraft = (rowId: string, variableKey: string) => {
    const draftKey = `${rowId}::${variableKey}`;
    const trimmed = (emptyDrafts[draftKey] ?? '').trim();
    if (!trimmed) return;
    updateBulkCell(rowId, variableKey, trimmed);
    setEmptyDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
  };

  const flushAllEmptyDraftsAndClose = () => {
    const updates: Array<{ rowId: string; variableKey: string; value: string }> = [];
    for (const issue of liveEmptyIssues) {
      const draftKey = `${issue.rowId}::${issue.variableKey}`;
      const trimmed = (emptyDrafts[draftKey] ?? '').trim();
      if (trimmed) {
        updates.push({ rowId: issue.rowId, variableKey: issue.variableKey, value: trimmed });
      }
    }
    if (updates.length > 0) {
      updateBulkCellsBatch(updates);
    }
    setEmptyModalOpen(false);
    toast(
      updates.length > 0
        ? `${updates.length} sel kosong berhasil disimpan. Data peserta siap dipratinjau.`
        : 'Data peserta siap dipratinjau dan diekspor.',
      'info'
    );
  };

  const missingPhotos = photoSummary.missing;
  const unmappedTotalCount = photoSummary.missing.length + photoSummary.emptyCells.length;
  const pagedEmptyIssues = liveEmptyIssues.slice(
    emptyPage * EMPTY_ISSUES_PER_PAGE,
    (emptyPage + 1) * EMPTY_ISSUES_PER_PAGE
  );

  return (
    <div className="space-y-4">
      {/* Action Bar: Download Excel Template + Upload Excel + Tambah Peserta Manual */}
      <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Data Massal Excel (.xlsx) &amp; Input Manual
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Unggah file Excel dengan Column Mapper atau tambah daftar peserta secara manual.
            </p>
          </div>
          {bulkRows.length > 0 && (
            confirmClearData ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    clearBulkData();
                    setZipDuplicates([]);
                    setZipSkipped(null);
                    setConfirmClearData(false);
                    toast('Seluruh baris peserta massal telah dihapus.', 'info');
                  }}
                  className="inline-flex h-7 items-center rounded-md bg-red-600 px-2 text-[11px] font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                >
                  Yakin Hapus ({bulkRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearData(false)}
                  className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearData(true)}
                className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
              >
                Hapus Data ({bulkRows.length})
              </button>
            )
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              try {
                downloadExcelTemplate(template);
                toast('Template Excel (.xlsx) berhasil diunduh.', 'success');
              } catch (err) {
                toast(
                  err instanceof Error ? err.message : 'Gagal membuat file template Excel.',
                  'error'
                );
              }
            }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Download className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Unduh Template .xlsx</span>
          </button>

          <button
            type="button"
            disabled={parsingExcel}
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
          >
            {parsingExcel ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>
              {parsingExcel
                ? 'Membaca Excel...'
                : bulkRows.length > 0
                ? 'Ganti File Excel'
                : 'Unggah File Excel'}
            </span>
          </button>
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFilePicked}
            className="hidden"
          />
        </div>

        {/* Direct Google Sheets Import & Refresh (Pro, Instansi & Admin) */}
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            disabled={!authReady}
            onClick={handleOpenGoogleSheets}
            className="inline-flex h-10 flex-1 items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/80 disabled:opacity-60 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">
                {template.googleSheetUrl
                  ? 'Google Sheets Terhubung (Ganti)'
                  : 'Impor Langsung dari Google Sheets'}
              </span>
            </span>
            {!authReady ? (
              <span className="shrink-0 text-[10px] font-medium text-emerald-700/70 dark:text-emerald-400/70">
                Memuat...
              </span>
            ) : !paidOrAdmin ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                <Lock className="h-3 w-3" />
                Pro / Instansi
              </span>
            ) : !user?.emailVerified ? (
              <span className="shrink-0 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                Verifikasi Email
              </span>
            ) : (
              <span className="shrink-0 text-[10px] font-medium text-emerald-700/80 dark:text-emerald-400/80">
                {template.googleSheetUrl ? 'Ubah' : 'Siap'}
              </span>
            )}
          </button>

          {canUseSheets && template.googleSheetUrl && (
            <button
              type="button"
              disabled={refreshingSheet}
              onClick={handleRefreshGoogleSheet}
              title="Tarik ulang data terbaru dari Google Sheets tersimpan"
              aria-label="Refresh data Google Sheets"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-zinc-950 dark:text-emerald-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingSheet ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        {bulkRows.length === 0 && (
          <button
            type="button"
            onClick={handleAddManualParticipant}
            className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 text-xs font-semibold text-zinc-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>+ Tambah Peserta Manual (Tanpa Excel)</span>
          </button>
        )}

        {bulkRows.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span className="flex items-center gap-2 font-medium tabular-nums">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {bulkRows.length} peserta dimuat &amp; tersimpan otomatis.
            </span>
            {liveEmptyIssues.length > 0 && (
              <button
                type="button"
                onClick={() => setEmptyModalOpen(true)}
                className="font-semibold text-amber-700 underline dark:text-amber-300"
              >
                Periksa Sel Kosong ({liveEmptyIssues.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk Photo ZIP Upload & Visual Mapper (always visible in Bulk Mode if template has dynamic image vars) */}
      {hasImageVars && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Galeri &amp; Pencocokan Foto Massal
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Unggah arsip <code className="font-mono">.zip</code> berisi seluruh foto peserta atau
                pilih banyak file langsung. Cocok eksak (nama + ekstensi, tidak peka huruf besar/kecil).
              </p>
            </div>
            {totalGalleryPhotos > 0 && (
              confirmClearPhotos ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearBulkPhotos();
                      setZipDuplicates([]);
                      setZipSkipped(null);
                      setConfirmClearPhotos(false);
                      toast('Seluruh foto di galeri sesi telah dibersihkan.', 'info');
                    }}
                    className="inline-flex h-7 items-center rounded-md bg-red-600 px-2 text-[11px] font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                  >
                    Yakin Hapus ({totalGalleryPhotos})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearPhotos(false)}
                    className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearPhotos(true)}
                  className="text-[11px] font-medium text-red-600 hover:underline whitespace-nowrap dark:text-red-400"
                >
                  Hapus Semua Foto ({totalGalleryPhotos})
                </button>
              )
            )}
          </div>

          {/* Upload Buttons: ZIP Primary + Multi-Upload */}
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={Boolean(photoProgress)}
              onClick={() => zipPhotosInputRef.current?.click()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950"
            >
              <FileArchive className="h-3.5 w-3.5 shrink-0" />
              <span>Unggah ZIP Foto (.zip)</span>
            </button>
            <input
              ref={zipPhotosInputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              onChange={handleZipPhotosPicked}
              className="hidden"
            />

            <button
              type="button"
              disabled={Boolean(photoProgress)}
              onClick={() => photosInputRef.current?.click()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-50 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              <ImagePlus className="h-3.5 w-3.5 shrink-0" />
              <span>Multi-Upload Foto</span>
            </button>
            <input
              ref={photosInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={handleMultiPhotosPicked}
              className="hidden"
            />
          </div>

          {/* Extraction / Optimization Progress Bar */}
          {photoProgress && (
            <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-indigo-900 dark:text-indigo-200">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  <span className="truncate">
                    Memproses {photoProgress.processed}/{photoProgress.total} foto... ({photoProgress.currentName})
                  </span>
                </span>
                <span className="font-mono tabular-nums shrink-0">
                  {Math.round((photoProgress.processed / Math.max(1, photoProgress.total)) * 100)}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-950">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((photoProgress.processed / Math.max(1, photoProgress.total)) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Photo Mapper Button + Live Status */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="space-y-0.5 tabular-nums">
              {bulkRows.length === 0 ? (
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  <strong>{totalGalleryPhotos}</strong> foto siap di galeri — unggah Excel atau tambah peserta manual untuk mulai mencocokkan.
                </div>
              ) : (
                <>
                  <div className="font-medium text-zinc-800 dark:text-zinc-200">
                    Cocok: <span className="text-emerald-700 dark:text-emerald-400">{photoSummary.matched.length}/{photoSummary.totalSlots}</span> · Galeri:{' '}
                    <span>{totalGalleryPhotos}</span> ({photoSummary.unusedPhotoKeys.length} sisa)
                  </div>
                  {unmappedTotalCount > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400">
                      {photoSummary.missing.length > 0 && `${photoSummary.missing.length} nama tidak ditemukan`}
                      {photoSummary.missing.length > 0 && photoSummary.emptyCells.length > 0 && ' · '}
                      {photoSummary.emptyCells.length > 0 && `${photoSummary.emptyCells.length} belum ada nama file`}
                    </div>
                  )}
                </>
              )}
            </div>

            {(totalGalleryPhotos > 0 || bulkRows.length > 0) && (
              <button
                type="button"
                onClick={() => setPhotoMapperOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 text-[11px] font-semibold text-zinc-800 transition-colors hover:border-indigo-500 hover:text-indigo-700 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-400"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  Pemetaan Foto
                  {unmappedTotalCount > 0 ? ` (${unmappedTotalCount})` : ''}
                </span>
              </button>
            )}
          </div>

          {/* Skipped / Duplicate Quick Notice */}
          {(zipDuplicates.length > 0 || zipSkipped) && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
              {zipDuplicates.length > 0 && (
                <div>
                  <strong>{zipDuplicates.length} nama duplikat</strong> antar sub-folder di ZIP diberi awalan nama folder agar tidak tertimpa.
                </div>
              )}
              {zipSkipped && zipSkipped.skippedUnsupportedCount > 0 && (
                <div>
                  {zipSkipped.skippedUnsupportedCount} file non-gambar dilewati
                  {zipSkipped.heicCount > 0
                    ? ` (${zipSkipped.heicCount} file .heic perlu dikonversi ke JPG/PNG)`
                    : ''}
                  .
                </div>
              )}
              {zipSkipped && zipSkipped.corruptCount > 0 && (
                <div>{zipSkipped.corruptCount} file rusak dilewati.</div>
              )}
            </div>
          )}

          {/* Compact Missing Photo Warning List (non-blocking) */}
          {bulkRows.length > 0 && missingPhotos.length > 0 && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {missingPhotos.length} foto belum cocok (tidak memblokir ekspor)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoMapperOpen(true)}
                  className="text-[11px] font-semibold text-indigo-700 underline whitespace-nowrap dark:text-indigo-300"
                >
                  Petakan Sekarang
                </button>
              </div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto">
                {missingPhotos.slice(0, 6).map((mp) => {
                  const rowSlotKey = `${mp.rowId}-${mp.variableKey}`;
                  const isRowUploading = uploadingMissingKey === rowSlotKey;
                  return (
                    <div
                      key={rowSlotKey}
                      className="flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs dark:bg-zinc-900"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">
                          {mp.recipientLabel}
                        </span>{' '}
                        <span className="font-mono text-[11px] text-zinc-500">
                          ({mp.expectedFilename})
                        </span>
                      </div>
                      <label
                        className={`inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 ${
                          isRowUploading || Boolean(uploadingMissingKey)
                            ? 'pointer-events-none opacity-60'
                            : 'cursor-pointer'
                        }`}
                      >
                        {isRowUploading && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{isRowUploading ? 'Memproses...' : 'Unggah 1 Foto'}</span>
                        <input
                          type="file"
                          disabled={Boolean(uploadingMissingKey)}
                          accept="image/png,image/jpeg,image/webp"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f || uploadingMissingKey) return;
                            if (f.size > MAX_SINGLE_PHOTO_BYTES) {
                              toast('Ukuran foto terlalu besar (maksimum 25 MB).', 'error');
                              return;
                            }
                            setUploadingMissingKey(rowSlotKey);
                            try {
                              const optimized = await optimizeParticipantPhotoBlob(f, f.name);
                              setManualBulkPhoto(mp.expectedFilename, optimized);
                              toast(`Foto "${mp.expectedFilename}" terpasang.`, 'success');
                            } catch (err) {
                              toast(
                                err instanceof Error ? err.message : 'File gambar tidak valid.',
                                'error'
                              );
                            } finally {
                              setUploadingMissingKey(null);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                  );
                })}
                {missingPhotos.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setPhotoMapperOpen(true)}
                    className="w-full pt-1 text-center text-[11px] font-medium text-amber-800 hover:underline dark:text-amber-300"
                  >
                    Lihat semua {missingPhotos.length} foto belum cocok di Studio Pemetaan →
                  </button>
                )}
              </div>
            </div>
          )}

          {bulkRows.length > 0 && missingPhotos.length === 0 && photoSummary.emptyCells.length === 0 && (
            <p className="mt-2.5 text-xs text-emerald-700 dark:text-emerald-400">
              Seluruh foto peserta telah cocok 100% dengan galeri.
            </p>
          )}
        </div>
      )}

      {/* Visual Photo Mapper Modal */}
      <PhotoMapperModal
        open={photoMapperOpen}
        onClose={() => setPhotoMapperOpen(false)}
        duplicateWarnings={zipDuplicates}
        skippedSummary={zipSkipped}
      />

      {/* Google Sheets Direct Import Modal (Pro, Instansi & Admin) */}
      <GoogleSheetsImportModal
        open={sheetsModalOpen}
        onClose={() => setSheetsModalOpen(false)}
        initialUrl={template.googleSheetUrl}
        onWorkbookLoaded={(info, sourceUrl) => {
          if (sourceUrl) setGoogleSheetUrl(sourceUrl);
          const firstSheet = info.sheetNames[0];
          setWbInfo(info);
          setSelectedSheet(firstSheet);
          setHeaderRowIdx(0);
          setMapping({});
          setWizardStep('sheet');
          toast(`Berhasil memuat "${info.fileName}" dari Google Sheets.`, 'success');
        }}
      />

      {/* Wizard Modal: Sheet Picker + Header Row + Column Mapper */}
      <Modal
        open={Boolean(wbInfo)}
        onClose={closeExcelWizard}
        disableClose={committingExcel}
        title={
          wizardStep === 'sheet'
            ? 'Langkah 1/2 — Pilih Sheet & Baris Header'
            : 'Langkah 2/2 — Pemetaan Kolom Excel (Column Mapper)'
        }
        subtitle={
          wizardStep === 'sheet'
            ? 'Klik baris yang berisi nama kolom header pada tabel pratinjau di bawah.'
            : 'Cocokkan setiap variabel sertifikat dengan kolom yang sesuai dari Excel Anda.'
        }
        maxWidthClass="max-w-3xl"
        footer={
          wizardStep === 'sheet' ? (
            <>
              <button
                type="button"
                onClick={closeExcelWizard}
                className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={currentMatrix.length === 0}
                onClick={handleGoToMapping}
                className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Lanjut ke Pemetaan Kolom
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={committingExcel}
                onClick={() => setWizardStep('sheet')}
                className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={committingExcel}
                onClick={handleCommitExcel}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {committingExcel && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Terapkan Data Peserta</span>
              </button>
            </>
          )
        }
      >
        {wbInfo && wizardStep === 'sheet' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Sheet:</span>
                <select
                  value={selectedSheet}
                  onChange={(e) => {
                    setSelectedSheet(e.target.value);
                    setHeaderRowIdx(0);
                  }}
                  className="h-9 rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {wbInfo.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="text-xs text-zinc-500 tabular-nums">
                Baris header dipilih: <strong>Baris #{headerRowIdx + 1}</strong>
              </span>
            </div>

            {currentMatrix.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                Sheet <strong>{selectedSheet}</strong> tidak memiliki baris data. Silakan pilih sheet lain.
              </div>
            ) : (
              <div className="max-h-72 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full border-collapse text-left text-xs">
                  <tbody>
                    {currentMatrix.slice(0, 12).map((row, rIdx) => {
                      const isHeader = rIdx === headerRowIdx;
                      return (
                        <tr
                          key={rIdx}
                          onClick={() => setHeaderRowIdx(rIdx)}
                          className={`cursor-pointer border-b border-zinc-200 transition-colors dark:border-zinc-800 ${
                            isHeader
                              ? 'bg-indigo-50 font-semibold text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                              : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                          }`}
                        >
                          <td className="w-12 border-r border-zinc-200 bg-zinc-50 px-2 py-1.5 font-mono text-[11px] text-zinc-500 tabular-nums dark:border-zinc-800 dark:bg-zinc-950">
                            {rIdx + 1}
                          </td>
                          {(row ?? []).slice(0, 8).map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="max-w-[160px] truncate border-r border-zinc-200 px-2.5 py-1.5 dark:border-zinc-800"
                            >
                              {String(cell ?? '')}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {wbInfo && wizardStep === 'map' && (
          <div className="space-y-3">
            {(() => {
              const { headers, dataRows } = extractHeadersAndRows(currentMatrix, headerRowIdx);
              const firstSample = dataRows[0] ?? {};
              return (
                <>
                  <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                    Ditemukan <strong>{dataRows.length} baris peserta</strong> dari sheet{' '}
                    <strong>{selectedSheet}</strong>.
                  </p>
                  {dataRows.length === 0 && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                    >
                      Tidak ditemukan baris data di bawah Baris #{headerRowIdx + 1}. Klik{' '}
                      <strong>Kembali</strong> untuk memilih baris header yang sesuai.
                    </div>
                  )}
                  <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {recipientVars.map((v) => {
                      const mappedCol = mapping[v.key] ?? '';
                      return (
                        <div
                          key={v.key}
                          className="grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-12"
                        >
                          <div className="sm:col-span-5">
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {v.displayLabel}{' '}
                              {v.required && <span className="text-red-500">*</span>}
                            </div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              {`{{${v.key}}}`}
                            </div>
                          </div>
                          <div className="sm:col-span-4">
                            <select
                              aria-label={`Pilih kolom Excel untuk ${v.displayLabel}`}
                              value={mappedCol}
                              onChange={(e) =>
                                setMapping((m) => ({ ...m, [v.key]: e.target.value }))
                              }
                              className="h-9 w-full rounded-md border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            >
                              <option value="">
                                {v.type === 'counter'
                                  ? '— Otomatis dari Counter —'
                                  : '— Tidak dipetakan —'}
                              </option>
                              {headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="truncate text-[11px] text-zinc-500 sm:col-span-3">
                            {mappedCol ? `Contoh: ${firstSample[mappedCol] || '(kosong)'}` : '—'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Modal Validasi Sel Kosong */}
      <Modal
        open={emptyModalOpen}
        onClose={() => setEmptyModalOpen(false)}
        title="Validasi Sel Kosong Ditemukan"
        subtitle="Beberapa sel pada variabel wajib masih kosong. Isi langsung di sini (tekan Enter atau Simpan), hapus baris, atau lanjutkan apa adanya."
        maxWidthClass="max-w-2xl"
        footer={
          <button
            type="button"
            onClick={flushAllEmptyDraftsAndClose}
            className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            {liveEmptyIssues.length === 0 ? 'Selesai — Semua Terisi' : 'Simpan & Lanjutkan'}
          </button>
        }
      >
        {liveEmptyIssues.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5" />
            <span>Seluruh sel wajib telah terisi lengkap!</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {pagedEmptyIssues.map((issue) => {
                const draftKey = `${issue.rowId}::${issue.variableKey}`;
                const draftVal = emptyDrafts[draftKey] ?? '';
                const isConfirmingRow = confirmDeleteIssueRowId === issue.rowId;
                return (
                  <div
                    key={draftKey}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800"
                  >
                    <span className="w-16 font-mono text-[11px] text-zinc-500 tabular-nums">
                      Baris #{issue.rowIndex + 1}
                    </span>
                    <span className="w-32 truncate font-semibold text-zinc-800 dark:text-zinc-200">
                      {issue.variableLabel}
                    </span>
                    <input
                      type="text"
                      value={draftVal}
                      placeholder="Isi nilai di sini..."
                      aria-label={`Isi ${issue.variableLabel} untuk Baris ${issue.rowIndex + 1}`}
                      onChange={(e) =>
                        setEmptyDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitSingleEmptyDraft(issue.rowId, issue.variableKey);
                        }
                      }}
                      onBlur={() => commitSingleEmptyDraft(issue.rowId, issue.variableKey)}
                      className="h-8 min-w-[140px] flex-1 rounded border border-zinc-200 bg-white px-2 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    {draftVal.trim() && (
                      <button
                        type="button"
                        onClick={() => commitSingleEmptyDraft(issue.rowId, issue.variableKey)}
                        title="Simpan nilai sel ini"
                        aria-label="Simpan nilai sel"
                        className="flex h-8 w-8 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isConfirmingRow ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            deleteBulkRow(issue.rowId);
                            setConfirmDeleteIssueRowId(null);
                          }}
                          className="h-8 rounded bg-red-600 px-2 text-[11px] font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                        >
                          Hapus?
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteIssueRowId(null)}
                          className="h-8 rounded border border-zinc-200 px-2 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteIssueRowId(issue.rowId)}
                        title="Hapus baris peserta ini"
                        aria-label={`Hapus baris peserta #${issue.rowIndex + 1}`}
                        className="flex h-8 w-8 items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {emptyTotalPages > 1 && (
              <div className="flex items-center justify-between gap-2 border-t border-zinc-200 pt-2 text-[11px] text-zinc-500 tabular-nums dark:border-zinc-800 dark:text-zinc-400">
                <span>
                  Halaman {emptyPage + 1} / {emptyTotalPages} ({liveEmptyIssues.length} sel kosong)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={emptyPage <= 0}
                    onClick={() => setEmptyPage((p) => Math.max(0, p - 1))}
                    aria-label="Halaman sebelumnya"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={emptyPage >= emptyTotalPages - 1}
                    onClick={() => setEmptyPage((p) => Math.min(emptyTotalPages - 1, p + 1))}
                    aria-label="Halaman berikutnya"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-700 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
