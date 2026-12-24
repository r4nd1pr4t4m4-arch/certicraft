import { create } from 'zustand';
import type { BulkRow, SessionRecord } from '@/src/types/session';
import { storageRepo } from '@/src/lib/storage';
import { createId } from '@/src/lib/utils/id';

const FORBIDDEN_MAP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeMapKey(key: string): boolean {
  return Boolean(key) && !FORBIDDEN_MAP_KEYS.has(key);
}

interface SessionState {
  templateId: string | null;
  mode: 'single' | 'bulk';
  singleValues: Record<string, string>;
  singlePhotoAssets: Record<string, Blob>;
  bulkRows: BulkRow[];
  bulkPhotoMap: Record<string, Blob>;
  bulkPhotoNames: Record<string, string>;
  columnMapping: Record<string, string>;
  previewIndex: number;

  loadSession: (templateId: string) => Promise<void>;
  setMode: (mode: 'single' | 'bulk') => void;
  setSingleValue: (key: string, value: string) => void;
  setSinglePhoto: (key: string, blob: Blob | null) => void;
  setBulkData: (rows: BulkRow[], columnMapping: Record<string, string>) => void;
  addBulkRow: (initialValues?: Record<string, string>) => string;
  updateBulkCell: (rowId: string, variableKey: string, value: string) => void;
  updateBulkCellsBatch: (
    updates: Array<{ rowId: string; variableKey: string; value: string }>
  ) => void;
  deleteBulkRow: (rowId: string) => void;
  addBulkPhotoEntries: (entries: Array<{ filename: string; blob: Blob }>) => void;
  setManualBulkPhoto: (expectedFilename: string, blob: Blob) => void;
  clearBulkPhotos: () => void;
  clearBulkData: () => void;
  setPreviewIndex: (idx: number) => void;
  flushSessionSave: () => Promise<void>;
}

let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;
let sessionLoadSeq = 0;

async function persistSessionSnapshot(s: SessionState): Promise<void> {
  if (!s.templateId) return;
  const record: SessionRecord = {
    templateId: s.templateId,
    mode: s.mode,
    singleValues: s.singleValues,
    singlePhotoAssets: s.singlePhotoAssets,
    bulkRows: s.bulkRows,
    bulkPhotoMap: s.bulkPhotoMap,
    bulkPhotoNames: s.bulkPhotoNames,
    columnMapping: s.columnMapping,
    updatedAt: new Date().toISOString(),
  };
  try {
    await storageRepo.saveSession(record);
  } catch (err) {
    console.warn('Gagal menyimpan sesi data peserta:', err);
  }
}

function scheduleSessionSave(get: () => SessionState) {
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(async () => {
    sessionSaveTimer = null;
    await persistSessionSnapshot(get());
  }, 400);
}

export const useSessionStore = create<SessionState>((set, get) => ({
  templateId: null,
  mode: 'single',
  singleValues: {},
  singlePhotoAssets: {},
  bulkRows: [],
  bulkPhotoMap: {},
  bulkPhotoNames: {},
  columnMapping: {},
  previewIndex: 0,

  loadSession: async (templateId: string) => {
    const seq = ++sessionLoadSeq;
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer);
      sessionSaveTimer = null;
      const prev = get();
      if (prev.templateId && prev.templateId !== templateId) {
        await persistSessionSnapshot(prev);
      }
    }
    const existing = await storageRepo.getSession(templateId);
    if (seq !== sessionLoadSeq) return;

    if (existing) {
      const rawPhotoMap = existing.bulkPhotoMap || {};
      const storedNames = existing.bulkPhotoNames || {};
      const safePhotoMap: Record<string, Blob> = {};
      const hydratedNames: Record<string, string> = {};
      for (const [k, blob] of Object.entries(rawPhotoMap)) {
        if (!isSafeMapKey(k)) continue;
        safePhotoMap[k] = blob;
        hydratedNames[k] = storedNames[k] || k;
      }
      set({
        templateId,
        mode: existing.mode === 'bulk' ? 'bulk' : 'single',
        singleValues: existing.singleValues || {},
        singlePhotoAssets: existing.singlePhotoAssets || {},
        bulkRows: Array.isArray(existing.bulkRows) ? existing.bulkRows : [],
        bulkPhotoMap: safePhotoMap,
        bulkPhotoNames: hydratedNames,
        columnMapping: existing.columnMapping || {},
        previewIndex: 0,
      });
    } else {
      set({
        templateId,
        mode: 'single',
        singleValues: {},
        singlePhotoAssets: {},
        bulkRows: [],
        bulkPhotoMap: {},
        bulkPhotoNames: {},
        columnMapping: {},
        previewIndex: 0,
      });
    }
  },

  setMode: (mode) => {
    set({ mode, previewIndex: 0 });
    scheduleSessionSave(get);
  },

  setSingleValue: (key, value) => {
    if (!isSafeMapKey(key)) return;
    set((s) => ({ singleValues: { ...s.singleValues, [key]: value } }));
    scheduleSessionSave(get);
  },

  setSinglePhoto: (key, blob) => {
    if (!isSafeMapKey(key)) return;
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

  addBulkRow: (initialValues = {}) => {
    const rowId = createId();
    set((s) => {
      const nextRows: BulkRow[] = [...s.bulkRows, { rowId, values: { ...initialValues } }];
      return {
        bulkRows: nextRows,
        previewIndex: nextRows.length - 1,
      };
    });
    scheduleSessionSave(get);
    return rowId;
  },

  updateBulkCell: (rowId, variableKey, value) => {
    if (!isSafeMapKey(variableKey)) return;
    set((s) => ({
      bulkRows: s.bulkRows.map((r) =>
        r.rowId === rowId ? { ...r, values: { ...r.values, [variableKey]: value } } : r
      ),
    }));
    scheduleSessionSave(get);
  },

  updateBulkCellsBatch: (updates) => {
    if (updates.length === 0) return;
    const byRow = new Map<string, Array<{ variableKey: string; value: string }>>();
    for (const u of updates) {
      if (!isSafeMapKey(u.variableKey)) continue;
      let list = byRow.get(u.rowId);
      if (!list) {
        list = [];
        byRow.set(u.rowId, list);
      }
      list.push({ variableKey: u.variableKey, value: u.value });
    }
    if (byRow.size === 0) return;
    set((s) => ({
      bulkRows: s.bulkRows.map((r) => {
        const patches = byRow.get(r.rowId);
        if (!patches) return r;
        const nextValues = { ...r.values };
        for (const p of patches) {
          nextValues[p.variableKey] = p.value;
        }
        return { ...r, values: nextValues };
      }),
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

  addBulkPhotoEntries: (entries) => {
    set((s) => {
      const nextMap = { ...s.bulkPhotoMap };
      const nextNames = { ...s.bulkPhotoNames };
      for (const entry of entries) {
        const cleanName = entry.filename.trim();
        const key = cleanName.toLowerCase();
        if (!isSafeMapKey(key)) continue;
        nextMap[key] = entry.blob;
        nextNames[key] = cleanName;
      }
      return { bulkPhotoMap: nextMap, bulkPhotoNames: nextNames };
    });
    scheduleSessionSave(get);
  },

  setManualBulkPhoto: (expectedFilename, blob) => {
    const cleanName = expectedFilename.trim();
    const key = cleanName.toLowerCase();
    if (!isSafeMapKey(key)) return;
    set((s) => ({
      bulkPhotoMap: {
        ...s.bulkPhotoMap,
        [key]: blob,
      },
      bulkPhotoNames: {
        ...s.bulkPhotoNames,
        [key]: cleanName,
      },
    }));
    scheduleSessionSave(get);
  },

  clearBulkPhotos: () => {
    set({ bulkPhotoMap: {}, bulkPhotoNames: {} });
    scheduleSessionSave(get);
  },

  clearBulkData: () => {
    set({
      bulkRows: [],
      bulkPhotoMap: {},
      bulkPhotoNames: {},
      columnMapping: {},
      previewIndex: 0,
    });
    scheduleSessionSave(get);
  },

  setPreviewIndex: (idx) => {
    const total = get().bulkRows.length;
    if (total === 0 || !Number.isFinite(idx)) {
      set({ previewIndex: 0 });
      return;
    }
    set({ previewIndex: Math.max(0, Math.min(total - 1, Math.floor(idx))) });
  },

  flushSessionSave: async () => {
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer);
      sessionSaveTimer = null;
      await persistSessionSnapshot(get());
    }
  },
}));
