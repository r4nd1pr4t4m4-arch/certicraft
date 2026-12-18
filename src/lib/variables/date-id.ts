import type { DateConfig } from '@/src/types/template';

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

/**
 * Mengonversi angka serial tanggal Excel (epoch 1899-12-30) ke Date UTC.
 */
export function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const utcDays = Math.floor(serial - 25569);
  const utcMs = utcDays * 86400 * 1000;
  const d = new Date(utcMs);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Parse nilai tanggal dari input Date Picker (YYYY-MM-DD), serial Excel (numerik),
 * DD/MM/YYYY, atau string tanggal umum.
 */
export function parseFlexibleDate(raw: string | number | Date | undefined | null): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;

  if (typeof raw === 'number') {
    return excelSerialToDate(raw);
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // Numeric string -> Excel serial date (misal "45992")
  if (/^\d{4,6}(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num > 20000 && num < 80000) {
      return excelSerialToDate(num);
    }
  }

  // ISO YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(d.getTime())) return d;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    const year = Number(dmyMatch[3]);
    const d = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(d.getTime())) return d;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatIndonesianDate(
  raw: string | number | Date | undefined | null,
  format: DateConfig['format'] = 'DD MMMM YYYY'
): string {
  if (raw === undefined || raw === null || raw === '') return '';
  const d = parseFlexibleDate(raw);
  if (!d) return String(raw);

  const day = d.getUTCDate();
  const monthIdx = d.getUTCMonth();
  const year = d.getUTCFullYear();
  const dd = String(day).padStart(2, '0');
  const mm = String(monthIdx + 1).padStart(2, '0');
  const monthName = BULAN_ID[monthIdx] ?? '';

  switch (format) {
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${year}`;
    case 'MMMM YYYY':
      return `${monthName} ${year}`;
    case 'DD MMMM YYYY':
    default:
      return `${day} ${monthName} ${year}`;
  }
}
