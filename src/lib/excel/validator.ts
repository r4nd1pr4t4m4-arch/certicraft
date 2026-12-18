import type { TemplateRecord } from '@/src/types/template';
import type { BulkRow } from '@/src/types/session';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';

export interface EmptyCellIssue {
  rowIndex: number;
  rowId: string;
  variableKey: string;
  variableLabel: string;
}

export interface MissingPhotoIssue {
  rowIndex: number;
  rowId: string;
  recipientLabel: string;
  variableKey: string;
  variableLabel: string;
  expectedFilename: string;
}

export interface EmptyPhotoCellSlot {
  rowIndex: number;
  rowId: string;
  recipientLabel: string;
  variableKey: string;
  variableLabel: string;
}

export interface MatchedPhotoSlot {
  rowIndex: number;
  rowId: string;
  recipientLabel: string;
  variableKey: string;
  variableLabel: string;
  filename: string;
  normalizedKey: string;
}

export interface PhotoMatchSummary {
  totalSlots: number;
  matched: MatchedPhotoSlot[];
  missing: MissingPhotoIssue[];
  emptyCells: EmptyPhotoCellSlot[];
  usedPhotoKeys: Set<string>;
  unusedPhotoKeys: string[];
}

export function normalizePhotoKey(filename: string | undefined): string {
  return (filename ?? '').trim().toLowerCase();
}

/**
 * Mendeteksi sel kosong pada variabel wajib (kecuali counter yang terisi otomatis dan image opsional).
 */
export function findEmptyCellIssues(
  template: TemplateRecord,
  rows: BulkRow[]
): EmptyCellIssue[] {
  const issues: EmptyCellIssue[] = [];
  const activeKeys = getActiveVariableKeys(template);
  const requiredRecipientVars = Object.values(template.variables).filter(
    (v) =>
      activeKeys.has(v.key) &&
      v.scope === 'recipient' &&
      v.required &&
      v.type !== 'counter' &&
      v.type !== 'image'
  );

  rows.forEach((row, rowIndex) => {
    for (const v of requiredRecipientVars) {
      const val = (row.values[v.key] ?? '').trim();
      if (!val) {
        issues.push({
          rowIndex,
          rowId: row.rowId,
          variableKey: v.key,
          variableLabel: v.displayLabel,
        });
      }
    }
  });

  return issues;
}

/**
 * Menganalisis status pencocokan foto massal secara eksak (case-insensitive, nama + ekstensi sama persis).
 */
export function getPhotoMatchSummary(
  template: TemplateRecord,
  rows: BulkRow[],
  bulkPhotoMap: Record<string, Blob>
): PhotoMatchSummary {
  const activeKeys = getActiveVariableKeys(template);
  const imageVars = Object.values(template.variables).filter(
    (v) => activeKeys.has(v.key) && v.scope === 'recipient' && v.type === 'image'
  );
  const matched: MatchedPhotoSlot[] = [];
  const missing: MissingPhotoIssue[] = [];
  const emptyCells: EmptyPhotoCellSlot[] = [];
  const usedPhotoKeys = new Set<string>();

  if (imageVars.length === 0) {
    return {
      totalSlots: 0,
      matched,
      missing,
      emptyCells,
      usedPhotoKeys,
      unusedPhotoKeys: Object.keys(bulkPhotoMap),
    };
  }

  const activeVarKeys = Object.keys(template.variables).filter((k) => activeKeys.has(k));
  const nameVarKey =
    activeVarKeys.find((k) => k.includes('nama')) ??
    activeVarKeys.find((k) => template.variables[k]?.type !== 'image') ??
    activeVarKeys[0];

  rows.forEach((row, rowIndex) => {
    const recipientLabel =
      (nameVarKey ? row.values[nameVarKey]?.trim() : '') || `Peserta #${rowIndex + 1}`;
    for (const v of imageVars) {
      const filename = (row.values[v.key] ?? '').trim();
      if (!filename) {
        emptyCells.push({
          rowIndex,
          rowId: row.rowId,
          recipientLabel,
          variableKey: v.key,
          variableLabel: v.displayLabel,
        });
        continue;
      }
      const lower = filename.toLowerCase();
      if (bulkPhotoMap[lower]) {
        usedPhotoKeys.add(lower);
        matched.push({
          rowIndex,
          rowId: row.rowId,
          recipientLabel,
          variableKey: v.key,
          variableLabel: v.displayLabel,
          filename,
          normalizedKey: lower,
        });
      } else {
        missing.push({
          rowIndex,
          rowId: row.rowId,
          recipientLabel,
          variableKey: v.key,
          variableLabel: v.displayLabel,
          expectedFilename: filename,
        });
      }
    }
  });

  const unusedPhotoKeys = Object.keys(bulkPhotoMap).filter((k) => !usedPhotoKeys.has(k));

  return {
    totalSlots: rows.length * imageVars.length,
    matched,
    missing,
    emptyCells,
    usedPhotoKeys,
    unusedPhotoKeys,
  };
}

/**
 * Mencocokkan file foto yang diunggah massal dengan nama file di kolom Excel / tabel
 * secara eksak (case-insensitive: nama file + ekstensi harus sama persis).
 */
export function findMissingPhotos(
  template: TemplateRecord,
  rows: BulkRow[],
  bulkPhotoMap: Record<string, Blob>
): MissingPhotoIssue[] {
  return getPhotoMatchSummary(template, rows, bulkPhotoMap).missing;
}

/**
 * Mengambil Blob foto peserta berdasarkan kecocokan eksak case-insensitive (nama + ekstensi).
 */
export function resolveBulkPhotoBlob(
  filename: string | undefined,
  bulkPhotoMap: Record<string, Blob>
): Blob | undefined {
  const lower = normalizePhotoKey(filename);
  if (!lower) return undefined;
  return bulkPhotoMap[lower];
}
