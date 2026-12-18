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

function createValidatedUtcDate(year: number, monthIdx: number, day: number): Date | null {
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31 || year < 1000 || year > 9999) {
    return null;
  }
  const d = new Date(Date.UTC(year, monthIdx, day));
  if (
    Number.isNaN(d.getTime()) ||
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== monthIdx ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

/**
 * Parse nilai tanggal dari input Date Picker (YYYY-MM-DD), serial Excel (numerik),
 * DD/MM/YYYY, atau string tanggal umum secara aman tanpa pergeseran zona waktu.
 */
export function parseFlexibleDate(raw: string | number | Date | undefined | null): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return new Date(Date.UTC(raw.getFullYear(), raw.getMonth(), raw.getDate()));
  }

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
    return createValidatedUtcDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    );
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    return createValidatedUtcDate(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]) - 1,
      Number(dmyMatch[1])
    );
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;

  // Jika string sudah menyertakan penanda UTC/offset eksplisit, gunakan komponen UTC-nya;
  // jika tidak, normalisasi dari tanggal lokal agar tidak mundur 1 hari di WIB/WITA/WIT.
  const hasExplicitTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  if (hasExplicitTz) {
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
  }
  return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
}

/**
 * Mengonversi nilai tanggal fleksibel ke format YYYY-MM-DD untuk elemen <input type="date">.
 */
export function toIsoDateInputValue(raw: string | number | Date | undefined | null): string {
  const d = parseFlexibleDate(raw);
  if (!d) return '';
  const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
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
