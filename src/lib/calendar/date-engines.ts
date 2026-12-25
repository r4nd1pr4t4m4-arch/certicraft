import type { HijriDate, JavaneseDate } from './types';

const PASARAN_NAMES: JavaneseDate['pasaran'][] = [
  'Legi',
  'Pahing',
  'Pon',
  'Wage',
  'Kliwon',
];

const PASARAN_SHORT: Record<JavaneseDate['pasaran'], string> = {
  Legi: 'Lg',
  Pahing: 'Ph',
  Pon: 'Pn',
  Wage: 'Wg',
  Kliwon: 'Kw',
};

const WUKU_NAMES: string[] = [
  'Sinta',
  'Landep',
  'Wukir',
  'Kurantil',
  'Tolu',
  'Gumbreg',
  'Warigalit',
  'Warigagung',
  'Julungwangi',
  'Sungsang',
  'Dungulan',
  'Kuningan',
  'Langkir',
  'Mandasiya',
  'Julungpujut',
  'Pahang',
  'Kuruwelut',
  'Marakeh',
  'Tambir',
  'Medangkungan',
  'Maktal',
  'Wuye',
  'Manahil',
  'Prangbakat',
  'Bala',
  'Wugu',
  'Wayang',
  'Kulawu',
  'Dukut',
  'Watugunung',
];

const HIJRI_MONTHS_ID: string[] = [
  'Muharram',
  'Safar',
  'Rabiul Awal',
  'Rabiul Akhir',
  'Jumadil Awal',
  'Jumadil Akhir',
  'Rajab',
  'Syaban',
  'Ramadan',
  'Syawal',
  'Dzulqadah',
  'Dzulhijjah',
];

const HIJRI_MONTHS_AR: string[] = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

const JAVANESE_MONTHS: string[] = [
  'Sura',
  'Sapar',
  'Mulud',
  'Bakda Mulud',
  'Jumadil Awal',
  'Jumadil Akhir',
  'Rejeb',
  'Ruwah',
  'Pasa',
  'Sawal',
  'Sela',
  'Besar',
];

interface LocalePreset {
  code: string;
  nativeLabel: string;
}

export const LOCALE_PRESETS: LocalePreset[] = [
  { code: 'id-ID', nativeLabel: 'Bahasa Indonesia' },
  { code: 'en-US', nativeLabel: 'English (US)' },
  { code: 'ar-SA', nativeLabel: 'العربية' },
  { code: 'jv-ID', nativeLabel: 'Basa Jawa' },
  { code: 'ms-MY', nativeLabel: 'Bahasa Melayu' },
  { code: 'ja-JP', nativeLabel: '日本語' },
  { code: 'zh-CN', nativeLabel: '中文 (简体)' },
  { code: 'ko-KR', nativeLabel: '한국어' },
  { code: 'fr-FR', nativeLabel: 'Français' },
  { code: 'de-DE', nativeLabel: 'Deutsch' },
  { code: 'es-ES', nativeLabel: 'Español' },
  { code: 'tr-TR', nativeLabel: 'Türkçe' },
];

const BCP47_LOCALE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

export function normalizeBcp47Locale(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/_/g, '-');
  if (!trimmed || trimmed.length > 35 || !BCP47_LOCALE_RE.test(trimmed)) {
    return null;
  }
  try {
    const canonical = Intl.getCanonicalLocales(trimmed)[0];
    if (!canonical || canonical.length > 35) return null;
    // Probe DateTimeFormat to ensure browser accepts the tag
    new Intl.DateTimeFormat(canonical, { month: 'long', timeZone: 'UTC' });
    return canonical;
  } catch {
    return null;
  }
}

export function isRtlLocale(locale: string): boolean {
  const base = locale.split('-')[0].toLowerCase();
  return ['ar', 'fa', 'he', 'ur'].includes(base);
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Julian Day Number (integer) at noon UTC for a Gregorian date.
 */
function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

// Verified anchor: 17 August 1945 (Proklamasi RI) = Jumat Legi (pasaran index 0)
const ANCHOR_PASARAN_JDN = gregorianToJdn(1945, 8, 17);
// Verified anchor: 21 May 2023 = Minggu Pahing, Wuku Sinta day 0 (73 days before Galungan 2023-08-02 Rabu Kliwon)
const ANCHOR_WUKU_JDN = gregorianToJdn(2023, 5, 21);

function positiveMod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * Kuwaiti tabular Islamic calendar fallback (pure TS).
 */
function jdnToHijriTabular(jdn: number): { day: number; month: number; year: number } {
  const l = jdn - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  const l2 = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l2) / 5316) * Math.floor((50 * l2) / 17719) +
    Math.floor(l2 / 5670) * Math.floor((43 * l2) / 15238);
  const l3 =
    l2 -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const month = Math.floor((24 * l3) / 709);
  const day = l3 - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return { day, month, year };
}

let cachedUmmAlQuraFmt: Intl.DateTimeFormat | null | undefined;
function getHijriFormatter(): Intl.DateTimeFormat | null {
  if (cachedUmmAlQuraFmt !== undefined) return cachedUmmAlQuraFmt;
  const calendars = ['islamic-umalqura', 'islamic-civil', 'islamic'];
  for (const cal of calendars) {
    try {
      const fmt = new Intl.DateTimeFormat(`en-u-ca-${cal}`, {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
      // Probe once to ensure browser actually supports this calendar
      const probe = fmt.formatToParts(new Date(Date.UTC(2025, 0, 1)));
      const hasYear = probe.some((p) => p.type === 'year');
      if (hasYear) {
        cachedUmmAlQuraFmt = fmt;
        return fmt;
      }
    } catch {
      // try next calendar
    }
  }
  cachedUmmAlQuraFmt = null;
  return null;
}

export function getHijriDate(
  year: number,
  month: number,
  day: number,
  offsetDays: -1 | 0 | 1 = 0
): HijriDate {
  const shifted = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const fmt = getHijriFormatter();
  let hDay = 1;
  let hMonth = 1;
  let hYear = 1447;

  if (fmt) {
    const parts = fmt.formatToParts(shifted);
    const dStr = parts.find((p) => p.type === 'day')?.value;
    const mStr = parts.find((p) => p.type === 'month')?.value;
    const yStr = parts.find((p) => p.type === 'year')?.value;
    const dNum = dStr ? parseInt(dStr, 10) : NaN;
    const mNum = mStr ? parseInt(mStr, 10) : NaN;
    const yNum = yStr ? parseInt(yStr, 10) : NaN;
    if (!Number.isNaN(dNum) && !Number.isNaN(mNum) && !Number.isNaN(yNum)) {
      hDay = dNum;
      hMonth = Math.min(12, Math.max(1, mNum));
      hYear = yNum;
    } else {
      const fb = jdnToHijriTabular(
        gregorianToJdn(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
      );
      hDay = fb.day;
      hMonth = fb.month;
      hYear = fb.year;
    }
  } else {
    const fb = jdnToHijriTabular(
      gregorianToJdn(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
    );
    hDay = fb.day;
    hMonth = fb.month;
    hYear = fb.year;
  }

  return {
    day: hDay,
    month: hMonth,
    year: hYear,
    monthName: HIJRI_MONTHS_ID[hMonth - 1] ?? 'Muharram',
    monthNameAr: HIJRI_MONTHS_AR[hMonth - 1] ?? 'محرم',
  };
}

export function getJavaneseDate(
  year: number,
  month: number,
  day: number,
  hijriRef?: HijriDate
): JavaneseDate {
  const jdn = gregorianToJdn(year, month, day);
  const pasaranIdx = positiveMod(jdn - ANCHOR_PASARAN_JDN, 5);
  const pasaran = PASARAN_NAMES[pasaranIdx];
  const wukuDay = positiveMod(jdn - ANCHOR_WUKU_JDN, 210);
  const wukuIdx = Math.floor(wukuDay / 7);
  const wuku = WUKU_NAMES[wukuIdx] ?? 'Sinta';

  const hijri = hijriRef ?? getHijriDate(year, month, day, 0);
  const monthName = JAVANESE_MONTHS[hijri.month - 1] ?? 'Sura';
  // 1 Muharam 1446 H = 1 Sura 1958 AJ (offset +512)
  const javaneseYear = hijri.year + 512;

  return {
    pasaran,
    pasaranShort: PASARAN_SHORT[pasaran],
    wuku,
    monthName,
    year: javaneseYear,
  };
}

export function getLocalizedMonthName(year: number, month: number, locale: string): string {
  const safeLocale = locale.trim() || 'id-ID';
  // Handle Javanese fallback cleanly if browser Intl lacks jv-ID month labels
  if (safeLocale.toLowerCase().startsWith('jv')) {
    const jvMonths = [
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
    return jvMonths[month - 1] ?? 'Januari';
  }
  try {
    return new Intl.DateTimeFormat(safeLocale, { month: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(year, month - 1, 15))
    );
  } catch {
    return new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(year, month - 1, 15))
    );
  }
}

export function getLocalizedWeekdayNames(
  locale: string,
  weekStart: 0 | 1 | 6,
  style: 'short' | 'narrow' = 'short'
): { label: string; dayOfWeek: number }[] {
  const safeLocale = locale.trim() || 'id-ID';
  const jvDays = ['Ahad', 'Sen', 'Sel', 'Reb', 'Kem', 'Jum', 'Set'];
  const jvNarrow = ['Ah', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'St'];

  const order: number[] = [];
  for (let i = 0; i < 7; i++) {
    order.push((weekStart + i) % 7);
  }

  return order.map((dow) => {
    if (safeLocale.toLowerCase().startsWith('jv')) {
      return {
        label: style === 'narrow' ? jvNarrow[dow] : jvDays[dow],
        dayOfWeek: dow,
      };
    }
    // 2024-01-07 is Sunday (0)
    const refDate = new Date(Date.UTC(2024, 0, 7 + dow));
    try {
      const label = new Intl.DateTimeFormat(safeLocale, {
        weekday: style,
        timeZone: 'UTC',
      }).format(refDate);
      return { label, dayOfWeek: dow };
    } catch {
      const label = new Intl.DateTimeFormat('id-ID', {
        weekday: style,
        timeZone: 'UTC',
      }).format(refDate);
      return { label, dayOfWeek: dow };
    }
  });
}

export function getIsoWeekNumber(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
