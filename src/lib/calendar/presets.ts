import { getHijriDate, getJavaneseDate, pad2, toIsoDate } from './date-engines';
import type {
  CalendarCollageLayout,
  CalendarConfig,
  CalendarDayCell,
  CalendarImageAsset,
  CalendarLogoAsset,
  CalendarMarginMode,
  CalendarMarginsMm,
  CalendarMediaConfig,
  CalendarMonthData,
  CalendarMonthsPerPage,
  CalendarOverlayMode,
  CalendarPageMediaLayout,
  CalendarPaperPreset,
  CalendarSpan,
  CalendarThemeSpec,
  DateNoteRecord,
  HolidayPresetId,
  WeekendPattern,
} from './types';

export const MAX_CALENDAR_PAGE_IMAGES = 4;

export const CALENDAR_MONTHS_PER_PAGE_OPTIONS: {
  value: CalendarMonthsPerPage;
  label: string;
}[] = [
  { value: 1, label: '1 Bln/Hal.' },
  { value: 2, label: '2 Bln/Hal.' },
  { value: 3, label: '3 Bln/Hal.' },
  { value: 4, label: '4 Bln/Hal.' },
  { value: 6, label: '6 Bln/Hal.' },
  { value: 12, label: '12 Bln/1 Hal.' },
];

export const DEFAULT_CALENDAR_MARGINS_MM: CalendarMarginsMm = {
  top: 10,
  right: 10,
  bottom: 10,
  left: 10,
};

export const CALENDAR_MARGIN_PRESETS: {
  id: 'normal' | 'narrow' | 'bind_top' | 'bind_left';
  label: string;
  hint: string;
  marginMode: CalendarMarginMode;
  marginMm: number;
  marginsMm: CalendarMarginsMm;
}[] = [
  {
    id: 'normal',
    label: 'Normal',
    hint: '10 mm semua sisi',
    marginMode: 'uniform',
    marginMm: 10,
    marginsMm: { top: 10, right: 10, bottom: 10, left: 10 },
  },
  {
    id: 'narrow',
    label: 'Tipis',
    hint: '5 mm semua sisi',
    marginMode: 'uniform',
    marginMm: 5,
    marginsMm: { top: 5, right: 5, bottom: 5, left: 5 },
  },
  {
    id: 'bind_top',
    label: 'Jilid Atas',
    hint: 'Atas 22 mm (spiral)',
    marginMode: 'custom',
    marginMm: 10,
    marginsMm: { top: 22, right: 10, bottom: 10, left: 10 },
  },
  {
    id: 'bind_left',
    label: 'Jilid Kiri',
    hint: 'Kiri 22 mm (ring)',
    marginMode: 'custom',
    marginMm: 10,
    marginsMm: { top: 10, right: 10, bottom: 10, left: 22 },
  },
];

export const DEFAULT_CALENDAR_MEDIA: CalendarMediaConfig = {
  slot: 'none',
  slotScope: 'all_pages',
  scope: 'all_pages',
  areaRatioPct: 32,
  opacity: 1,
  overlayMode: 'none',
  overlayOpacity: 0.35,
  collageLayout: 'auto',
  collageGapMm: 2.2,
  sharedImages: [],
  pageImageSets: {},
  sharedImage: null,
  pageImages: {},
  pageLayouts: {},
  logo: null,
  secondaryLogo: null,
};

function clampMarginSideMm(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(40, Math.round(n)));
}

export function getEffectiveCalendarMarginsMm(
  config: Partial<CalendarConfig>
): CalendarMarginsMm {
  const uniform = clampMarginSideMm(config.marginMm, 10);
  if (config.marginMode === 'custom' && config.marginsMm) {
    return {
      top: clampMarginSideMm(config.marginsMm.top, uniform),
      right: clampMarginSideMm(config.marginsMm.right, uniform),
      bottom: clampMarginSideMm(config.marginsMm.bottom, uniform),
      left: clampMarginSideMm(config.marginsMm.left, uniform),
    };
  }
  return { top: uniform, right: uniform, bottom: uniform, left: uniform };
}

export function getDynamicCalendarYearOptions(referenceDate = new Date()): [number, number] {
  const current = referenceDate.getFullYear();
  return [current, current + 1];
}

export function getEffectiveCalendarSpan(config: Partial<CalendarConfig>): CalendarSpan {
  if (config.calendarSpan === 'academic' || config.calendarSpan === 'gregorian') {
    return config.calendarSpan;
  }
  return config.mode === 'academic' ? 'academic' : 'gregorian';
}

export function getEffectiveMonthsPerPage(config: Partial<CalendarConfig>): CalendarMonthsPerPage {
  const m = config.monthsPerPage;
  if (m === 1 || m === 2 || m === 3 || m === 4 || m === 6 || m === 12) {
    return m;
  }
  if (config.mode === 'monthly') return 1;
  if (config.mode === 'desk_cards') return config.deskCardsPerSheet === 3 ? 3 : 2;
  return 12;
}

function normalizeOverlayMode(
  val: unknown,
  fallback: CalendarOverlayMode
): CalendarOverlayMode {
  return val === 'none' || val === 'dark' || val === 'light' || val === 'theme'
    ? val
    : fallback;
}

function normalizeCollageLayout(
  val: unknown,
  fallback: CalendarCollageLayout
): CalendarCollageLayout {
  return val === 'auto' ||
    val === 'row' ||
    val === 'column' ||
    val === 'feature' ||
    val === 'grid'
    ? val
    : fallback;
}

function clampPageMediaLayout(
  raw: Partial<CalendarPageMediaLayout> | undefined,
  fallback: CalendarPageMediaLayout
): CalendarPageMediaLayout {
  if (!raw) return fallback;
  const slot =
    raw.slot === 'none' ||
    raw.slot === 'top' ||
    raw.slot === 'left' ||
    raw.slot === 'right' ||
    raw.slot === 'background'
      ? raw.slot
      : fallback.slot;
  const overlayMode = normalizeOverlayMode(raw.overlayMode, fallback.overlayMode);
  const collageLayout = normalizeCollageLayout(
    raw.collageLayout,
    fallback.collageLayout ?? 'auto'
  );
  const rawGap = Number(raw.collageGapMm);
  const collageGapMm = Number.isFinite(rawGap)
    ? Math.max(0, Math.min(8, Math.round(rawGap * 10) / 10))
    : (fallback.collageGapMm ?? 2.2);

  return {
    slot,
    areaRatioPct: Math.max(
      15,
      Math.min(
        60,
        Number.isFinite(Number(raw.areaRatioPct))
          ? Number(raw.areaRatioPct)
          : fallback.areaRatioPct
      )
    ),
    opacity: Math.max(
      0.1,
      Math.min(1, typeof raw.opacity === 'number' ? raw.opacity : fallback.opacity)
    ),
    overlayMode,
    overlayOpacity: Math.max(
      0,
      Math.min(
        0.85,
        typeof raw.overlayOpacity === 'number'
          ? raw.overlayOpacity
          : fallback.overlayOpacity
      )
    ),
    collageLayout,
    collageGapMm,
  };
}

const SAFE_CALENDAR_IMAGE_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeCalendarImageSrc(src: unknown): src is string {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (SAFE_CALENDAR_IMAGE_DATA_URL_RE.test(trimmed)) return true;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('https://')) return true;
  return false;
}

function normalizeCalendarLogoAsset(
  raw: CalendarLogoAsset | null | undefined,
  position: 'left' | 'right'
): CalendarLogoAsset | null {
  if (!raw || !isSafeCalendarImageSrc(raw.srcDataUrl)) return null;
  const rawScale = Number(raw.scalePct);
  const scalePct = Number.isFinite(rawScale)
    ? Math.max(50, Math.min(130, Math.round(rawScale)))
    : 85;
  return {
    srcDataUrl: raw.srcDataUrl.trim(),
    name:
      (typeof raw.name === 'string' ? raw.name.replace(/[\x00-\x1F\x7F]/g, '').trim() : '').slice(
        0,
        80
      ) || (position === 'left' ? 'Logo Kiri' : 'Logo Kanan'),
    naturalWidth: Math.max(1, Math.round(Number(raw.naturalWidth) || 1)),
    naturalHeight: Math.max(1, Math.round(Number(raw.naturalHeight) || 1)),
    position,
    scalePct,
  };
}

function normalizeCalendarImageAsset(
  raw: CalendarImageAsset,
  fallbackStyle: CalendarPageMediaLayout,
  indexHint = 0
): CalendarImageAsset {
  const rot =
    raw.rotationDeg === 90 || raw.rotationDeg === 180 || raw.rotationDeg === 270
      ? raw.rotationDeg
      : 0;
  const defaultRadius = fallbackStyle.slot === 'background' ? 0 : 2.2;
  const rawRadius = Number(raw.borderRadiusMm);
  const borderRadiusMm =
    raw.borderRadiusMm !== undefined && Number.isFinite(rawRadius)
      ? Math.max(0, Math.min(12, Math.round(rawRadius * 10) / 10))
      : defaultRadius;
  const safeName =
    (typeof raw.name === 'string' ? raw.name.replace(/[\x00-\x1F\x7F]/g, '').trim() : '').slice(
      0,
      80
    ) || `Foto ${indexHint + 1}`;

  return {
    id: raw.id || `cal_img_${indexHint}_${safeName.slice(0, 16)}`,
    srcDataUrl: raw.srcDataUrl.trim(),
    name: safeName,
    naturalWidth: Math.max(1, Number(raw.naturalWidth) || 1),
    naturalHeight: Math.max(1, Number(raw.naturalHeight) || 1),
    zoom: Math.max(1, Math.min(3, Number(raw.zoom) || 1)),
    offsetX: Math.max(-1, Math.min(1, Number(raw.offsetX) || 0)),
    offsetY: Math.max(-1, Math.min(1, Number(raw.offsetY) || 0)),
    rotationDeg: rot,
    opacity: Math.max(
      0.1,
      Math.min(
        1,
        typeof raw.opacity === 'number' ? raw.opacity : fallbackStyle.opacity
      )
    ),
    overlayMode: normalizeOverlayMode(raw.overlayMode, fallbackStyle.overlayMode),
    overlayOpacity: Math.max(
      0,
      Math.min(
        0.85,
        typeof raw.overlayOpacity === 'number'
          ? raw.overlayOpacity
          : fallbackStyle.overlayOpacity
      )
    ),
    borderRadiusMm,
    caption: typeof raw.caption === 'string' ? raw.caption.slice(0, 120) : '',
  };
}

export function getEffectiveCalendarMedia(config: Partial<CalendarConfig>): CalendarMediaConfig {
  const raw = config.media;
  if (!raw) {
    return {
      ...DEFAULT_CALENDAR_MEDIA,
      sharedImages: [],
      pageImageSets: {},
      pageImages: {},
      pageLayouts: {},
    };
  }

  // Migrate legacy single logo positioned on 'right' cleanly to secondaryLogo with strict URI/field validation
  let leftLogo: CalendarLogoAsset | null = null;
  let rightLogo: CalendarLogoAsset | null = normalizeCalendarLogoAsset(raw.secondaryLogo, 'right');
  if (raw.logo && raw.logo.position === 'right' && !rightLogo) {
    rightLogo = normalizeCalendarLogoAsset(raw.logo, 'right');
  } else {
    leftLogo = normalizeCalendarLogoAsset(raw.logo, 'left');
  }

  const baseLayout: CalendarPageMediaLayout = clampPageMediaLayout(raw, {
    slot: DEFAULT_CALENDAR_MEDIA.slot,
    areaRatioPct: DEFAULT_CALENDAR_MEDIA.areaRatioPct,
    opacity: DEFAULT_CALENDAR_MEDIA.opacity,
    overlayMode: DEFAULT_CALENDAR_MEDIA.overlayMode,
    overlayOpacity: DEFAULT_CALENDAR_MEDIA.overlayOpacity,
    collageLayout: DEFAULT_CALENDAR_MEDIA.collageLayout,
    collageGapMm: DEFAULT_CALENDAR_MEDIA.collageGapMm,
  });

  const pageLayouts: Record<number, CalendarPageMediaLayout> = {};
  if (raw.pageLayouts) {
    for (const [key, value] of Object.entries(raw.pageLayouts)) {
      const idx = Number(key);
      if (Number.isInteger(idx) && idx >= 0 && value) {
        pageLayouts[idx] = clampPageMediaLayout(value, baseLayout);
      }
    }
  }

  // Normalize sharedImages (prefer sharedImages[], fallback to legacy sharedImage)
  let sharedImages: CalendarImageAsset[] = [];
  if (Array.isArray(raw.sharedImages)) {
    sharedImages = raw.sharedImages
      .filter((img): img is CalendarImageAsset => isSafeCalendarImageSrc(img?.srcDataUrl))
      .slice(0, MAX_CALENDAR_PAGE_IMAGES)
      .map((img, i) => normalizeCalendarImageAsset(img, baseLayout, i));
  } else if (raw.sharedImage && isSafeCalendarImageSrc(raw.sharedImage.srcDataUrl)) {
    sharedImages = [normalizeCalendarImageAsset(raw.sharedImage, baseLayout, 0)];
  }

  // Normalize pageImageSets (prefer pageImageSets[idx], fold legacy pageImages[idx])
  const pageImageSets: Record<number, CalendarImageAsset[]> = {};
  if (raw.pageImageSets) {
    for (const [key, list] of Object.entries(raw.pageImageSets)) {
      const idx = Number(key);
      if (Number.isInteger(idx) && idx >= 0 && Array.isArray(list)) {
        const pStyle = pageLayouts[idx] ?? baseLayout;
        const cleaned = list
          .filter((img): img is CalendarImageAsset => isSafeCalendarImageSrc(img?.srcDataUrl))
          .slice(0, MAX_CALENDAR_PAGE_IMAGES)
          .map((img, i) => normalizeCalendarImageAsset(img, pStyle, i));
        if (cleaned.length > 0) {
          pageImageSets[idx] = cleaned;
        }
      }
    }
  }
  if (raw.pageImages) {
    for (const [key, legacyImg] of Object.entries(raw.pageImages)) {
      const idx = Number(key);
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        legacyImg &&
        isSafeCalendarImageSrc(legacyImg.srcDataUrl) &&
        !pageImageSets[idx]
      ) {
        const pStyle = pageLayouts[idx] ?? baseLayout;
        pageImageSets[idx] = [normalizeCalendarImageAsset(legacyImg, pStyle, 0)];
      }
    }
  }

  return {
    ...DEFAULT_CALENDAR_MEDIA,
    ...raw,
    ...baseLayout,
    slotScope: raw.slotScope === 'per_page' ? 'per_page' : 'all_pages',
    scope: raw.scope === 'per_page' ? 'per_page' : 'all_pages',
    sharedImages,
    pageImageSets,
    sharedImage: null,
    pageImages: {},
    pageLayouts,
    logo: leftLogo,
    secondaryLogo: rightLogo,
  };
}

export function getEffectivePageMediaStyle(
  media: CalendarMediaConfig,
  pageIndex: number
): CalendarPageMediaLayout {
  const base: CalendarPageMediaLayout = {
    slot: media.slot,
    areaRatioPct: media.areaRatioPct,
    opacity: media.opacity,
    overlayMode: media.overlayMode,
    overlayOpacity: media.overlayOpacity,
    collageLayout: media.collageLayout ?? 'auto',
    collageGapMm: media.collageGapMm ?? 2.2,
  };
  if (media.slotScope === 'per_page') {
    const override = media.pageLayouts?.[pageIndex];
    if (override) {
      return clampPageMediaLayout(override, base);
    }
  }
  return base;
}

/**
 * Returns the stored list of up to 4 images for `pageIndex` according to `media.scope`,
 * regardless of whether the current slot is 'none'.
 */
export function getStoredPageImages(
  media: CalendarMediaConfig,
  pageIndex: number
): CalendarImageAsset[] {
  const style = getEffectivePageMediaStyle(media, pageIndex);
  if (media.scope === 'per_page') {
    const set = media.pageImageSets?.[pageIndex];
    if (Array.isArray(set)) {
      return set
        .filter((img): img is CalendarImageAsset => isSafeCalendarImageSrc(img?.srcDataUrl))
        .slice(0, MAX_CALENDAR_PAGE_IMAGES)
        .map((img, i) => normalizeCalendarImageAsset(img, style, i));
    }
    const legacy = media.pageImages?.[pageIndex];
    return legacy && isSafeCalendarImageSrc(legacy.srcDataUrl)
      ? [normalizeCalendarImageAsset(legacy, style, 0)]
      : [];
  }
  if (Array.isArray(media.sharedImages)) {
    return media.sharedImages
      .filter((img): img is CalendarImageAsset => isSafeCalendarImageSrc(img?.srcDataUrl))
      .slice(0, MAX_CALENDAR_PAGE_IMAGES)
      .map((img, i) => normalizeCalendarImageAsset(img, style, i));
  }
  return media.sharedImage && isSafeCalendarImageSrc(media.sharedImage.srcDataUrl)
    ? [normalizeCalendarImageAsset(media.sharedImage, style, 0)]
    : [];
}

export function formatCalendarLayoutBadge(config: Partial<CalendarConfig>): string {
  const span = getEffectiveCalendarSpan(config);
  const perPage = getEffectiveMonthsPerPage(config);
  const perLabel =
    CALENDAR_MONTHS_PER_PAGE_OPTIONS.find((o) => o.value === perPage)?.label ?? `${perPage} Bln/Hal.`;
  return span === 'academic' ? `Akademik · ${perLabel}` : perLabel;
}

export const CALENDAR_PAPER_PRESETS: Record<
  Exclude<CalendarPaperPreset, 'custom'>,
  { label: string; widthMm: number; heightMm: number }
> = {
  a4: { label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  f4: { label: 'F4 / Folio (215 × 330 mm)', widthMm: 215, heightMm: 330 },
  a3: { label: 'A3 (297 × 420 mm)', widthMm: 297, heightMm: 420 },
  a5: { label: 'A5 (148 × 210 mm)', widthMm: 148, heightMm: 210 },
  letter: { label: 'Letter (216 × 279 mm)', widthMm: 215.9, heightMm: 279.4 },
};

export const CALENDAR_THEMES: Record<CalendarThemeSpec['id'], CalendarThemeSpec> = {
  classic: {
    id: 'classic',
    label: 'Klasik Studio',
    bg: '#FFFFFF',
    surface: '#F8FAFC',
    ink: '#0F172A',
    muted: '#64748B',
    border: '#E2E8F0',
    holidayInk: '#DC2626',
    accent: '#4F46E5',
    headerBg: '#1E293B',
    headerInk: '#FFFFFF',
  },
  academic: {
    id: 'academic',
    label: 'Akademik Sekolah',
    bg: '#FFFFFF',
    surface: '#F1F5F9',
    ink: '#0F172A',
    muted: '#475569',
    border: '#CBD5E1',
    holidayInk: '#BE123C',
    accent: '#1D4ED8',
    headerBg: '#1E3A8A',
    headerInk: '#FFFFFF',
  },
  emerald: {
    id: 'emerald',
    label: 'Hijau Madrasah',
    bg: '#FFFFFF',
    surface: '#F0FDF4',
    ink: '#064E3B',
    muted: '#4B6358',
    border: '#D1FAE5',
    holidayInk: '#B91C1C',
    accent: '#047857',
    headerBg: '#065F46',
    headerInk: '#FFFFFF',
  },
  minimal: {
    id: 'minimal',
    label: 'Minimalis Monokrom',
    bg: '#FFFFFF',
    surface: '#F4F4F5',
    ink: '#18181B',
    muted: '#71717A',
    border: '#E4E4E7',
    holidayInk: '#DC2626',
    accent: '#18181B',
    headerBg: '#18181B',
    headerInk: '#FFFFFF',
  },
  warm: {
    id: 'warm',
    label: 'Kertas Hangat',
    bg: '#FFFDF8',
    surface: '#F7F3EA',
    ink: '#292524',
    muted: '#78716C',
    border: '#E7E0D3',
    holidayInk: '#B91C1C',
    accent: '#9A3412',
    headerBg: '#44403C',
    headerInk: '#FAF7F2',
  },
};

export function getCalendarPaperDimensionsMm(config: CalendarConfig): {
  widthMm: number;
  heightMm: number;
} {
  if (config.paperPreset === 'custom') {
    return {
      widthMm: Math.max(80, Math.min(1000, config.customWidthMm || 210)),
      heightMm: Math.max(80, Math.min(1000, config.customHeightMm || 297)),
    };
  }
  const p = CALENDAR_PAPER_PRESETS[config.paperPreset];
  return config.orientation === 'landscape'
    ? { widthMm: p.heightMm, heightMm: p.widthMm }
    : { widthMm: p.widthMm, heightMm: p.heightMm };
}

export function isWeekendDay(dayOfWeek: number, pattern: WeekendPattern): boolean {
  if (pattern === 'sun') return dayOfWeek === 0;
  if (pattern === 'fri_sat') return dayOfWeek === 5 || dayOfWeek === 6;
  return dayOfWeek === 0 || dayOfWeek === 6;
}

/**
 * Generates preset holidays covering a calendar year span (startYear..endYear).
 * Fixed dates + Hijri-derived Islamic holidays for Indonesia preset.
 */
export function buildHolidayPresetNotes(
  preset: HolidayPresetId,
  startYear: number,
  endYear: number,
  hijriOffset: -1 | 0 | 1 = 0
): Record<string, DateNoteRecord> {
  if (preset === 'none') return {};
  const map: Record<string, DateNoteRecord> = {};

  const put = (iso: string, label: string, color = '#DC2626', isHoliday = true) => {
    map[iso] = {
      dateIso: iso,
      label,
      category: 'national',
      color,
      isHoliday,
    };
  };

  for (let y = startYear; y <= endYear; y++) {
    if (preset === 'global') {
      put(`${y}-01-01`, "New Year's Day");
      put(`${y}-02-14`, "Valentine's Day", '#DB2777', false);
      put(`${y}-03-08`, "International Women's Day", '#7C3AED', false);
      put(`${y}-04-22`, 'Earth Day', '#059669', false);
      put(`${y}-05-01`, 'Labour Day');
      put(`${y}-10-24`, 'UN Day', '#2563EB', false);
      put(`${y}-12-25`, 'Christmas Day');
      continue;
    }

    // Indonesia Fixed National Holidays
    put(`${y}-01-01`, 'Tahun Baru Masehi');
    put(`${y}-05-01`, 'Hari Buruh Internasional');
    put(`${y}-06-01`, 'Hari Lahir Pancasila');
    put(`${y}-08-17`, 'Hari Kemerdekaan RI');
    put(`${y}-12-25`, 'Hari Raya Natal');

    // Commemoration days (non-holiday markers)
    map[`${y}-04-21`] = {
      dateIso: `${y}-04-21`,
      label: 'Hari Kartini',
      category: 'national',
      color: '#9333EA',
      isHoliday: false,
    };
    map[`${y}-05-02`] = {
      dateIso: `${y}-05-02`,
      label: 'Hardiknas',
      category: 'national',
      color: '#2563EB',
      isHoliday: false,
    };
    map[`${y}-10-02`] = {
      dateIso: `${y}-10-02`,
      label: 'Hari Batik Nasional',
      category: 'national',
      color: '#B45309',
      isHoliday: false,
    };
    map[`${y}-10-28`] = {
      dateIso: `${y}-10-28`,
      label: 'Sumpah Pemuda',
      category: 'national',
      color: '#0369A1',
      isHoliday: false,
    };
    map[`${y}-11-10`] = {
      dateIso: `${y}-11-10`,
      label: 'Hari Pahlawan',
      category: 'national',
      color: '#B45309',
      isHoliday: false,
    };
    map[`${y}-11-25`] = {
      dateIso: `${y}-11-25`,
      label: 'Hari Guru Nasional',
      category: 'school',
      color: '#0D9488',
      isHoliday: false,
    };

    // Approximate Imlek & Nyepi (accurate published 2025-2028)
    const variableHolidays: Record<number, { imlek: string; nyepi: string; wafat: string; waisak: string; kenaikan: string }> = {
      2025: {
        imlek: '2025-01-29',
        nyepi: '2025-03-29',
        wafat: '2025-04-18',
        waisak: '2025-05-12',
        kenaikan: '2025-05-29',
      },
      2026: {
        imlek: '2026-02-17',
        nyepi: '2026-03-19',
        wafat: '2026-04-03',
        waisak: '2026-05-31',
        kenaikan: '2026-05-14',
      },
      2027: {
        imlek: '2027-02-06',
        nyepi: '2027-03-08',
        wafat: '2027-03-26',
        waisak: '2027-05-20',
        kenaikan: '2027-05-06',
      },
      2028: {
        imlek: '2028-01-26',
        nyepi: '2028-03-26',
        wafat: '2028-04-14',
        waisak: '2028-05-09',
        kenaikan: '2028-05-25',
      },
    };
    const vh = variableHolidays[y];
    if (vh) {
      put(vh.imlek, 'Tahun Baru Imlek');
      put(vh.nyepi, 'Hari Suci Nyepi');
      put(vh.wafat, 'Wafat Yesus Kristus');
      put(vh.waisak, 'Hari Raya Waisak');
      put(vh.kenaikan, 'Kenaikan Yesus Kristus');
    }

    // Dynamic Islamic holidays calculated from Hijri calendar
    for (let m = 1; m <= 12; m++) {
      const daysInM = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let d = 1; d <= daysInM; d++) {
        const h = getHijriDate(y, m, d, hijriOffset);
        const iso = toIsoDate(y, m, d);
        if (h.month === 1 && h.day === 1) put(iso, 'Tahun Baru Islam');
        else if (h.month === 3 && h.day === 12) put(iso, 'Maulid Nabi SAW');
        else if (h.month === 7 && h.day === 27) put(iso, 'Isra Mikraj Nabi SAW');
        else if (h.month === 10 && h.day === 1) put(iso, 'Idul Fitri 1 Syawal');
        else if (h.month === 10 && h.day === 2) put(iso, 'Idul Fitri 2 Syawal');
        else if (h.month === 12 && h.day === 10) put(iso, 'Idul Adha 10 Dzulhijjah');
      }
    }
  }

  return map;
}

/**
 * Generates an Indonesian school academic calendar (July startYear – June startYear+1).
 */
export function buildSchoolAcademicEvents(startYear: number): Record<string, DateNoteRecord> {
  const y1 = startYear;
  const y2 = startYear + 1;
  const events: DateNoteRecord[] = [
    { dateIso: `${y1}-07-14`, label: 'Awal Tahun Ajaran', note: 'Hari pertama masuk semester ganjil', category: 'school', color: '#2563EB', isHoliday: false },
    { dateIso: `${y1}-07-15`, label: 'MPLS / Matsama', note: 'Masa pengenalan lingkungan sekolah', category: 'school', color: '#2563EB', isHoliday: false },
    { dateIso: `${y1}-07-16`, label: 'MPLS / Matsama', category: 'school', color: '#2563EB', isHoliday: false },
    { dateIso: `${y1}-09-15`, label: 'STS / PTS Ganjil', note: 'Sumatif Tengah Semester Ganjil', category: 'school', color: '#7C3AED', isHoliday: false },
    { dateIso: `${y1}-09-16`, label: 'STS / PTS Ganjil', category: 'school', color: '#7C3AED', isHoliday: false },
    { dateIso: `${y1}-09-17`, label: 'STS / PTS Ganjil', category: 'school', color: '#7C3AED', isHoliday: false },
    { dateIso: `${y1}-12-01`, label: 'SAS / PAS Ganjil', note: 'Sumatif Akhir Semester Ganjil', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y1}-12-02`, label: 'SAS / PAS Ganjil', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y1}-12-03`, label: 'SAS / PAS Ganjil', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y1}-12-04`, label: 'SAS / PAS Ganjil', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y1}-12-05`, label: 'SAS / PAS Ganjil', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y1}-12-19`, label: 'Pembagian Rapor', note: 'Penyerahan rapor semester ganjil', category: 'school', color: '#0D9488', isHoliday: false },
    { dateIso: `${y1}-12-22`, label: 'Libur Semester Ganjil', category: 'school', color: '#EA580C', isHoliday: true },
    { dateIso: `${y1}-12-29`, label: 'Libur Semester Ganjil', category: 'school', color: '#EA580C', isHoliday: true },
    { dateIso: `${y2}-01-05`, label: 'Awal Semester Genap', note: 'Hari pertama masuk semester genap', category: 'school', color: '#2563EB', isHoliday: false },
    { dateIso: `${y2}-03-09`, label: 'STS / PTS Genap', note: 'Sumatif Tengah Semester Genap', category: 'school', color: '#7C3AED', isHoliday: false },
    { dateIso: `${y2}-03-10`, label: 'STS / PTS Genap', category: 'school', color: '#7C3AED', isHoliday: false },
    { dateIso: `${y2}-04-20`, label: 'Ujian Sekolah / AM', note: 'Asesmen Madrasah / Ujian Kelas Akhir', category: 'school', color: '#BE123C', isHoliday: false },
    { dateIso: `${y2}-04-21`, label: 'Ujian Sekolah / AM', category: 'school', color: '#BE123C', isHoliday: false },
    { dateIso: `${y2}-04-22`, label: 'Ujian Sekolah / AM', category: 'school', color: '#BE123C', isHoliday: false },
    { dateIso: `${y2}-06-08`, label: 'SAT / PAT Genap', note: 'Sumatif Akhir Tahun', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y2}-06-09`, label: 'SAT / PAT Genap', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y2}-06-10`, label: 'SAT / PAT Genap', category: 'school', color: '#C026D3', isHoliday: false },
    { dateIso: `${y2}-06-19`, label: 'Rapor Kenaikan Kelas', note: 'Pembagian rapor semester genap', category: 'school', color: '#0D9488', isHoliday: false },
    { dateIso: `${y2}-06-22`, label: 'Libur Kenaikan Kelas', category: 'school', color: '#EA580C', isHoliday: true },
  ];

  const out: Record<string, DateNoteRecord> = {};
  for (const ev of events) {
    out[ev.dateIso] = ev;
  }
  return out;
}

export function getCalendarMonthsSequence(config: CalendarConfig): { year: number; month: number }[] {
  const result: { year: number; month: number }[] = [];
  if (getEffectiveCalendarSpan(config) === 'academic') {
    for (let i = 0; i < 12; i++) {
      const m = ((6 + i) % 12) + 1; // 7..12, then 1..6
      const y = m >= 7 ? config.year : config.year + 1;
      result.push({ year: y, month: m });
    }
    return result;
  }
  for (let m = 1; m <= 12; m++) {
    result.push({ year: config.year, month: m });
  }
  return result;
}

export function buildMonthGrid(
  year: number,
  month: number,
  config: CalendarConfig,
  allNotesMap: Record<string, DateNoteRecord[]>,
  monthLabel: string
): CalendarMonthData {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();

  const leadCount = (firstDow - config.weekStart + 7) % 7;
  const cells: CalendarDayCell[] = [];

  const createCell = (y: number, m: number, d: number, inCurrentMonth: boolean): CalendarDayCell => {
    const iso = toIsoDate(y, m, d);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const notes = allNotesMap[iso] ?? [];
    const weekend = isWeekendDay(dow, config.weekendPattern);
    const holiday = notes.some((n) => n.isHoliday);
    const hijri = getHijriDate(y, m, d, config.hijriOffset);
    const javanese = getJavaneseDate(y, m, d, hijri);
    return {
      dateIso: iso,
      year: y,
      month: m,
      day: d,
      dayOfWeek: dow,
      inCurrentMonth,
      isWeekend: weekend,
      isHoliday: holiday,
      hijri,
      javanese,
      notes,
    };
  };

  // Previous month overflow
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  for (let i = leadCount - 1; i >= 0; i--) {
    cells.push(createCell(prevYear, prevMonth, prevMonthDays - i, false));
  }

  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(createCell(year, month, d, true));
  }

  // Next month overflow to fill complete weeks (5 or 6 rows)
  const totalCells = cells.length <= 35 ? 35 : 42;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  let nextDay = 1;
  while (cells.length < totalCells) {
    cells.push(createCell(nextYear, nextMonth, nextDay++, false));
  }

  const weeks: CalendarDayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  const currentCells = cells.filter((c) => c.inCurrentMonth);
  const firstHijri = currentCells[0].hijri;
  const lastHijri = currentCells[currentCells.length - 1].hijri;
  const hNameStart = config.hijriUseArabicNames ? firstHijri.monthNameAr : firstHijri.monthName;
  const hNameEnd = config.hijriUseArabicNames ? lastHijri.monthNameAr : lastHijri.monthName;
  const hijriRangeLabel =
    firstHijri.month === lastHijri.month
      ? `${hNameStart} ${firstHijri.year} H`
      : firstHijri.year === lastHijri.year
      ? `${hNameStart} – ${hNameEnd} ${lastHijri.year} H`
      : `${hNameStart} ${firstHijri.year} – ${hNameEnd} ${lastHijri.year} H`;

  const firstJav = currentCells[0].javanese;
  const lastJav = currentCells[currentCells.length - 1].javanese;
  const javaneseRangeLabel =
    firstJav.monthName === lastJav.monthName
      ? `${firstJav.monthName} ${firstJav.year} AJ`
      : `${firstJav.monthName} – ${lastJav.monthName} ${lastJav.year} AJ`;

  const monthNotes: DateNoteRecord[] = [];
  for (const c of currentCells) {
    for (const n of c.notes) {
      monthNotes.push(n);
    }
  }

  return {
    year,
    month,
    label: monthLabel,
    hijriRangeLabel,
    javaneseRangeLabel,
    weeks,
    monthNotes,
  };
}

const STRICT_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const STRICT_HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const MAX_CUSTOM_NOTES_COUNT = 500;

export function isValidIsoDate(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const m = STRICT_ISO_DATE_RE.exec(raw);
  if (!m) return false;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() + 1 === mo &&
    probe.getUTCDate() === d
  );
}

export function sanitizeCustomNotes(raw: unknown): Record<string, DateNoteRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, DateNoteRecord> = {};
  let count = 0;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_CUSTOM_NOTES_COUNT) break;
    if (!value || typeof value !== 'object') continue;
    const item = value as Partial<DateNoteRecord>;
    const iso = isValidIsoDate(item.dateIso) ? item.dateIso : isValidIsoDate(key) ? key : null;
    if (!iso) continue;

    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 80) : '';
    if (!label) continue;

    const note =
      typeof item.note === 'string' && item.note.trim()
        ? item.note.trim().slice(0, 300)
        : undefined;
    const category: DateNoteRecord['category'] =
      item.category === 'national' || item.category === 'school' || item.category === 'personal'
        ? item.category
        : 'personal';
    const color =
      typeof item.color === 'string' && STRICT_HEX_COLOR_RE.test(item.color)
        ? item.color
        : '#2563EB';

    out[iso] = {
      dateIso: iso,
      label,
      note,
      category,
      color,
      isHoliday: Boolean(item.isHoliday),
    };
    count += 1;
  }

  return out;
}

export function sanitizeDisabledPresetDates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (isValidIsoDate(item)) {
      seen.add(item);
      if (seen.size >= MAX_CUSTOM_NOTES_COUNT) break;
    }
  }
  return Array.from(seen);
}

export function mergeDateNotes(
  presetNotes: Record<string, DateNoteRecord>,
  customNotes: Record<string, DateNoteRecord>,
  disabledPresetDates: string[] = []
): Record<string, DateNoteRecord[]> {
  const disabledSet = new Set(disabledPresetDates);
  const map: Record<string, DateNoteRecord[]> = {};
  for (const [iso, rec] of Object.entries(presetNotes)) {
    if (disabledSet.has(iso)) continue;
    map[iso] = [rec];
  }
  for (const [iso, rec] of Object.entries(customNotes)) {
    if (!rec || typeof rec.label !== 'string' || !rec.label.trim()) continue;
    if (!map[iso]) map[iso] = [];
    const normalizedCustomLabel = rec.label.trim().toLowerCase();
    const dupIdx = map[iso].findIndex(
      (existing) => existing.label.trim().toLowerCase() === normalizedCustomLabel
    );
    if (dupIdx !== -1) {
      map[iso][dupIdx] = rec;
    } else {
      map[iso].push(rec);
    }
  }
  return map;
}

export function formatShortDateId(iso: string): string {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return iso;
  return `${pad2(d)}/${pad2(m)}`;
}
