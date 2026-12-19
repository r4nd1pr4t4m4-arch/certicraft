import { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Loader2,
  Search,
  ArrowRight,
  AlertCircle,
  TableProperties,
} from 'lucide-react';
import type { ParsedWorkbookInfo } from '@/src/lib/excel/parser';
import {
  getWorkspaceAuthSnapshot,
  subscribeWorkspaceAuth,
  WorkspaceAuthError,
} from '@/src/lib/workspace/google-workspace-auth';
import {
  fetchGoogleSpreadsheetMeta,
  loadGoogleSheetTabAsWorkbook,
  parseSpreadsheetId,
  type GoogleSpreadsheetMeta,
} from '@/src/lib/workspace/workspace-api';
import { GoogleWorkspaceConnectBanner } from './GoogleWorkspaceConnectBanner';
import { Modal } from '@/src/components/ui/Modal';

interface GoogleSheetsImportModalProps {
  open: boolean;
  onClose: () => void;
  onWorkbookLoaded: (wb: ParsedWorkbookInfo) => void;
}

export function GoogleSheetsImportModal({
  open,
  onClose,
  onWorkbookLoaded,
}: GoogleSheetsImportModalProps) {
  const [snap, setSnap] = useState(() => getWorkspaceAuthSnapshot());
  const [urlInput, setUrlInput] = useState('');
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [loadingValues, setLoadingValues] = useState(false);
  const [meta, setMeta] = useState<GoogleSpreadsheetMeta | null>(null);
  const [selectedTab, setSelectedTab] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setSnap(getWorkspaceAuthSnapshot());
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setLoadingMeta(false);
      setLoadingValues(false);
    }
  }, [open]);

  const handleLoadMeta = async () => {
    setErrorMsg(null);
    if (!snap.accessToken) {
      setErrorMsg('Hubungkan akun Google Workspace terlebih dahulu.');
      return;
    }
    const spreadsheetId = parseSpreadsheetId(urlInput);
    if (!spreadsheetId) {
      setErrorMsg(
        'Format tautan atau ID Google Sheets tidak valid. Tempel URL lengkap (https://docs.google.com/spreadsheets/d/...) atau ID spreadsheet.'
      );
      return;
    }

    setLoadingMeta(true);
    setMeta(null);
    setSelectedTab('');
    try {
      const result = await fetchGoogleSpreadsheetMeta(snap.accessToken, spreadsheetId);
      setMeta(result);
      setSelectedTab(result.sheetNames[0] || '');
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca metadata Google Sheets.');
      }
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleImportSelectedTab = async () => {
    if (!snap.accessToken || !meta || !selectedTab) return;
    setErrorMsg(null);
    setLoadingValues(true);
    try {
      const wb = await loadGoogleSheetTabAsWorkbook(snap.accessToken, meta, selectedTab);
      onWorkbookLoaded(wb);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca isi tab Google Sheets.');
    } finally {
      setLoadingValues(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor Langsung dari Google Sheets"
      subtitle="Tarik daftar peserta langsung dari Google Sheets secara baca-saja, lalu petakan kolom secara otomatis."
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!meta || !selectedTab || loadingValues || !snap.accessToken}
            onClick={handleImportSelectedTab}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {loadingValues ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" />
            )}
            <span>{loadingValues ? 'Membaca Baris...' : 'Lanjut ke Pemetaan Kolom'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <GoogleWorkspaceConnectBanner
          serviceLabel="Google Sheets"
          permissionSummary="Aplikasi hanya meminta akses baca-saja ke Google Sheets yang Anda pilih tanpa pernah mengubah isi spreadsheet Anda."
          onConnected={() => setErrorMsg(null)}
        />

        {snap.accessToken && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Tautan (URL) atau ID Google Sheets
              </label>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Salin alamat dari browser saat membuka Google Sheets peserta (pastikan akun Google di
                atas memiliki akses baca ke file tersebut).
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleLoadMeta();
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit"
                  className="h-10 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <button
                  type="button"
                  disabled={loadingMeta || !urlInput.trim()}
                  onClick={handleLoadMeta}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {loadingMeta ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>{loadingMeta ? 'Memuat...' : 'Muat Sheet'}</span>
                </button>
              </div>
            </div>

            {meta && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="flex items-start gap-2.5">
                  <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {meta.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                      Ditemukan {meta.sheetNames.length} tab sheet. Pilih tab yang berisi daftar
                      peserta:
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    <TableProperties className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Pilih Tab Sheet</span>
                  </label>
                  <select
                    value={selectedTab}
                    onChange={(e) => setSelectedTab(e.target.value)}
                    className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    {meta.sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
