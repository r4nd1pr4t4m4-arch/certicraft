import { normalizeBcp47Locale } from './date-engines';
import {
  CALENDAR_PAPER_PRESETS,
  CALENDAR_THEMES,
  DEFAULT_CALENDAR_MARGINS_MM,
  DEFAULT_CALENDAR_MEDIA,
  getDynamicCalendarYearOptions,
  getEffectiveCalendarMarginsMm,
  getEffectiveCalendarMedia,
  getEffectiveCalendarSpan,
  getEffectiveMonthsPerPage,
} from './presets';
import type {
  CalendarConfig,
  CalendarPaperPreset,
  CalendarThemeId,
  HolidayPresetId,
  WeekendPattern,
} from './types';

export type CalendarStarterId = 'yearly_id_hijri_java' | 'academic_school';

export const CALENDAR_QUICK_PRESETS: {
  id: CalendarStarterId;
  label: string;
}[] = [
  { id: 'yearly_id_hijri_java', label: 'Tahunan 12 Bulan (ID + Hijriyah + Jawa)' },
  { id: 'academic_school', label: 'Kalender Akademik Sekolah (Juli–Juni)' },
];

const [CURRENT_YEAR] = getDynamicCalendarYearOptions();

export const DEFAULT_CALENDAR_CONFIG: CalendarConfig = {
  mode: 'yearly',
  calendarSpan: 'gregorian',
  monthsPerPage: 12,
  year: CURRENT_YEAR,
  title: `Kalender Nasional ${CURRENT_YEAR}`,
  subtitle: 'Masehi · Hijriyah · Pasaran Jawa',
  locale: 'id-ID',
  weekStart: 0,
  weekendPattern: 'sun',
  showHijri: true,
  hijriOffset: 0,
  hijriUseArabicNames: false,
  showJavanese: true,
  showWuku: false,
  showWeekNumbers: false,
  holidayPreset: 'id',
  showLegend: true,
  paperPreset: 'a4',
  orientation: 'landscape',
  customWidthMm: 297,
  customHeightMm: 210,
  marginMm: 10,
  marginMode: 'uniform',
  marginsMm: { ...DEFAULT_CALENDAR_MARGINS_MM },
  cuttingGuides: 'crop_marks',
  themeId: 'classic',
  accentColor: '#4F46E5',
  deskCardsPerSheet: 2,
  media: {
    ...DEFAULT_CALENDAR_MEDIA,
    sharedImages: [],
    pageImageSets: {},
    pageImages: {},
    pageLayouts: {},
  },
};

export function normalizeCalendarConfig(raw?: Partial<CalendarConfig> | null): CalendarConfig {
  const source = raw ?? {};
  const merged = { ...DEFAULT_CALENDAR_CONFIG, ...source };
  const span = getEffectiveCalendarSpan(source);
  const monthsPerPage = getEffectiveMonthsPerPage(source);
  const media = getEffectiveCalendarMedia(merged);
  const marginMode = source.marginMode === 'custom' ? 'custom' : 'uniform';
  const marginsMm = getEffectiveCalendarMarginsMm({ ...merged, marginMode });

  const rawYear = Number(merged.year);
  const safeYear =
    Number.isInteger(rawYear) && rawYear >= 1970 && rawYear <= 2100
      ? rawYear
      : getDynamicCalendarYearOptions()[0];

  const safeLocale = normalizeBcp47Locale(merged.locale) ?? 'id-ID';
  const safeWeekStart: 0 | 1 | 6 =
    merged.weekStart === 1 || merged.weekStart === 6 ? merged.weekStart : 0;
  const safeWeekendPattern: WeekendPattern =
    merged.weekendPattern === 'sat_sun' || merged.weekendPattern === 'fri_sat'
      ? merged.weekendPattern
      : 'sun';
  const safeHijriOffset: -1 | 0 | 1 =
    merged.hijriOffset === -1 || merged.hijriOffset === 1 ? merged.hijriOffset : 0;
  const safeHolidayPreset: HolidayPresetId =
    merged.holidayPreset === 'global' || merged.holidayPreset === 'none'
      ? merged.holidayPreset
      : 'id';

  const safePaperPreset: CalendarPaperPreset =
    merged.paperPreset === 'custom' ||
    Object.prototype.hasOwnProperty.call(CALENDAR_PAPER_PRESETS, merged.paperPreset)
      ? merged.paperPreset
      : 'a4';

  const safeOrientation = merged.orientation === 'portrait' ? 'portrait' : 'landscape';

  const safeThemeId: CalendarThemeId = Object.prototype.hasOwnProperty.call(
    CALENDAR_THEMES,
    merged.themeId
  )
    ? merged.themeId
    : 'classic';

  const safeAccent =
    typeof merged.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(merged.accentColor)
      ? merged.accentColor
      : CALENDAR_THEMES[safeThemeId].accent;

  const safeMode: CalendarConfig['mode'] =
    span === 'academic'
      ? 'academic'
      : monthsPerPage === 12
      ? 'yearly'
      : monthsPerPage === 1
      ? 'monthly'
      : 'desk_cards';

  return {
    ...merged,
    mode: safeMode,
    calendarSpan: span,
    monthsPerPage,
    deskCardsPerSheet: monthsPerPage === 3 ? 3 : 2,
    year: safeYear,
    locale: safeLocale,
    weekStart: safeWeekStart,
    weekendPattern: safeWeekendPattern,
    showHijri: Boolean(merged.showHijri),
    hijriOffset: safeHijriOffset,
    hijriUseArabicNames: Boolean(merged.hijriUseArabicNames),
    showJavanese: Boolean(merged.showJavanese),
    showWuku: Boolean(merged.showWuku),
    showWeekNumbers: Boolean(merged.showWeekNumbers),
    holidayPreset: safeHolidayPreset,
    showLegend: Boolean(merged.showLegend),
    title: typeof merged.title === 'string' ? merged.title.slice(0, 120) : DEFAULT_CALENDAR_CONFIG.title,
    subtitle:
      typeof merged.subtitle === 'string' ? merged.subtitle.slice(0, 160) : DEFAULT_CALENDAR_CONFIG.subtitle,
    paperPreset: safePaperPreset,
    orientation: safeOrientation,
    themeId: safeThemeId,
    accentColor: safeAccent,
    marginMode,
    marginsMm,
    media,
  };
}

export function createCalendarStarterConfig(
  starterId: CalendarStarterId,
  yearOverride?: number
): CalendarConfig {
  const yr =
    typeof yearOverride === 'number' &&
    Number.isInteger(yearOverride) &&
    yearOverride >= 1970 &&
    yearOverride <= 2100
      ? yearOverride
      : getDynamicCalendarYearOptions()[0];

  if (starterId === 'academic_school') {
    return {
      ...DEFAULT_CALENDAR_CONFIG,
      mode: 'academic',
      calendarSpan: 'academic',
      monthsPerPage: 12,
      year: yr,
      title: `Kalender Akademik ${yr}/${yr + 1}`,
      subtitle: 'Semester Ganjil & Genap · Sekolah / Madrasah',
      themeId: 'academic',
      accentColor: '#1D4ED8',
      paperPreset: 'a4',
      orientation: 'landscape',
      cuttingGuides: 'crop_marks',
      showHijri: true,
      showJavanese: false,
      showLegend: true,
      marginsMm: { ...DEFAULT_CALENDAR_MARGINS_MM },
      media: {
        ...DEFAULT_CALENDAR_MEDIA,
        sharedImages: [],
        pageImageSets: {},
        pageImages: {},
        pageLayouts: {},
      },
    };
  }

  return {
    ...DEFAULT_CALENDAR_CONFIG,
    year: yr,
    title: `Kalender Nasional ${yr}`,
    marginsMm: { ...DEFAULT_CALENDAR_MARGINS_MM },
    media: {
      ...DEFAULT_CALENDAR_MEDIA,
      sharedImages: [],
      pageImageSets: {},
      pageImages: {},
      pageLayouts: {},
    },
  };
}
