import { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Loader2,
  Search,
  ArrowRight,
  AlertCircle,
  TableProperties,
  Link2,
  RefreshCw,
} from 'lucide-react';
import type { ParsedWorkbookInfo } from '@/src/lib/excel/parser';
import { fetchGoogleSheetCsv } from '@/src/lib/cloud/v4-service';
import { useAccountStore } from '@/src/store/useAccountStore';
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
  initialUrl?: string;
  onWorkbookLoaded: (wb: ParsedWorkbookInfo, sourceUrl?: string) => void;
}

type ImportMode = 'csv_proxy' | 'oauth';

export function GoogleSheetsImportModal({
  open,
  onClose,
  initialUrl,
  onWorkbookLoaded,
}: GoogleSheetsImportModalProps) {
  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const isPaidActive = useAccountStore((s) => s.isPaidActive);
  const canUseSheets = Boolean(
    authReady && user && user.emailVerified && (isPaidActive() || isAdmin)
  );

  const [snap, setSnap] = useState(() => getWorkspaceAuthSnapshot());
  const [mode, setMode] = useState<ImportMode>('csv_proxy');
  const [urlInput, setUrlInput] = useState(initialUrl || '');
  const [loadingCsv, setLoadingCsv] = useState(false);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [loadingValues, setLoadingValues] = useState(false);
  const [meta, setMeta] = useState<GoogleSpreadsheetMeta | null>(null);
  const [selectedTab, setSelectedTab] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const isBusy = loadingCsv || loadingMeta || loadingValues;

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setSnap(getWorkspaceAuthSnapshot());
    });
  }, []);

  // Auto-close if auth session ends or loses access while modal is open
  useEffect(() => {
    if (open && authReady && !canUseSheets) {
      onClose();
    }
  }, [open, authReady, canUseSheets, onClose]);

  // Clean lifecycle: initialize urlInput ONLY on open transition and reset all transient state on close
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setUrlInput(initialUrl || '');
      setMeta(null);
      setSelectedTab('');
      setErrorMsg(null);
    } else if (!open && wasOpenRef.current) {
      setMode('csv_proxy');
      setMeta(null);
      setSelectedTab('');
      setErrorMsg(null);
      setLoadingCsv(false);
      setLoadingMeta(false);
      setLoadingValues(false);
    }
    wasOpenRef.current = open;
  }, [open, initialUrl]);

  const handleUrlChange = (next: string) => {
    setUrlInput(next);
    if (meta) {
      setMeta(null);
      setSelectedTab('');
    }
    if (errorMsg) setErrorMsg(null);
  };

  const handleFetchCsvProxy = async () => {
    if (isBusy) return;
    setErrorMsg(null);
    if (!canUseSheets) {
      setErrorMsg(
        'Akses ditolak. Pastikan akun Google terverifikasi dan memiliki paket Pro/Instansi aktif.'
      );
      return;
    }
    const cleanUrl = urlInput.trim();
    if (!cleanUrl) {
      setErrorMsg('Masukkan tautan Google Sheets terlebih dahulu.');
      return;
    }
    setLoadingCsv(true);
    try {
      const { csv, sourceUrl } = await fetchGoogleSheetCsv(cleanUrl);
      const wb = XLSX.read(csv, { type: 'string', raw: true });
      const sheetNames = wb.SheetNames.length > 0 ? wb.SheetNames : ['GoogleSheets'];
      const sheets: Record<string, unknown[][]> = {};
      let hasAnyRow = false;
      for (const name of sheetNames) {
        const ws = wb.Sheets[name];
        const rows = ws
          ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' }).slice(0, 25000)
          : [];
        if (rows.some((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''))) {
          hasAnyRow = true;
        }
        sheets[name] = rows;
      }
      if (!hasAnyRow) {
        setErrorMsg('Google Sheets tidak berisi baris data yang dapat dibaca.');
        return;
      }
      onWorkbookLoaded(
        {
          fileName: 'Google Sheets (CSV)',
          sheetNames,
          sheets,
        },
        cleanUrl || sourceUrl
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengambil CSV dari Google Sheets.'
      );
    } finally {
      setLoadingCsv(false);
    }
  };

  const handleLoadMeta = async () => {
    if (isBusy) return;
    setErrorMsg(null);
    if (!canUseSheets) {
      setErrorMsg(
        'Akses ditolak. Pastikan akun Google terverifikasi dan memiliki paket Pro/Instansi aktif.'
      );
      return;
    }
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
    if (isBusy || !snap.accessToken || !meta || !selectedTab) return;
    if (!canUseSheets) {
      setErrorMsg(
        'Akses ditolak. Pastikan akun Google terverifikasi dan memiliki paket Pro/Instansi aktif.'
      );
      return;
    }
    setErrorMsg(null);
    setLoadingValues(true);
    try {
      const wb = await loadGoogleSheetTabAsWorkbook(snap.accessToken, meta, selectedTab);
      onWorkbookLoaded(wb, urlInput.trim() || undefined);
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
      disableClose={isBusy}
      title="Impor & Sinkronisasi Google Sheets"
      subtitle="Tarik daftar peserta lewat tautan CSV publik (tanpa OAuth) atau langsung dari akun Google Workspace."
      maxWidthClass="max-w-xl"
      footer={
        <>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          {mode === 'csv_proxy' ? (
            <button
              type="button"
              disabled={!urlInput.trim() || isBusy || !canUseSheets}
              onClick={() => void handleFetchCsvProxy()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loadingCsv ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{loadingCsv ? 'Menarik CSV...' : 'Tarik & Petakan Kolom'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!meta || !selectedTab || isBusy || !snap.accessToken || !canUseSheets}
              onClick={() => void handleImportSelectedTab()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loadingValues ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRight className="h-3.5 w-3.5" />
              )}
              <span>{loadingValues ? 'Membaca Baris...' : 'Lanjut ke Pemetaan Kolom'}</span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-900">
          <button
            type="button"
            disabled={isBusy}
            aria-pressed={mode === 'csv_proxy'}
            onClick={() => {
              setMode('csv_proxy');
              setErrorMsg(null);
            }}
            className={`inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-md transition-colors whitespace-nowrap ${
              mode === 'csv_proxy'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span>Tautan Publik (CSV)</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            aria-pressed={mode === 'oauth'}
            onClick={() => {
              setMode('oauth');
              setErrorMsg(null);
            }}
            className={`inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-md transition-colors whitespace-nowrap ${
              mode === 'oauth'
                ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            <span>Google Workspace</span>
          </button>
        </div>

        {mode === 'csv_proxy' ? (
          <div className="space-y-2.5">
            <label
              htmlFor="gsheets-public-url"
              className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
            >
              URL Google Sheets (Siapa saja dengan tautan dapat melihat)
            </label>
            <input
              id="gsheets-public-url"
              type="url"
              value={urlInput}
              disabled={isBusy}
              onChange={(e) => handleUrlChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleFetchCsvProxy();
                }
              }}
              placeholder="https://docs.google.com/spreadsheets/d/.../edit?usp=sharing"
              className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
              Tautan akan disimpan pada template ini agar lain kali Anda dapat klik{' '}
              <strong>Refresh Data</strong> dalam 1 klik. Hanya domain resmi{' '}
              <span className="font-mono">docs.google.com</span> yang diizinkan (maks. 2 MB).
            </p>
          </div>
        ) : (
          <>
            <GoogleWorkspaceConnectBanner
              serviceLabel="Google Sheets"
              permissionSummary="Aplikasi hanya meminta akses baca-saja ke Google Sheets yang Anda pilih tanpa pernah mengubah isi spreadsheet Anda."
              onConnected={() => setErrorMsg(null)}
            />

            {snap.accessToken && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="gsheets-oauth-url"
                    className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    Tautan (URL) atau ID Google Sheets
                  </label>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Salin alamat dari browser saat membuka Google Sheets peserta (pastikan akun
                    Google di atas memiliki akses baca ke file tersebut).
                  </p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      id="gsheets-oauth-url"
                      type="text"
                      value={urlInput}
                      disabled={isBusy}
                      onChange={(e) => handleUrlChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleLoadMeta();
                        }
                      }}
                      placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit"
                      className="h-10 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={isBusy || !urlInput.trim()}
                      onClick={() => void handleLoadMeta()}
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
                        <div className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                          Ditemukan {meta.sheetNames.length} tab sheet. Pilih tab yang berisi daftar
                          peserta:
                        </div>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="gsheets-tab-select"
                        className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300"
                      >
                        <TableProperties className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>Pilih Tab Sheet</span>
                      </label>
                      <select
                        id="gsheets-tab-select"
                        value={selectedTab}
                        disabled={isBusy}
                        onChange={(e) => setSelectedTab(e.target.value)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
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
          </>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
