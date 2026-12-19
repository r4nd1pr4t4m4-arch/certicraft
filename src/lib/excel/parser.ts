import * as XLSX from 'xlsx';
import type { TemplateRecord } from '@/src/types/template';
import { getActiveVariableKeys, normalizeVariableKey } from '@/src/lib/variables/parser';
import { formatCounter } from '@/src/lib/variables/counter';

export interface ParsedWorkbookInfo {
  fileName?: string;
  sheetNames: string[];
  sheets: Record<string, unknown[][]>;
}

const MAX_EXCEL_FILE_BYTES = 15 * 1024 * 1024; // 15 MB safety cap
const MAX_EXCEL_ROWS = 25000;
const FORBIDDEN_HEADER_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeHeaderKey(raw: string, fallbackIndex: number): string {
  const trimmed = raw.trim().slice(0, 120);
  if (!trimmed || FORBIDDEN_HEADER_KEYS.has(trimmed.toLowerCase())) {
    return `Kolom_${fallbackIndex + 1}`;
  }
  return trimmed;
}

export async function parseExcelFile(file: File): Promise<ParsedWorkbookInfo> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('Ukuran file Excel melebihi batas aman 15 MB. Silakan pecah menjadi beberapa berkas lebih kecil.');
  }
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: true });
  const sheets: Record<string, unknown[][]> = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    sheets[name] = rows.slice(0, MAX_EXCEL_ROWS);
  }
  return {
    sheetNames: wb.SheetNames,
    sheets,
  };
}

export function extractHeadersAndRows(
  matrix: unknown[][],
  headerRowIndex: number
): {
  headers: string[];
  dataRows: Array<Record<string, string>>;
} {
  const rawHeaders = (matrix[headerRowIndex] ?? []).map((cell, idx) =>
    sanitizeHeaderKey(String(cell ?? ''), idx)
  );

  // Ensure unique header names
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seen.get(h) ?? 0;
    seen.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  const dataRows: Array<Record<string, string>> = [];
  const maxEnd = Math.min(matrix.length, headerRowIndex + 1 + MAX_EXCEL_ROWS);
  for (let i = headerRowIndex + 1; i < maxEnd; i++) {
    const row = matrix[i] ?? [];
    const hasAnyValue = row.some((v) => String(v ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, colIdx) => {
      if (FORBIDDEN_HEADER_KEYS.has(h.toLowerCase())) return;
      const val = row[colIdx];
      Object.defineProperty(obj, h, {
        value: val === undefined || val === null ? '' : String(val).trim(),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    });
    dataRows.push(obj);
  }

  return { headers, dataRows };
}

/**
 * Mencocokkan kolom Excel dengan variabel Per Penerima secara otomatis (case-insensitive).
 */
export function autoMatchColumns(
  template: TemplateRecord,
  headers: string[]
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    original: h,
    norm: normalizeVariableKey(h),
  }));

  const activeKeys = getActiveVariableKeys(template);
  const recipientVars = Object.values(template.variables).filter(
    (v) => activeKeys.has(v.key) && v.scope === 'recipient'
  );

  for (const v of recipientVars) {
    const labelNorm = normalizeVariableKey(v.displayLabel);
    const exact = normalizedHeaders.find(
      (h) => h.norm === v.key || h.norm === labelNorm
    );
    if (exact) {
      mapping[v.key] = exact.original;
      continue;
    }
    const partial = normalizedHeaders.find(
      (h) =>
        (h.norm.length >= 3 && (v.key.includes(h.norm) || h.norm.includes(v.key))) ||
        (labelNorm.length >= 3 && h.norm.includes(labelNorm))
    );
    if (partial) {
      mapping[v.key] = partial.original;
    }
  }

  return mapping;
}

/**
 * Menghasilkan file .xlsx template otomatis berdasarkan variabel Per Penerima + 1 baris contoh.
 */
export function downloadExcelTemplate(template: TemplateRecord): void {
  const activeKeys = getActiveVariableKeys(template);
  const recipientVars = Object.values(template.variables).filter(
    (v) => activeKeys.has(v.key) && v.scope === 'recipient'
  );
  const headers = recipientVars.map((v) => v.displayLabel || v.key);
  const sampleRow = recipientVars.map((v) => {
    if (v.type === 'counter' && v.counterConfig) {
      return formatCounter(v.counterConfig, 0);
    }
    if (v.type === 'date') {
      return '2026-12-18';
    }
    if (v.type === 'image') {
      return 'budi_santoso.jpg';
    }
    if (v.key.includes('nama')) return 'Budi Santoso, S.Kom.';
    if (v.key.includes('peran')) return 'Peserta Terbaik';
    if (v.key.includes('predikat')) return 'Sangat Memuaskan';
    if (v.key.includes('nilai')) return '92';
    return `Contoh ${v.displayLabel}`;
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(18, h.length + 6) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Peserta');
  const safeName = template.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'Template';
  XLSX.writeFile(wb, `Template_Excel_${safeName}.xlsx`);
}
