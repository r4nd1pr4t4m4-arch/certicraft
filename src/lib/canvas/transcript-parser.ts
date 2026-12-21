/**
 * Parser kolom tunggal transkrip / nilai / JP untuk elemen Tabel Dinamis (Halaman 2).
 * Mendukung 2 format:
 * 1) JSON Array: [{"materi":"Pengantar","jp":2,"nilai":"A"}, ...] atau [["Pengantar","2","A"], ...]
 * 2) Titik-koma & Pipa: "Pengantar|2|A; Praktik|4|A; Evaluasi|2|B+"
 */
export interface ParsedTranscriptResult {
  rows: string[][];
  totalSum: number;
  hasNumericTotal: boolean;
}

export function parseNumericValue(raw: string): number | null {
  const clean = raw.trim().replace(/[^\d.,-]/g, '');
  if (!clean) return null;
  // Support Indonesian comma decimal (e.g. "2,5") when no dot exists
  const normalized = clean.includes(',') && !clean.includes('.') ? clean.replace(',', '.') : clean.replace(/,/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function formatTranscriptNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

export function parseTranscriptRows(
  rawInput: string,
  expectedCols: number,
  options?: {
    showTotalRow?: boolean;
    totalColIndex?: number;
  }
): ParsedTranscriptResult {
  const cols = Math.max(1, expectedCols);
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { rows: [], totalSum: 0, hasNumericTotal: false };
  }

  let parsedRows: string[][] = [];

  // Attempt JSON array first when string starts with '['
  if (trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed) as unknown;
      if (Array.isArray(json)) {
        for (const item of json) {
          if (Array.isArray(item)) {
            const cells = item.map((v) => String(v ?? '').trim());
            parsedRows.push(padOrTrimRow(cells, cols));
          } else if (item && typeof item === 'object') {
            const vals = Object.values(item as Record<string, unknown>).map((v) =>
              String(v ?? '').trim()
            );
            parsedRows.push(padOrTrimRow(vals, cols));
          }
        }
      }
    } catch {
      // Fall through to semicolon/pipe parser gracefully
      parsedRows = [];
    }
  }

  // Semicolon/newline + pipe delimiter fallback
  if (parsedRows.length === 0) {
    const entries = trimmed
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const entry of entries) {
      const parts = entry.split('|').map((p) => p.trim());
      if (parts.some((p) => p.length > 0)) {
        parsedRows.push(padOrTrimRow(parts, cols));
      }
    }
  }

  // Cap rendered rows to keep canvas/PDF crisp and readable
  const safeRows = parsedRows.slice(0, 40);

  const totalCol = Math.max(0, Math.min(cols - 1, options?.totalColIndex ?? Math.min(1, cols - 1)));
  let totalSum = 0;
  let hasNumericTotal = false;

  if (options?.showTotalRow) {
    for (const row of safeRows) {
      const n = parseNumericValue(row[totalCol] ?? '');
      if (n !== null) {
        totalSum += n;
        hasNumericTotal = true;
      }
    }
  }

  return { rows: safeRows, totalSum, hasNumericTotal };
}

function padOrTrimRow(cells: string[], cols: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < cols; i++) {
    out.push(cells[i] ?? '');
  }
  return out;
}

export const SAMPLE_TRANSCRIPT_INPUT =
  'Pengantar & Dasar Materi|2|A; Praktik Terbimbing|4|A; Studi Kasus & Evaluasi|2|B+';
