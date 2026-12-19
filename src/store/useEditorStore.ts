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
  loadTemplate: (id: string) => Promise<TemplateRecord | null>;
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
  updatePaper: (newPaper: PaperConfig) => void;
  addPage: (maxPages?: number) => boolean;
  removePage: (idx: number) => void;
  duplicatePage: (idx: number, maxPages?: number) => boolean;
  addSecondPage: () => void;
  removeSecondPage: () => void;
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
  groupSelected: () => boolean;
  ungroupSelected: () => boolean;

  // History (with persistence & state reconciliation)
  undoTemplate: () => void;
  redoTemplate: () => void;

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

export const useEditorStore = create<EditorState>()(
  temporal(
    (set, get) => {
      const mutateTemplate = (fn: (tpl: TemplateRecord) => TemplateRecord) => {
        const current = get().template;
        if (!current) return;
        const draft = fn(structuredClone(current));
        const syncedVariables = syncTemplateVariables(draft.pages, draft.variables);
        const nextTemplate: TemplateRecord = {
          ...draft,
          variables: syncedVariables,
          updatedAt: new Date().toISOString(),
        };
        set({ template: nextTemplate });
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

        loadTemplate: async (id: string) => {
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

          const tpl = await storageRepo.getTemplate(id);
          if (!tpl) {
            set({ template: null, isSaving: false });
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
            activeTab: 'design',
            richTextSheetElementId: null,
            isSaving: false,
          });
          // Clear undo history on template switch
          useEditorStore.temporal.getState().clear();
          return synced;
        },

        setActiveTab: (tab) => set({ activeTab: tab, selectedIds: [], richTextSheetElementId: null }),
        setActivePageIndex: (idx) => {
          const tpl = get().template;
          if (!tpl) return;
          if (idx < 0 || idx >= tpl.pages.length) return;
          set({ activePageIndex: idx, selectedIds: [], richTextSheetElementId: null });
        },
        setSelectedIds: (ids) => set({ selectedIds: ids }),
        setZoom: (zoom) => set({ zoom: Math.max(0.25, Math.min(2.5, zoom)) }),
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
          if (!tpl || tpl.pages.length >= maxPages) return false;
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

        duplicatePage: (idx, maxPages = 12) => {
          const tpl = get().template;
          if (!tpl || tpl.pages.length >= maxPages || idx < 0 || idx >= tpl.pages.length) {
            return false;
          }
          const src = tpl.pages[idx];
          const nextIdx = tpl.pages.length;
          const clonedElements = src.elements.map((el) => ({
            ...structuredClone(el),
            id: createId(),
          }));
          mutateTemplate((t) => ({
            ...t,
            pages: [
              ...t.pages,
              {
                id: createId(),
                index: nextIdx,
                background: structuredClone(src.background),
                elements: clonedElements,
              },
            ],
          }));
          set({ activePageIndex: nextIdx, selectedIds: [] });
          return true;
        },

        addSecondPage: () => {
          get().addPage(2);
        },

        removeSecondPage: () => {
          get().removePage(1);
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
          mutateTemplate((tpl) => ({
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
          }));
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
          mutateTemplate((t) => ({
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
          }));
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

        undoTemplate: () => {
          const temporalState = useEditorStore.temporal.getState();
          if (temporalState.pastStates.length === 0) return;
          temporalState.undo();
          const st = get();
          const tpl = st.template;
          if (!tpl) return;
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
        },

        redoTemplate: () => {
          const temporalState = useEditorStore.temporal.getState();
          if (temporalState.futureStates.length === 0) return;
          temporalState.redo();
          const st = get();
          const tpl = st.template;
          if (!tpl) return;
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
    }
  )
);
