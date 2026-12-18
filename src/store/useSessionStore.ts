import { create } from 'zustand';
import type { BulkRow, SessionRecord } from '@/src/types/session';
import { storageRepo } from '@/src/lib/storage';

interface SessionState {
  templateId: string | null;
  mode: 'single' | 'bulk';
  singleValues: Record<string, string>;
  singlePhotoAssets: Record<string, Blob>;
  bulkRows: BulkRow[];
  bulkPhotoMap: Record<string, Blob>;
  columnMapping: Record<string, string>;
  previewIndex: number;
  isLoaded: boolean;

  loadSession: (templateId: string) => Promise<void>;
  setMode: (mode: 'single' | 'bulk') => void;
  setSingleValue: (key: string, value: string) => void;
  setSinglePhoto: (key: string, blob: Blob | null) => void;
  setBulkData: (rows: BulkRow[], columnMapping: Record<string, string>) => void;
  updateBulkCell: (rowId: string, variableKey: string, value: string) => void;
  deleteBulkRow: (rowId: string) => void;
  addBulkPhotos: (files: FileList | File[]) => void;
  setManualBulkPhoto: (expectedFilename: string, file: File) => void;
  clearBulkData: () => void;
  setPreviewIndex: (idx: number) => void;
}

let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSessionSave(get: () => SessionState) {
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(async () => {
    const s = get();
    if (!s.templateId) return;
    const record: SessionRecord = {
      templateId: s.templateId,
      mode: s.mode,
      singleValues: s.singleValues,
      singlePhotoAssets: s.singlePhotoAssets,
      bulkRows: s.bulkRows,
      bulkPhotoMap: s.bulkPhotoMap,
      columnMapping: s.columnMapping,
      updatedAt: new Date().toISOString(),
    };
    await storageRepo.saveSession(record);
  }, 400);
}

export const useSessionStore = create<SessionState>((set, get) => ({
  templateId: null,
  mode: 'single',
  singleValues: {},
  singlePhotoAssets: {},
  bulkRows: [],
  bulkPhotoMap: {},
  columnMapping: {},
  previewIndex: 0,
  isLoaded: false,

  loadSession: async (templateId: string) => {
    const existing = await storageRepo.getSession(templateId);
    if (existing) {
      set({
        templateId,
        mode: existing.mode,
        singleValues: existing.singleValues || {},
        singlePhotoAssets: existing.singlePhotoAssets || {},
        bulkRows: existing.bulkRows || [],
        bulkPhotoMap: existing.bulkPhotoMap || {},
        columnMapping: existing.columnMapping || {},
        previewIndex: 0,
        isLoaded: true,
      });
    } else {
      set({
        templateId,
        mode: 'single',
        singleValues: {},
        singlePhotoAssets: {},
        bulkRows: [],
        bulkPhotoMap: {},
        columnMapping: {},
        previewIndex: 0,
        isLoaded: true,
      });
    }
  },

  setMode: (mode) => {
    set({ mode, previewIndex: 0 });
    scheduleSessionSave(get);
  },

  setSingleValue: (key, value) => {
    set((s) => ({ singleValues: { ...s.singleValues, [key]: value } }));
    scheduleSessionSave(get);
  },

  setSinglePhoto: (key, blob) => {
    set((s) => {
      const next = { ...s.singlePhotoAssets };
      if (blob) next[key] = blob;
      else delete next[key];
      return { singlePhotoAssets: next };
    });
    scheduleSessionSave(get);
  },

  setBulkData: (rows, columnMapping) => {
    set({ bulkRows: rows, columnMapping, previewIndex: 0 });
    scheduleSessionSave(get);
  },

  updateBulkCell: (rowId, variableKey, value) => {
    set((s) => ({
      bulkRows: s.bulkRows.map((r) =>
        r.rowId === rowId ? { ...r, values: { ...r.values, [variableKey]: value } } : r
      ),
    }));
    scheduleSessionSave(get);
  },

  deleteBulkRow: (rowId) => {
    set((s) => {
      const nextRows = s.bulkRows.filter((r) => r.rowId !== rowId);
      const nextIdx = Math.min(s.previewIndex, Math.max(0, nextRows.length - 1));
      return { bulkRows: nextRows, previewIndex: nextIdx };
    });
    scheduleSessionSave(get);
  },

  addBulkPhotos: (files) => {
    const arr = Array.from(files);
    set((s) => {
      const next = { ...s.bulkPhotoMap };
      for (const f of arr) {
        next[f.name.toLowerCase()] = f;
      }
      return { bulkPhotoMap: next };
    });
    scheduleSessionSave(get);
  },

  setManualBulkPhoto: (expectedFilename, file) => {
    set((s) => ({
      bulkPhotoMap: {
        ...s.bulkPhotoMap,
        [expectedFilename.trim().toLowerCase()]: file,
      },
    }));
    scheduleSessionSave(get);
  },

  clearBulkData: () => {
    set({ bulkRows: [], bulkPhotoMap: {}, columnMapping: {}, previewIndex: 0 });
    scheduleSessionSave(get);
  },

  setPreviewIndex: (idx) => {
    const total = get().bulkRows.length;
    if (total === 0) {
      set({ previewIndex: 0 });
      return;
    }
    set({ previewIndex: Math.max(0, Math.min(total - 1, idx)) });
  },
}));
