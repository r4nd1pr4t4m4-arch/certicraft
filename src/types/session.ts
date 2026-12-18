export interface BulkRow {
  rowId: string;
  values: Record<string, string>;
}

export interface SessionRecord {
  templateId: string;
  mode: 'single' | 'bulk';
  singleValues: Record<string, string>;
  singlePhotoAssets: Record<string, Blob>; // variableKey -> Blob
  bulkRows: BulkRow[];
  bulkPhotoMap: Record<string, Blob>; // filename lowercase -> Blob
  columnMapping: Record<string, string>; // variableKey -> excel column header
  updatedAt: string;
}

export interface StorageUsageInfo {
  usedBytes: number;
  quotaBytes: number | null;
  breakdown: {
    templatesBytes: number;
    assetsBytes: number;
    fontsBytes: number;
    sessionsBytes: number;
  };
}
