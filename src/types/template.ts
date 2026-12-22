import type { CalendarConfig, DateNoteRecord } from '@/src/lib/calendar/types';
import type { PhotoItem, PhotoLayoutConfig } from '@/src/lib/photo-layout/types';

export type TemplateKind = 'certificate' | 'calendar' | 'photo_layout';

export interface CalendarProjectData {
  config: CalendarConfig;
  customNotes: Record<string, DateNoteRecord>;
  disabledPresetDates: string[];
  includeSchoolPreset: boolean;
}

export interface PhotoLayoutProjectData {
  config: PhotoLayoutConfig;
  items: PhotoItem[];
}

export type PaperPreset = 'a4' | 'f4' | 'custom';
export type PaperOrientation = 'landscape' | 'portrait';

export interface PaperConfig {
  preset: PaperPreset;
  orientation: PaperOrientation;
  widthMm: number;
  heightMm: number;
  logicalWidth: number;
  logicalHeight: number;
}

export interface RichTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  fontSize?: number; // Logical px on 1200px long-edge canvas
}

export interface BaseElement {
  id: string;
  name: string;
  type: 'text' | 'image' | 'qr' | 'table' | 'shape';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  groupId?: string;
  keepAspectRatio?: boolean;
}

export interface TextElement extends BaseElement {
  type: 'text';
  runs: RichTextRun[];
  fontFamily: string;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  lineHeight: number;
  letterSpacing: number; // Fabric charSpacing (in thousandths of em, e.g. 0..200)
  overflow: 'shrink' | 'wrap';
  minFontSizePt: number; // Minimum 6 pt
}

export type ImageFrameShape = '3x4' | 'square' | 'circle' | 'free';

export interface ImageElement extends BaseElement {
  type: 'image';
  mode: 'static' | 'dynamic';
  assetId?: string | null;
  variableKey?: string; // Normalized key e.g. "foto_peserta"
  frameShape: ImageFrameShape;
  emptyBehavior: 'outline' | 'hide';
  borderColor: string;
  borderWidth: number;
}

export interface QrElement extends BaseElement {
  type: 'qr';
  content: string; // Supports {{variabel}}
  fgColor: string;
  bgColor: string; // Hex color or 'transparent'
}

export interface TableElement extends BaseElement {
  type: 'table';
  rows: number;
  cols: number;
  colWidths: number[]; // Normalized weights summing to 1
  cells: string[][]; // cells[row][col], supports {{variabel}}
  hasHeader: boolean;
  headerBg: string;
  headerTextColor: string;
  bodyBg: string;
  textColor: string;
  borderColor: string;
  borderWidth: number;
  fontFamily: string;
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  cellOverflow: 'shrink' | 'wrap';
  // Optional dynamic transcript / JP mode reading from a single recipient column (JSON array or semicolon/pipe format)
  dynamicMode?: 'static' | 'transcript';
  dataKey?: string;
  showTotalRow?: boolean;
  totalLabel?: string;
  totalColIndex?: number;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shapeType: 'line' | 'rect' | 'circle' | 'ornament';
  ornamentId?: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  borderRadius: number;
}

export type CanvasElement =
  | TextElement
  | ImageElement
  | QrElement
  | TableElement
  | ShapeElement;

export type PageBackground =
  | { type: 'color'; hex: string }
  | { type: 'frame'; frameId: string; accentColor: string; bgColor: string }
  | { type: 'asset'; assetId: string; fit: 'cover' | 'contain' };

export interface PageSchema {
  id: string;
  index: number;
  background: PageBackground;
  elements: CanvasElement[];
}

export interface CounterConfig {
  prefix: string;
  currentNumber: number;
  digits: number;
  suffix: string;
}

export interface DateConfig {
  format: 'DD MMMM YYYY' | 'DD/MM/YYYY' | 'MMMM YYYY';
}

export interface VariableConfig {
  key: string; // Normalized lowercase snake_case/key
  displayLabel: string;
  scope: 'global' | 'recipient';
  required: boolean;
  type: 'text' | 'counter' | 'date' | 'image';
  globalValue?: string;
  counterConfig?: CounterConfig;
  dateConfig?: DateConfig;
}

export interface PrintProductionOptions {
  bleedMm: 0 | 3;
  cropMarks: boolean;
  nUp: 1 | 2 | 4;
}

export interface TemplateRecord {
  id: string;
  schemaVersion: number;
  userId: string | null;
  kind?: TemplateKind;
  name: string;
  thumbnailAssetId: string | null;
  createdAt: string;
  updatedAt: string;
  paper: PaperConfig;
  pages: PageSchema[];
  variables: Record<string, VariableConfig>;
  isRemixLocked?: boolean;
  sourcePublicTemplateId?: string;
  sourcePublicTemplateTitle?: string;
  googleSheetUrl?: string;
  calendarProject?: CalendarProjectData;
  photoLayoutProject?: PhotoLayoutProjectData;
  exportSettings: {
    filenamePattern: string;
    defaultDpi: 150 | 300;
    printOptions?: PrintProductionOptions;
  };
}

export function getTemplateKind(template: Pick<TemplateRecord, 'kind'> | null | undefined): TemplateKind {
  if (template?.kind === 'calendar') return 'calendar';
  if (template?.kind === 'photo_layout') return 'photo_layout';
  return 'certificate';
}

export interface AssetRecord {
  id: string;
  templateId: string | null;
  kind: 'background' | 'image' | 'thumbnail';
  mimeType: string;
  width: number;
  height: number;
  blob: Blob;
  sizeBytes: number;
  createdAt: string;
}

export interface LocalTemplateVersionRecord {
  id: string;
  templateId: string;
  label: string;
  note?: string;
  pageCount: number;
  elementCount: number;
  snapshot: TemplateRecord;
  createdAt: string;
}


export interface CustomFontRecord {
  id: string;
  familyName: string;
  fileName: string;
  format: 'truetype' | 'opentype';
  blob: Blob;
  sizeBytes: number;
  createdAt: string;
}
