import { createPaperConfig } from '@/src/lib/canvas/coordinate-math';
import { getCalendarPaperDimensionsMm } from '@/src/lib/calendar/presets';
import {
  DEFAULT_CALENDAR_CONFIG,
  createCalendarStarterConfig,
} from '@/src/lib/calendar/starters';
import type { CalendarConfig } from '@/src/lib/calendar/types';
import { createSamplePhotoStarter } from '@/src/lib/photo-layout/crop-renderer';
import {
  DEFAULT_PHOTO_LAYOUT_CONFIG,
  getPhotoPaperDimensionsMm,
} from '@/src/lib/photo-layout/presets';
import type { PhotoItem, PhotoLayoutConfig } from '@/src/lib/photo-layout/types';
import type { PaperConfig, TemplateRecord } from '@/src/types/template';

function paperFromMm(
  widthMm: number,
  heightMm: number,
  preset: 'a4' | 'f4' | 'custom'
): PaperConfig {
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
  if (preset === 'a4' || preset === 'f4') {
    return createPaperConfig(preset, orientation);
  }
  return createPaperConfig('custom', orientation, widthMm, heightMm);
}

export function createCalendarTemplateRecord(params: {
  id: string;
  name: string;
  config?: Partial<CalendarConfig>;
  includeSchoolPreset?: boolean;
}): TemplateRecord {
  const now = new Date().toISOString();
  const mergedConfig: CalendarConfig = {
    ...DEFAULT_CALENDAR_CONFIG,
    ...params.config,
    title: params.config?.title ?? params.name,
  };
  const dims = getCalendarPaperDimensionsMm(mergedConfig);
  const presetKind =
    mergedConfig.paperPreset === 'a4'
      ? 'a4'
      : mergedConfig.paperPreset === 'f4'
      ? 'f4'
      : 'custom';

  return {
    id: params.id,
    schemaVersion: 1,
    userId: null,
    kind: 'calendar',
    name: params.name.trim() || 'Kalender Baru',
    thumbnailAssetId: null,
    createdAt: now,
    updatedAt: now,
    paper: paperFromMm(dims.widthMm, dims.heightMm, presetKind),
    pages: [],
    variables: {},
    calendarProject: {
      config: mergedConfig,
      customNotes: {},
      disabledPresetDates: [],
      includeSchoolPreset: Boolean(params.includeSchoolPreset),
    },
    exportSettings: {
      filenamePattern: params.name.trim() || 'Kalender',
      defaultDpi: 300,
    },
  };
}

export function createPhotoLayoutTemplateRecord(params: {
  id: string;
  name: string;
  config?: Partial<PhotoLayoutConfig>;
  items?: PhotoItem[];
}): TemplateRecord {
  const now = new Date().toISOString();
  const mergedConfig: PhotoLayoutConfig = {
    ...DEFAULT_PHOTO_LAYOUT_CONFIG,
    ...params.config,
  };
  const dims = getPhotoPaperDimensionsMm(mergedConfig);
  const presetKind =
    mergedConfig.paperPreset === 'a4'
      ? 'a4'
      : mergedConfig.paperPreset === 'f4'
      ? 'f4'
      : 'custom';

  return {
    id: params.id,
    schemaVersion: 1,
    userId: null,
    kind: 'photo_layout',
    name: params.name.trim() || 'Tata Letak Foto Baru',
    thumbnailAssetId: null,
    createdAt: now,
    updatedAt: now,
    paper: paperFromMm(dims.widthMm, dims.heightMm, presetKind),
    pages: [],
    variables: {},
    photoLayoutProject: {
      config: mergedConfig,
      items: params.items ?? [],
    },
    exportSettings: {
      filenamePattern: params.name.trim() || 'TataLetakFoto',
      defaultDpi: 300,
    },
  };
}

export function createCalendarAndPhotoStarters(): TemplateRecord[] {
  const yearly = createCalendarTemplateRecord({
    id: 'starter-kalender-nasional-2026',
    name: 'Kalender Nasional 2026 (Hijriyah & Jawa)',
    config: createCalendarStarterConfig('yearly_id_hijri_java'),
    includeSchoolPreset: false,
  });

  const academic = createCalendarTemplateRecord({
    id: 'starter-kalender-akademik-2026',
    name: 'Kalender Akademik Sekolah 2026/2027',
    config: createCalendarStarterConfig('academic_school'),
    includeSchoolPreset: true,
  });

  const pasfoto = createPhotoLayoutTemplateRecord({
    id: 'starter-pasfoto-campuran',
    name: 'Paket Pasfoto Campuran (2×3, 3×4, 4×6 cm)',
    config: {
      ...DEFAULT_PHOTO_LAYOUT_CONFIG,
      paperPreset: 'a4',
      orientation: 'portrait',
      marginMm: 6,
      gapMm: 0,
      autoRotate: true,
      cuttingGuides: 'both',
    },
    items: createSamplePhotoStarter('pasfoto_mix'),
  });

  const postcard = createPhotoLayoutTemplateRecord({
    id: 'starter-postcard-polaroid',
    name: 'Postcard 4R & Polaroid Hemat Kertas',
    config: {
      ...DEFAULT_PHOTO_LAYOUT_CONFIG,
      paperPreset: 'a4',
      orientation: 'landscape',
      marginMm: 6,
      gapMm: 0,
      autoRotate: true,
      cuttingGuides: 'both',
    },
    items: createSamplePhotoStarter('postcard_pack'),
  });

  return [yearly, academic, pasfoto, postcard];
}
