import { useMemo, useState } from 'react';
import { Search, AlertTriangle, Trash2, Eye, UserPlus, CheckCircle2, Sparkles } from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import {
  findEmptyCellIssues,
  findMissingPhotos,
  resolveBulkPhotoBlob,
} from '@/src/lib/excel/validator';
import { isLikelyNameKey, normalizeIndonesianName } from '@/src/lib/utils/indonesian-name';

export function BulkDataTablePanel() {
  const { template } = useEditorStore();
  const {
    bulkRows,
    bulkPhotoMap,
    previewIndex,
    setPreviewIndex,
    addBulkRow,
    updateBulkCell,
    deleteBulkRow,
  } = useSessionStore();
  const { toast } = useUiStore();

  const [query, setQuery] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);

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

  const issueRowIds = useMemo(() => {
    if (!template) return new Set<string>();
    const set = new Set<string>();
    findEmptyCellIssues(template, bulkRows).forEach((i) => set.add(i.rowId));
    findMissingPhotos(template, bulkRows, bulkPhotoMap).forEach((i) => set.add(i.rowId));
    return set;
  }, [template, bulkRows, bulkPhotoMap]);

  if (!template || bulkRows.length === 0) return null;

  const q = query.trim().toLowerCase();

  const indexedRows = bulkRows
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => {
      if (onlyIssues && !issueRowIds.has(row.rowId)) return false;
      if (!q) return true;
      return Object.values(row.values).some((val) => val.toLowerCase().includes(q));
    });

  const handleAddRow = () => {
    const initial: Record<string, string> = {};
    for (const v of recipientVars) {
      initial[v.key] = '';
    }
    addBulkRow(initial);
  };

  const handleNormalizeIndonesianNames = () => {
    const nameCols = recipientVars.filter((v) => v.type === 'text' && isLikelyNameKey(v.key));
    const targetCols =
      nameCols.length > 0 ? nameCols : recipientVars.filter((v) => v.type === 'text').slice(0, 1);
    if (targetCols.length === 0) return;

    let changedCount = 0;
    for (const row of bulkRows) {
      for (const col of targetCols) {
        const current = row.values[col.key] ?? '';
        if (!current.trim()) continue;
        const normalized = normalizeIndonesianName(current);
        if (normalized !== current) {
          updateBulkCell(row.rowId, col.key, normalized);
          changedCount += 1;
        }
      }
    }
    toast(
      changedCount > 0
        ? `${changedCount} nama & gelar Indonesia berhasil dirapikan sesuai kaidah EYD.`
        : 'Seluruh nama & gelar peserta sudah rapi.',
      'success'
    );
  };

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
          Daftar Peserta Interaktif ({indexedRows.length}/{bulkRows.length})
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {issueRowIds.size > 0 && (
            <button
              type="button"
              onClick={() => setOnlyIssues((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                onlyIssues
                  ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300'
              }`}
            >
              <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400" />
              <span>Perlu Cek ({issueRowIds.size})</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleNormalizeIndonesianNames}
            title="Rapikan kapitalisasi nama & gelar akademik Indonesia (Dr., Prof., S.Kom., M.T., Sp.A., dll.)"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Sparkles className="h-3 w-3" />
            <span>Rapikan Nama &amp; Gelar</span>
          </button>
          <button
            type="button"
            onClick={handleAddRow}
            title="Tambah baris peserta manual"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            <UserPlus className="h-3 w-3" />
            <span>Tambah</span>
          </button>
        </div>
      </div>

      {/* Live Search */}
      <div className="relative mt-2.5">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama, nomor sertifikat, atau nama foto..."
          className="h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-2.5 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
      </div>

      {/* Compact Spreadsheet List (horizontally scrollable for all columns including photo filename) */}
      <div className="mt-2.5 max-h-64 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 bg-zinc-50 text-[11px] text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="w-9 px-2 py-1.5 font-mono">#</th>
              {recipientVars.map((col) => (
                <th key={col.key} className="min-w-[110px] px-2 py-1.5 font-medium whitespace-nowrap">
                  {col.displayLabel}
                </th>
              ))}
              <th className="w-14 px-2 py-1.5 text-right font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {indexedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={recipientVars.length + 2}
                  className="py-6 text-center text-xs text-zinc-500"
                >
                  Tidak ada peserta cocok dengan pencarian.
                </td>
              </tr>
            ) : (
              indexedRows.map(({ row, idx }) => {
                const isSelected = idx === previewIndex;
                const hasIssue = issueRowIds.has(row.rowId);
                return (
                  <tr
                    key={row.rowId}
                    onClick={() => setPreviewIndex(idx)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <td className="px-2 py-1.5 font-mono text-[11px] tabular-nums text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        {idx + 1}
                        {hasIssue && (
                          <AlertTriangle className="h-3 w-3 text-amber-500" />
                        )}
                      </span>
                    </td>
                    {recipientVars.map((col) => {
                      const val = row.values[col.key] ?? '';
                      const isImageCol = col.type === 'image';
                      const photoMatched =
                        isImageCol && val.trim()
                          ? Boolean(resolveBulkPhotoBlob(val, bulkPhotoMap))
                          : false;
                      const photoMissing = isImageCol && Boolean(val.trim()) && !photoMatched;

                      return (
                        <td key={col.key} className="px-1.5 py-1">
                          <div className="relative flex items-center">
                            <input
                              type="text"
                              value={val}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewIndex(idx);
                              }}
                              onChange={(e) => updateBulkCell(row.rowId, col.key, e.target.value)}
                              placeholder={
                                col.type === 'counter'
                                  ? '(otomatis)'
                                  : isImageCol
                                  ? 'nama_foto.jpg'
                                  : '—'
                              }
                              className={`h-7 w-full min-w-[96px] rounded border border-transparent bg-transparent px-1.5 text-xs text-zinc-900 hover:border-zinc-200 focus:border-indigo-500 focus:bg-white focus:outline-none dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:bg-zinc-900 ${
                                isImageCol ? 'pr-5 font-mono text-[11px]' : ''
                              }`}
                            />
                            {photoMatched && (
                              <CheckCircle2
                                className="pointer-events-none absolute right-1 h-3 w-3 text-emerald-500"
                                aria-label="Foto cocok"
                              />
                            )}
                            {photoMissing && (
                              <AlertTriangle
                                className="pointer-events-none absolute right-1 h-3 w-3 text-amber-500"
                                aria-label="Foto belum ditemukan di galeri"
                              />
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-2 py-1 text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviewIndex(idx);
                          }}
                          title="Lihat pratinjau"
                          className="rounded p-1 text-zinc-400 hover:text-indigo-600"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteBulkRow(row.rowId);
                          }}
                          title="Hapus baris"
                          className="rounded p-1 text-zinc-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
