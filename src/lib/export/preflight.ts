import type { TemplateRecord, TextElement } from '@/src/types/template';
import type { BulkRow } from '@/src/types/session';
import {
  findEmptyCellIssues,
  findMissingPhotos,
  type EmptyCellIssue,
  type MissingPhotoIssue,
} from '@/src/lib/excel/validator';
import { interpolateString, resolveCertificateValues } from '@/src/lib/variables/parser';
import { ptToLogicalPx } from '@/src/lib/canvas/coordinate-math';
import { buildFabricTextElement } from '@/src/lib/canvas/fabric-compiler';

export interface MinFontWarning {
  recipientIndex: number;
  recipientLabel: string;
  pageNumber: number;
  elementName: string;
  renderedTextPreview: string;
}

export interface PreflightReport {
  totalRecipients: number;
  totalPagesPerRecipient: number;
  emptyCells: EmptyCellIssue[];
  missingPhotos: MissingPhotoIssue[];
  minFontWarnings: MinFontWarning[];
  hasBlockingIssues: boolean;
}

/**
 * Menjalankan pemeriksaan pra-cetak (Preflight Check) cepat sebelum ekspor PDF/PNG:
 * 1. Sel wajib yang kosong
 * 2. Foto peserta yang belum cocok
 * 3. Deteksi teks Auto-Shrink yang mentok batas bawah 6 pt (berisiko terlalu kecil dicetak)
 */
export function runExportPreflight(
  template: TemplateRecord,
  mode: 'single' | 'bulk',
  singleValues: Record<string, string>,
  bulkRows: BulkRow[],
  bulkPhotoMap: Record<string, Blob>
): PreflightReport {
  const rows: BulkRow[] =
    mode === 'bulk'
      ? bulkRows
      : [{ rowId: 'single', values: singleValues }];

  const emptyCells = mode === 'bulk' ? findEmptyCellIssues(template, bulkRows) : [];
  const missingPhotos = mode === 'bulk' ? findMissingPhotos(template, bulkRows, bulkPhotoMap) : [];
  const minFontWarnings: MinFontWarning[] = [];

  const nameVarKey =
    Object.keys(template.variables).find((k) => k.includes('nama')) ??
    Object.keys(template.variables)[0];

  // Sample up to 60 rows synchronously so preflight stays instant (<50ms)
  const sampleLimit = Math.min(rows.length, 60);

  for (let rIdx = 0; rIdx < sampleLimit; rIdx++) {
    const row = rows[rIdx];
    const resolved = resolveCertificateValues(template, row.values, rIdx);
    const recipientLabel =
      (nameVarKey ? resolved[nameVarKey] : '') ||
      (mode === 'single' ? 'Lembar Satuan' : `Peserta #${rIdx + 1}`);

    for (const page of template.pages) {
      for (const el of page.elements) {
        if (!el.visible || el.type !== 'text' || el.overflow !== 'shrink') continue;
        const textEl = el as TextElement;
        const fullText = textEl.runs
          .map((r) => interpolateString(r.text, resolved, false))
          .join('')
          .trim();
        if (!fullText) continue;

        const minPx = Math.max(6, ptToLogicalPx(textEl.minFontSizePt || 6, template.paper));
        const tb = buildFabricTextElement(textEl, {
          values: resolved,
          preservePlaceholders: false,
          assetUrls: {},
          dynamicPhotoUrls: {},
          paper: template.paper,
          interactive: false,
        });

        // Jika fontSize terhitung mentok mendekati batas minimum 6pt (<= minPx * 1.12) dan tinggi masih melampaui kotak
        if ((tb.fontSize ?? 20) <= minPx * 1.15 && (tb.height ?? 0) > textEl.height + 1) {
          minFontWarnings.push({
            recipientIndex: rIdx,
            recipientLabel,
            pageNumber: page.index + 1,
            elementName: textEl.name,
            renderedTextPreview: fullText.slice(0, 48),
          });
        }
      }
    }
  }

  return {
    totalRecipients: mode === 'bulk' ? bulkRows.length : 1,
    totalPagesPerRecipient: template.pages.length,
    emptyCells,
    missingPhotos,
    minFontWarnings,
    hasBlockingIssues: false, // Warnings never hard-block printing
  };
}
