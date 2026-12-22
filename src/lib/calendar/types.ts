export type CalendarMode = 'yearly' | 'monthly' | 'desk_cards' | 'academic';

export type CalendarSpan = 'gregorian' | 'academic';

export type CalendarMonthsPerPage = 1 | 2 | 3 | 4 | 6 | 12;

export type CalendarImageSlot = 'none' | 'top' | 'left' | 'right' | 'background';

export type CalendarImageScope = 'all_pages' | 'per_page';

export type CalendarOverlayMode = 'none' | 'dark' | 'light' | 'theme';

export type CalendarCollageLayout = 'auto' | 'row' | 'column' | 'feature' | 'grid';

export type CalendarPaperPreset = 'a4' | 'f4' | 'a3' | 'a5' | 'letter' | 'custom';

export type CalendarOrientation = 'portrait' | 'landscape';

export type CuttingGuideStyle = 'crop_marks' | 'dashed' | 'both' | 'none';

export type WeekendPattern = 'sun' | 'sat_sun' | 'fri_sat';

export type HolidayPresetId = 'id' | 'global' | 'none';

export type DateNoteCategory = 'national' | 'school' | 'personal';

export type CalendarThemeId = 'classic' | 'academic' | 'minimal' | 'emerald' | 'warm';

export type CalendarMarginMode = 'uniform' | 'custom';

export interface CalendarMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CalendarPageMediaLayout {
  slot: CalendarImageSlot;
  areaRatioPct: number; // 15 .. 60
  opacity: number; // 0.1 .. 1.0 (default/legacy fallback)
  overlayMode: CalendarOverlayMode; // default/legacy fallback
  overlayOpacity: number; // 0 .. 0.85 (default/legacy fallback)
  collageLayout?: CalendarCollageLayout;
  collageGapMm?: number; // 0 .. 8
}

export interface CalendarImageAsset {
  id?: string;
  srcDataUrl: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  zoom: number; // 1.0 .. 3.0
  offsetX: number; // -1 .. 1
  offsetY: number; // -1 .. 1
  rotationDeg: 0 | 90 | 180 | 270;
  opacity?: number; // 0.1 .. 1.0 (per-image)
  overlayMode?: CalendarOverlayMode; // per-image
  overlayOpacity?: number; // 0 .. 0.85 (per-image)
  borderRadiusMm?: number; // 0 .. 12 (per-image corner radius)
  caption?: string; // per-image caption text
}

export interface CalendarLogoAsset {
  srcDataUrl: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  position: 'left' | 'right';
  scalePct: number; // 50 .. 130
}

export interface CalendarMediaConfig {
  slot: CalendarImageSlot;
  slotScope?: CalendarImageScope;
  scope: CalendarImageScope;
  areaRatioPct: number; // 15 .. 60
  opacity: number; // 0.1 .. 1.0
  overlayMode: CalendarOverlayMode;
  overlayOpacity: number; // 0 .. 0.85
  collageLayout?: CalendarCollageLayout;
  collageGapMm?: number; // 0 .. 8
  sharedImages?: CalendarImageAsset[]; // up to 4 shared photos
  pageImageSets?: Record<number, CalendarImageAsset[]>; // up to 4 photos per page
  /** Legacy single-image fields kept for backward compatibility */
  sharedImage?: CalendarImageAsset | null;
  pageImages?: Record<number, CalendarImageAsset>;
  pageLayouts?: Record<number, CalendarPageMediaLayout>;
  logo?: CalendarLogoAsset | null; // Logo 1 (Kiri Header)
  secondaryLogo?: CalendarLogoAsset | null; // Logo 2 (Kanan Header)
}

export interface DateNoteRecord {
  dateIso: string; // YYYY-MM-DD
  label: string;
  note?: string;
  category: DateNoteCategory;
  color: string;
  isHoliday: boolean;
}

export interface CalendarConfig {
  mode: CalendarMode;
  calendarSpan?: CalendarSpan;
  monthsPerPage?: CalendarMonthsPerPage;
  year: number; // For academic span, start year (e.g. 2026 => 2026/2027)
  title: string;
  subtitle: string;
  locale: string; // BCP-47 locale e.g. 'id-ID', 'en-US', 'ar-SA', 'jv-ID'
  weekStart: 0 | 1 | 6; // 0=Sun, 1=Mon, 6=Sat
  weekendPattern: WeekendPattern;
  showHijri: boolean;
  hijriOffset: -1 | 0 | 1;
  hijriUseArabicNames: boolean;
  showJavanese: boolean;
  showWuku: boolean;
  showWeekNumbers: boolean;
  holidayPreset: HolidayPresetId;
  showLegend: boolean;
  paperPreset: CalendarPaperPreset;
  orientation: CalendarOrientation;
  customWidthMm: number;
  customHeightMm: number;
  marginMm: number;
  marginMode?: CalendarMarginMode;
  marginsMm?: CalendarMarginsMm;
  cuttingGuides: CuttingGuideStyle;
  themeId: CalendarThemeId;
  accentColor: string;
  deskCardsPerSheet: 2 | 3;
  media?: CalendarMediaConfig;
}

export interface HijriDate {
  day: number;
  month: number; // 1..12
  year: number;
  monthName: string;
  monthNameAr: string;
}

export interface JavaneseDate {
  pasaran: 'Legi' | 'Pahing' | 'Pon' | 'Wage' | 'Kliwon';
  pasaranShort: string;
  wuku: string;
  monthName: string;
  year: number;
}

export interface CalendarDayCell {
  dateIso: string;
  year: number;
  month: number; // 1..12
  day: number;
  dayOfWeek: number; // 0=Sun..6=Sat
  inCurrentMonth: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  hijri: HijriDate;
  javanese: JavaneseDate;
  notes: DateNoteRecord[];
}

export interface CalendarMonthData {
  year: number;
  month: number; // 1..12
  label: string;
  hijriRangeLabel: string;
  javaneseRangeLabel: string;
  weeks: CalendarDayCell[][];
  monthNotes: DateNoteRecord[];
}

export interface CalendarThemeSpec {
  id: CalendarThemeId;
  label: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  border: string;
  holidayInk: string;
  accent: string;
  headerBg: string;
  headerInk: string;
}
