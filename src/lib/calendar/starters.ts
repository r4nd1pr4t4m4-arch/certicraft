import {
  DEFAULT_CALENDAR_MARGINS_MM,
  DEFAULT_CALENDAR_MEDIA,
  getDynamicCalendarYearOptions,
  getEffectiveCalendarMarginsMm,
  getEffectiveCalendarMedia,
  getEffectiveCalendarSpan,
  getEffectiveMonthsPerPage,
} from './presets';
import type { CalendarConfig } from './types';

export type CalendarStarterId = 'yearly_id_hijri_java' | 'academic_school' | 'desk_cards_quarterly';

export const CALENDAR_QUICK_PRESETS: {
  id: 'yearly_id_hijri_java' | 'academic_school';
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
  return {
    ...merged,
    calendarSpan: span,
    monthsPerPage,
    marginMode,
    marginsMm,
    media,
  };
}

export function createCalendarStarterConfig(
  starterId: CalendarStarterId,
  yearOverride?: number
): CalendarConfig {
  const yr = yearOverride ?? getDynamicCalendarYearOptions()[0];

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
      media: {
        ...DEFAULT_CALENDAR_MEDIA,
        sharedImages: [],
        pageImageSets: {},
        pageImages: {},
        pageLayouts: {},
      },
    };
  }

  if (starterId === 'desk_cards_quarterly') {
    return {
      ...DEFAULT_CALENDAR_CONFIG,
      mode: 'desk_cards',
      calendarSpan: 'gregorian',
      monthsPerPage: 2,
      year: yr,
      title: `Kalender Meja ${yr}`,
      subtitle: 'Siap Cetak & Potong (2 Bulan / Lembar)',
      themeId: 'emerald',
      accentColor: '#047857',
      paperPreset: 'a4',
      orientation: 'landscape',
      deskCardsPerSheet: 2,
      cuttingGuides: 'both',
      showHijri: true,
      showJavanese: true,
      showLegend: true,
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
    media: {
      ...DEFAULT_CALENDAR_MEDIA,
      sharedImages: [],
      pageImageSets: {},
      pageImages: {},
      pageLayouts: {},
    },
  };
}
