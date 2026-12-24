import { create } from 'zustand';
import { temporal } from 'zundo';
import type {
  CanvasElement,
  PageBackground,
  PaperConfig,
  TemplateRecord,
  VariableConfig,
} from '@/src/types/template';
import { storageRepo } from '@/src/lib/storage';
import { syncTemplateVariables } from '@/src/lib/variables/parser';
import { rescaleElementsProportionally } from '@/src/lib/canvas/coordinate-math';
import { createId } from '@/src/lib/utils/id';

export type EditorTab = 'design' | 'data' | 'export';

export interface CustomGuide {
  id: string;
  axis: 'h' | 'v';
  /** Posisi dalam koordinat logis kanvas (px) */
  pos: number;
}

interface EditorState {
  template: TemplateRecord | null;
  activeTab: EditorTab;
  activePageIndex: number;
  selectedIds: string[];
  zoom: number;
  clipboard: CanvasElement[];
  isSaving: boolean;
  richTextSheetElementId: string | null;
  showSafeMargin: boolean;
  showGrid: boolean;
  showRulers: boolean;
  customGuides: CustomGuide[];
  designPreviewSample: boolean;

  // Actions
  loadTemplate: (id: string, initialTab?: EditorTab) => Promise<TemplateRecord | null>;
  setActiveTab: (tab: EditorTab) => void;
  setActivePageIndex: (idx: number) => void;
  setSelectedIds: (ids: string[]) => void;
  setZoom: (zoom: number) => void;
  setRichTextSheetElementId: (id: string | null) => void;
  toggleSafeMargin: () => void;
  toggleGrid: () => void;
  toggleRulers: () => void;
  addCustomGuide: (axis: 'h' | 'v', pos: number) => void;
  removeCustomGuide: (id: string) => void;
  clearCustomGuides: () => void;
  toggleDesignPreviewSample: () => void;

  // Template mutations (tracked in Zundo Undo/Redo)
  updateTemplateName: (name: string) => void;
  setGoogleSheetUrl: (url: string | undefined) => void;
  updatePaper: (newPaper: PaperConfig) => void;
  addPage: (maxPages?: number) => boolean;
  removePage: (idx: number) => void;
  updatePageBackground: (pageIndex: number, bg: PageBackground, resizePaper?: PaperConfig) => void;
  applyDuplexBackgrounds: (
    page1Bg: PageBackground,
    page2Bg: PageBackground,
    resizePaper?: PaperConfig
  ) => void;

  addElement: (el: CanvasElement) => void;
  updateElement: (id: string, updater: Partial<CanvasElement> | ((el: CanvasElement) => CanvasElement)) => void;
  updateMultipleElements: (updates: Array<{ id: string; patch: Partial<CanvasElement> }>) => void;
  deleteElements: (ids: string[]) => void;
  duplicateElements: (ids: string[]) => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  nudgeSelected: (dx: number, dy: number) => void;
  reorderElement: (id: string, direction: 'up' | 'down' | 'top' | 'bottom') => void;
  alignSelected: (alignment: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom') => void;
  distributeSelected: (axis: 'horizontal' | 'vertical') => boolean;
  groupSelected: () => boolean;
  ungroupSelected: () => boolean;
  restoreTemplateSnapshot: (snapshot: TemplateRecord) => void;

  // History (with persistence & state reconciliation)
  undoTemplate: () => boolean;
  redoTemplate: () => boolean;

  // Variable & Export settings
  updateVariable: (key: string, patch: Partial<VariableConfig>) => void;
  incrementCountersAfterSingleDownload: () => void;
  updateExportSettings: (patch: Partial<TemplateRecord['exportSettings']>) => void;
  persistNow: () => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(getTemplate: () => TemplateRecord | null, setSaving: (v: boolean) => void) {
  if (saveTimer) clearTimeout(saveTimer);
  setSaving(true);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      const tpl = getTemplate();
      if (tpl) {
        await storageRepo.saveTemplate(tpl);
      }
    } catch (err) {
      console.warn('Gagal menyimpan template secara otomatis:', err);
    } finally {
      setSaving(false);
    }
  }, 350);
}

let lastCoalesce: { key: string; at: number } | null = null;
const COALESCE_WINDOW_MS = 550;
let templateLoadSeq = 0;

function serializeTemplateContent(tpl: TemplateRecord): string {
  return JSON.stringify({ ...tpl, updatedAt: '' });
}

export const useEditorStore = create<EditorState>()(
  temporal(
    (set, get) => {
      const mutateTemplate = (
        fn: (tpl: TemplateRecord) => TemplateRecord,
        options?: { coalesceKey?: string }
      ) => {
        const current = get().template;
        if (!current) return;
        const draft = fn(structuredClone(current));
        const syncedVariables = syncTemplateVariables(draft.pages, draft.variables);
        const nextTemplate: TemplateRecord = {
          ...draft,
          variables: syncedVariables,
          updatedAt: new Date().toISOString(),
        };

        // Abaikan mutasi no-op agar tidak mendorong snapshot duplikat ke riwayat Undo
        if (serializeTemplateContent(current) === serializeTemplateContent(nextTemplate)) {
          return;
        }

        const now = Date.now();
        const temporalApi = useEditorStore.temporal.getState();
        const shouldCoalesce = Boolean(
          options?.coalesceKey &&
            lastCoalesce &&
            lastCoalesce.key === options.coalesceKey &&
            now - lastCoalesce.at < COALESCE_WINDOW_MS &&
            temporalApi.pastStates.length > 0
        );

        if (shouldCoalesce) {
          temporalApi.pause();
          try {
            set({ template: nextTemplate });
          } finally {
            temporalApi.resume();
          }
          lastCoalesce = { key: options!.coalesceKey!, at: now };
        } else {
          set({ template: nextTemplate });
          lastCoalesce = options?.coalesceKey ? { key: options.coalesceKey, at: now } : null;
        }

        schedulePersist(() => get().template, (v) => set({ isSaving: v }));
      };

      return {
        template: null,
        activeTab: 'design',
        activePageIndex: 0,
        selectedIds: [],
        zoom: 1,
        clipboard: [],
        isSaving: false,
        richTextSheetElementId: null,
        showSafeMargin: true,
        showGrid: false,
        showRulers: false,
        customGuides: [],
        designPreviewSample: false,

        loadTemplate: async (id: string, initialTab: EditorTab = 'design') => {
          const seq = ++templateLoadSeq;
          // Pastikan perubahan tertunda pada template sebelumnya tersimpan dulu sebelum berpindah
          if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
            const prev = get().template;
            if (prev && prev.id !== id) {
              try {
                await storageRepo.saveTemplate(prev);
              } catch (err) {
                console.warn('Gagal menyimpan template sebelumnya:', err);
              }
            }
            set({ isSaving: false });
          }

          const temporalApi = useEditorStore.temporal.getState();
          lastCoalesce = null;
          temporalApi.pause();
          try {
            const tpl = await storageRepo.getTemplate(id);
            // Abaikan hasil jika ada pemanggilan loadTemplate yang lebih baru
            if (seq !== templateLoadSeq) return null;
            if (!tpl) {
              set({ template: null, isSaving: false });
              temporalApi.clear();
              return null;
            }
            const synced: TemplateRecord = {
              ...tpl,
              variables: syncTemplateVariables(tpl.pages, tpl.variables),
            };
            set({
              template: synced,
              activePageIndex: 0,
              selectedIds: [],
              activeTab: initialTab,
              richTextSheetElementId: null,
              isSaving: false,
            });
            // Clear undo history on template switch
            temporalApi.clear();
            return synced;
          } finally {
            temporalApi.resume();
          }
        },

        setActiveTab: (tab) => set({ activeTab: tab, selectedIds: [], richTextSheetElementId: null }),
        setActivePageIndex: (idx) => {
          const tpl = get().template;
          if (!tpl) return;
          if (idx < 0 || idx >= tpl.pages.length) return;
          set({ activePageIndex: idx, selectedIds: [], richTextSheetElementId: null });
        },
        setSelectedIds: (ids) => set({ selectedIds: ids }),
        setZoom: (zoom) => {
          if (!Number.isFinite(zoom)) return;
          set({ zoom: Math.max(0.25, Math.min(2.5, zoom)) });
        },
        setRichTextSheetElementId: (id) => set({ richTextSheetElementId: id }),
        toggleSafeMargin: () => set((s) => ({ showSafeMargin: !s.showSafeMargin })),
        toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
        toggleRulers: () => set((s) => ({ showRulers: !s.showRulers })),
        addCustomGuide: (axis, pos) =>
          set((s) => ({
            customGuides: [...s.customGuides, { id: createId(), axis, pos: Math.round(pos) }],
          })),
        removeCustomGuide: (id) =>
          set((s) => ({
            customGuides: s.customGuides.filter((g) => g.id !== id),
          })),
        clearCustomGuides: () => set({ customGuides: [] }),
        toggleDesignPreviewSample: () =>
          set((s) => ({ designPreviewSample: !s.designPreviewSample })),

        updateTemplateName: (name) => {
          mutateTemplate((tpl) => ({ ...tpl, name: name.trim() || 'Tanpa Judul' }));
        },

        setGoogleSheetUrl: (url) => {
          mutateTemplate((tpl) => ({
            ...tpl,
            googleSheetUrl: url && url.trim() ? url.trim() : undefined,
          }));
        },

        updatePaper: (newPaper) => {
          mutateTemplate((tpl) => {
            const oldW = tpl.paper.logicalWidth;
            const oldH = tpl.paper.logicalHeight;
            return {
              ...tpl,
              paper: newPaper,
              pages: tpl.pages.map((p) => ({
                ...p,
                elements: rescaleElementsProportionally(
                  p.elements,
                  oldW,
                  oldH,
                  newPaper.logicalWidth,
                  newPaper.logicalHeight
                ),
              })),
            };
          });
        },

        addPage: (maxPages = 2) => {
          const tpl = get().template;
          const safeMax = Math.max(1, Math.min(12, Math.floor(maxPages)));
          if (!tpl || tpl.pages.length >= safeMax) return false;
          const nextIdx = tpl.pages.length;
          mutateTemplate((t) => ({
            ...t,
            pages: [
              ...t.pages,
              {
                id: createId(),
                index: nextIdx,
                background: { type: 'color', hex: '#FFFFFF' },
                elements: [],
              },
            ],
          }));
          set({ activePageIndex: nextIdx, selectedIds: [] });
          return true;
        },

        removePage: (idx) => {
          const tpl = get().template;
          if (!tpl || tpl.pages.length <= 1 || idx <= 0 || idx >= tpl.pages.length) return;
          mutateTemplate((t) => {
            const remaining = t.pages
              .filter((_, i) => i !== idx)
              .map((p, i) => ({ ...p, index: i }));
            return { ...t, pages: remaining };
          });
          const currActive = get().activePageIndex;
          const nextLen = tpl.pages.length - 1;
          set({
            activePageIndex: Math.min(currActive, nextLen - 1),
            selectedIds: [],
          });
        },

        updatePageBackground: (pageIndex, bg, resizePaper) => {
          mutateTemplate((tpl) => {
            let nextPaper = tpl.paper;
            let nextPages = tpl.pages;
            if (resizePaper) {
              const oldW = tpl.paper.logicalWidth;
              const oldH = tpl.paper.logicalHeight;
              nextPaper = resizePaper;
              nextPages = tpl.pages.map((p) => ({
                ...p,
                elements: rescaleElementsProportionally(
                  p.elements,
                  oldW,
                  oldH,
                  resizePaper.logicalWidth,
                  resizePaper.logicalHeight
                ),
              }));
            }
            return {
              ...tpl,
              paper: nextPaper,
              pages: nextPages.map((p) =>
                p.index === pageIndex ? { ...p, background: bg } : p
              ),
            };
          });
        },

        applyDuplexBackgrounds: (page1Bg, page2Bg, resizePaper) => {
          mutateTemplate((tpl) => {
            let nextPaper = tpl.paper;
            let basePages = tpl.pages;
            if (resizePaper) {
              const oldW = tpl.paper.logicalWidth;
              const oldH = tpl.paper.logicalHeight;
              nextPaper = resizePaper;
              basePages = tpl.pages.map((p) => ({
                ...p,
                elements: rescaleElementsProportionally(
                  p.elements,
                  oldW,
                  oldH,
                  resizePaper.logicalWidth,
                  resizePaper.logicalHeight
                ),
              }));
            }

            const page1 = { ...basePages[0], background: page1Bg };
            const page2 =
              basePages.length >= 2
                ? { ...basePages[1], background: page2Bg }
                : {
                    id: createId(),
                    index: 1 as const,
                    background: page2Bg,
                    elements: [],
                  };

            const restPages = basePages.slice(2).map((p, i) => ({ ...p, index: i + 2 }));

            return {
              ...tpl,
              paper: nextPaper,
              pages: [page1, page2, ...restPages],
            };
          });
        },

        addElement: (el) => {
          const pageIdx = get().activePageIndex;
          mutateTemplate((tpl) => ({
            ...tpl,
            pages: tpl.pages.map((p) =>
              p.index === pageIdx ? { ...p, elements: [...p.elements, el] } : p
            ),
          }));
          set({ selectedIds: [el.id] });
        },

        updateElement: (id, updater) => {
          const pageIdx = get().activePageIndex;
          const coalesceKey =
            typeof updater === 'function'
              ? undefined
              : `el:${pageIdx}:${id}:${Object.keys(updater).sort().join(',')}`;
          mutateTemplate(
            (tpl) => ({
              ...tpl,
              pages: tpl.pages.map((p) =>
                p.index === pageIdx
                  ? {
                      ...p,
                      elements: p.elements.map((el) => {
                        if (el.id !== id) return el;
                        return typeof updater === 'function'
                          ? updater(el)
                          : ({ ...el, ...updater } as CanvasElement);
                      }),
                    }
                  : p
              ),
            }),
            { coalesceKey }
          );
        },

        updateMultipleElements: (updates) => {
          if (updates.length === 0) return;
          const pageIdx = get().activePageIndex;
          const map = new Map(updates.map((u) => [u.id, u.patch]));
          mutateTemplate((tpl) => ({
            ...tpl,
            pages: tpl.pages.map((p) =>
              p.index === pageIdx
                ? {
                    ...p,
                    elements: p.elements.map((el) => {
                      const patch = map.get(el.id);
                      return patch ? ({ ...el, ...patch } as CanvasElement) : el;
                    }),
                  }
                : p
            ),
          }));
        },

        deleteElements: (ids) => {
          if (ids.length === 0) return;
          const idSet = new Set(ids);
          const pageIdx = get().activePageIndex;
          mutateTemplate((tpl) => ({
            ...tpl,
            pages: tpl.pages.map((p) =>
              p.index === pageIdx
                ? { ...p, elements: p.elements.filter((el) => !idSet.has(el.id)) }
                : p
            ),
          }));
          set({ selectedIds: [], richTextSheetElementId: null });
        },

        duplicateElements: (ids) => {
          const tpl = get().template;
          if (!tpl || ids.length === 0) return;
          const page = tpl.pages[get().activePageIndex];
          if (!page) return;
          const idSet = new Set(ids);
          const clones: CanvasElement[] = page.elements
            .filter((el) => idSet.has(el.id))
            .map((el) => ({
              ...structuredClone(el),
              id: createId(),
              name: `${el.name} (Salinan)`,
              x: Math.min(tpl.paper.logicalWidth - 40, el.x + 24),
              y: Math.min(tpl.paper.logicalHeight - 40, el.y + 24),
              locked: false,
            }));

          if (clones.length === 0) return;
          const pageIdx = get().activePageIndex;
          mutateTemplate((t) => ({
            ...t,
            pages: t.pages.map((p) =>
              p.index === pageIdx ? { ...p, elements: [...p.elements, ...clones] } : p
            ),
          }));
          set({ selectedIds: clones.map((c) => c.id) });
        },

        copySelected: () => {
          const tpl = get().template;
          if (!tpl) return;
          const page = tpl.pages[get().activePageIndex];
          if (!page) return;
          const idSet = new Set(get().selectedIds);
          const copied = page.elements.filter((el) => idSet.has(el.id)).map((el) => structuredClone(el));
          if (copied.length > 0) set({ clipboard: copied });
        },

        pasteClipboard: () => {
          const { clipboard, template, activePageIndex } = get();
          if (!template || clipboard.length === 0) return;
          const pasted = clipboard.map((el) => ({
            ...structuredClone(el),
            id: createId(),
            x: Math.min(template.paper.logicalWidth - 40, el.x + 28),
            y: Math.min(template.paper.logicalHeight - 40, el.y + 28),
            locked: false,
          }));
          mutateTemplate((t) => ({
            ...t,
            pages: t.pages.map((p) =>
              p.index === activePageIndex ? { ...p, elements: [...p.elements, ...pasted] } : p
            ),
          }));
          set({ selectedIds: pasted.map((p) => p.id) });
        },

        nudgeSelected: (dx, dy) => {
          const { template, activePageIndex, selectedIds } = get();
          if (!template || selectedIds.length === 0) return;
          const page = template.pages[activePageIndex];
          if (!page) return;
          const idSet = new Set(selectedIds);
          mutateTemplate(
            (t) => ({
              ...t,
              pages: t.pages.map((p) =>
                p.index === activePageIndex
                  ? {
                      ...p,
                      elements: p.elements.map((el) =>
                        idSet.has(el.id) && !el.locked
                          ? { ...el, x: Math.round(el.x + dx), y: Math.round(el.y + dy) }
                          : el
                      ),
                    }
                  : p
              ),
            }),
            { coalesceKey: `nudge:${activePageIndex}:${[...selectedIds].sort().join(',')}` }
          );
        },

        reorderElement: (id, direction) => {
          const pageIdx = get().activePageIndex;
          mutateTemplate((t) => ({
            ...t,
            pages: t.pages.map((p) => {
              if (p.index !== pageIdx) return p;
              const arr = [...p.elements];
              const idx = arr.findIndex((e) => e.id === id);
              if (idx === -1) return p;
              const [item] = arr.splice(idx, 1);
              if (direction === 'up') arr.splice(Math.min(arr.length, idx + 1), 0, item);
              else if (direction === 'down') arr.splice(Math.max(0, idx - 1), 0, item);
              else if (direction === 'top') arr.push(item);
              else if (direction === 'bottom') arr.unshift(item);
              return { ...p, elements: arr };
            }),
          }));
        },

        alignSelected: (alignment) => {
          const { template, activePageIndex, selectedIds } = get();
          if (!template || selectedIds.length === 0) return;
          const page = template.pages[activePageIndex];
          if (!page) return;
          const idSet = new Set(selectedIds);
          const targets = page.elements.filter((e) => idSet.has(e.id) && !e.locked);
          if (targets.length === 0) return;

          // Jika 1 elemen: sejajarkan terhadap kanvas. Jika >1: sejajarkan terhadap bounding box seleksi.
          const refLeft =
            targets.length === 1 ? 0 : Math.min(...targets.map((e) => e.x));
          const refRight =
            targets.length === 1
              ? template.paper.logicalWidth
              : Math.max(...targets.map((e) => e.x + e.width));
          const refTop =
            targets.length === 1 ? 0 : Math.min(...targets.map((e) => e.y));
          const refBottom =
            targets.length === 1
              ? template.paper.logicalHeight
              : Math.max(...targets.map((e) => e.y + e.height));
          const refCenterX = (refLeft + refRight) / 2;
          const refCenterY = (refTop + refBottom) / 2;

          const updates = targets.map((el) => {
            let x = el.x;
            let y = el.y;
            if (alignment === 'left') x = Math.round(refLeft);
            if (alignment === 'center-h') x = Math.round(refCenterX - el.width / 2);
            if (alignment === 'right') x = Math.round(refRight - el.width);
            if (alignment === 'top') y = Math.round(refTop);
            if (alignment === 'center-v') y = Math.round(refCenterY - el.height / 2);
            if (alignment === 'bottom') y = Math.round(refBottom - el.height);
            return { id: el.id, patch: { x, y } };
          });

          get().updateMultipleElements(updates);
        },

        distributeSelected: (axis) => {
          const { template, activePageIndex, selectedIds } = get();
          if (!template || selectedIds.length < 3) return false;
          const page = template.pages[activePageIndex];
          if (!page) return false;
          const idSet = new Set(selectedIds);
          const targets = page.elements.filter((e) => idSet.has(e.id) && !e.locked);
          if (targets.length < 3) return false;

          if (axis === 'horizontal') {
            const sorted = [...targets].sort((a, b) => a.x - b.x);
            const first = sorted[0];
            const last = sorted[sorted.length - 1];
            const totalSpan = last.x + last.width - first.x;
            const totalItemWidths = sorted.reduce((acc, el) => acc + el.width, 0);
            const gap = (totalSpan - totalItemWidths) / (sorted.length - 1);

            let cursorX = first.x;
            const updates = sorted.map((el, idx) => {
              if (idx === 0) {
                cursorX = first.x + first.width + gap;
                return { id: el.id, patch: { x: el.x } };
              }
              if (idx === sorted.length - 1) {
                return { id: el.id, patch: { x: el.x } };
              }
              const nextX = Math.round(cursorX);
              cursorX += el.width + gap;
              return { id: el.id, patch: { x: nextX } };
            });
            get().updateMultipleElements(updates);
            return true;
          }

          const sorted = [...targets].sort((a, b) => a.y - b.y);
          const first = sorted[0];
          const last = sorted[sorted.length - 1];
          const totalSpan = last.y + last.height - first.y;
          const totalItemHeights = sorted.reduce((acc, el) => acc + el.height, 0);
          const gap = (totalSpan - totalItemHeights) / (sorted.length - 1);

          let cursorY = first.y;
          const updates = sorted.map((el, idx) => {
            if (idx === 0) {
              cursorY = first.y + first.height + gap;
              return { id: el.id, patch: { y: el.y } };
            }
            if (idx === sorted.length - 1) {
              return { id: el.id, patch: { y: el.y } };
            }
            const nextY = Math.round(cursorY);
            cursorY += el.height + gap;
            return { id: el.id, patch: { y: nextY } };
          });
          get().updateMultipleElements(updates);
          return true;
        },

        groupSelected: () => {
          const { template, activePageIndex, selectedIds } = get();
          if (!template || selectedIds.length < 2) return false;
          const page = template.pages[activePageIndex];
          if (!page) return false;
          const idSet = new Set(selectedIds);
          const targets = page.elements.filter((e) => idSet.has(e.id) && !e.locked);
          if (targets.length < 2) return false;
          const newGroupId = `grp_${createId()}`;
          get().updateMultipleElements(
            targets.map((e) => ({ id: e.id, patch: { groupId: newGroupId } }))
          );
          return true;
        },

        ungroupSelected: () => {
          const { template, activePageIndex, selectedIds } = get();
          if (!template || selectedIds.length === 0) return false;
          const page = template.pages[activePageIndex];
          if (!page) return false;
          const idSet = new Set(selectedIds);
          const groupIds = new Set<string>();
          page.elements.forEach((e) => {
            if (idSet.has(e.id) && e.groupId) groupIds.add(e.groupId);
          });
          if (groupIds.size === 0) return false;
          const updates = page.elements
            .filter((e) => e.groupId && groupIds.has(e.groupId))
            .map((e) => ({ id: e.id, patch: { groupId: undefined } }));
          if (updates.length === 0) return false;
          get().updateMultipleElements(updates);
          return true;
        },

        restoreTemplateSnapshot: (snapshot) => {
          if (
            !snapshot ||
            typeof snapshot !== 'object' ||
            !snapshot.paper ||
            typeof snapshot.paper.logicalWidth !== 'number' ||
            typeof snapshot.paper.logicalHeight !== 'number' ||
            !Array.isArray(snapshot.pages) ||
            snapshot.pages.length === 0
          ) {
            return;
          }
          mutateTemplate((tpl) => {
            const cloned = structuredClone(snapshot);
            const normalizedPages = cloned.pages
              .filter((p) => p && Array.isArray(p.elements) && p.background)
              .map((p, idx) => ({ ...p, index: idx }));
            if (normalizedPages.length === 0) return tpl;
            return {
              ...tpl,
              paper: cloned.paper,
              pages: normalizedPages,
              variables: cloned.variables && typeof cloned.variables === 'object' ? cloned.variables : tpl.variables,
              exportSettings:
                cloned.exportSettings && typeof cloned.exportSettings === 'object'
                  ? cloned.exportSettings
                  : tpl.exportSettings,
            };
          });
          set({ activePageIndex: 0, selectedIds: [], richTextSheetElementId: null });
        },

        undoTemplate: () => {
          const temporalState = useEditorStore.temporal.getState();
          if (temporalState.pastStates.length === 0) return false;
          lastCoalesce = null;
          temporalState.undo();
          const st = get();
          const tpl = st.template;
          if (!tpl) return true;
          const nextPageIdx = Math.min(st.activePageIndex, Math.max(0, tpl.pages.length - 1));
          const pageElements = tpl.pages[nextPageIdx]?.elements ?? [];
          const validIds = new Set(pageElements.map((e) => e.id));
          set({
            activePageIndex: nextPageIdx,
            selectedIds: st.selectedIds.filter((id) => validIds.has(id)),
            richTextSheetElementId:
              st.richTextSheetElementId && validIds.has(st.richTextSheetElementId)
                ? st.richTextSheetElementId
                : null,
          });
          schedulePersist(() => get().template, (v) => set({ isSaving: v }));
          return true;
        },

        redoTemplate: () => {
          const temporalState = useEditorStore.temporal.getState();
          if (temporalState.futureStates.length === 0) return false;
          lastCoalesce = null;
          temporalState.redo();
          const st = get();
          const tpl = st.template;
          if (!tpl) return true;
          const nextPageIdx = Math.min(st.activePageIndex, Math.max(0, tpl.pages.length - 1));
          const pageElements = tpl.pages[nextPageIdx]?.elements ?? [];
          const validIds = new Set(pageElements.map((e) => e.id));
          set({
            activePageIndex: nextPageIdx,
            selectedIds: st.selectedIds.filter((id) => validIds.has(id)),
            richTextSheetElementId:
              st.richTextSheetElementId && validIds.has(st.richTextSheetElementId)
                ? st.richTextSheetElementId
                : null,
          });
          schedulePersist(() => get().template, (v) => set({ isSaving: v }));
          return true;
        },

        updateVariable: (key, patch) => {
          mutateTemplate((tpl) => {
            const current = tpl.variables[key];
            if (!current) return tpl;
            return {
              ...tpl,
              variables: {
                ...tpl.variables,
                [key]: { ...current, ...patch },
              },
            };
          });
        },

        incrementCountersAfterSingleDownload: () => {
          mutateTemplate((tpl) => {
            const nextVars = { ...tpl.variables };
            let changed = false;
            for (const [k, v] of Object.entries(nextVars)) {
              if (v.type === 'counter' && v.counterConfig) {
                nextVars[k] = {
                  ...v,
                  counterConfig: {
                    ...v.counterConfig,
                    currentNumber: v.counterConfig.currentNumber + 1,
                  },
                };
                changed = true;
              }
            }
            return changed ? { ...tpl, variables: nextVars } : tpl;
          });
        },

        updateExportSettings: (patch) => {
          mutateTemplate((tpl) => ({
            ...tpl,
            exportSettings: { ...tpl.exportSettings, ...patch },
          }));
        },

        persistNow: async () => {
          if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
          }
          const tpl = get().template;
          if (tpl) {
            set({ isSaving: true });
            try {
              await storageRepo.saveTemplate(tpl);
            } catch (err) {
              console.warn('Gagal menyimpan template:', err);
            } finally {
              set({ isSaving: false });
            }
          }
        },
      };
    },
    {
      limit: 50,
      partialize: (state) => ({ template: state.template }),
      equality: (pastState, currentState) => pastState.template === currentState.template,
    }
  )
);
