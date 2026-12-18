import type { TemplateRecord } from '@/src/types/template';
import type { BulkRow } from '@/src/types/session';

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
  expectedFilename: string;
}

/**
 * Mendeteksi sel kosong pada variabel wajib (kecuali counter yang terisi otomatis dan image opsional).
 */
export function findEmptyCellIssues(
  template: TemplateRecord,
  rows: BulkRow[]
): EmptyCellIssue[] {
  const issues: EmptyCellIssue[] = [];
  const requiredRecipientVars = Object.values(template.variables).filter(
    (v) => v.scope === 'recipient' && v.required && v.type !== 'counter' && v.type !== 'image'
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
 * Mencocokkan file foto yang diunggah massal dengan nama file di kolom Excel (case-insensitive).
 */
export function findMissingPhotos(
  template: TemplateRecord,
  rows: BulkRow[],
  bulkPhotoMap: Record<string, Blob>
): MissingPhotoIssue[] {
  const issues: MissingPhotoIssue[] = [];
  const imageVars = Object.values(template.variables).filter(
    (v) => v.scope === 'recipient' && v.type === 'image'
  );
  if (imageVars.length === 0) return issues;

  const nameVarKey =
    Object.keys(template.variables).find((k) => k.includes('nama')) ??
    Object.keys(template.variables)[0];

  rows.forEach((row, rowIndex) => {
    const recipientLabel =
      (nameVarKey ? row.values[nameVarKey] : '') || `Baris #${rowIndex + 1}`;
    for (const v of imageVars) {
      const filename = (row.values[v.key] ?? '').trim();
      if (!filename) continue;
      const lower = filename.toLowerCase();
      const baseNoExt = lower.replace(/\.[^.]+$/, '');
      const matched =
        Boolean(bulkPhotoMap[lower]) ||
        Object.keys(bulkPhotoMap).some((k) => k.replace(/\.[^.]+$/, '') === baseNoExt);
      if (!matched) {
        issues.push({
          rowIndex,
          rowId: row.rowId,
          recipientLabel,
          variableKey: v.key,
          expectedFilename: filename,
        });
      }
    }
  });

  return issues;
}

export function resolveBulkPhotoBlob(
  filename: string | undefined,
  bulkPhotoMap: Record<string, Blob>
): Blob | undefined {
  if (!filename) return undefined;
  const lower = filename.trim().toLowerCase();
  if (!lower) return undefined;
  if (bulkPhotoMap[lower]) return bulkPhotoMap[lower];
  const baseNoExt = lower.replace(/\.[^.]+$/, '');
  const matchedKey = Object.keys(bulkPhotoMap).find(
    (k) => k.replace(/\.[^.]+$/, '') === baseNoExt
  );
  return matchedKey ? bulkPhotoMap[matchedKey] : undefined;
}
