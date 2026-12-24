import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, ActiveSelection, Line, FabricObject } from 'fabric';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Plus,
  Trash2,
  Lock,
  Unlock,
  Grid3X3,
  Scan,
  Eye,
  PencilLine,
  Copy,
  Move,
  Ruler,
  Group,
  Ungroup,
  Crown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { TemplateRecord } from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { storageRepo } from '@/src/lib/storage';
import { renderPageToFabricCanvas } from '@/src/lib/canvas/fabric-compiler';
import { ensureFontsLoaded } from '@/src/lib/fonts/curated-fonts';
import { hydrateAllCustomFonts } from '@/src/lib/fonts/font-registry';
import { collectTemplateFontFamilies } from '@/src/lib/export/render-pipeline';
import { resolveCertificateValues } from '@/src/lib/variables/parser';
import { MobileDPad } from './MobileDPad';

interface SnapGuide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Menghasilkan contoh data realistis (termasuk nama panjang untuk uji Auto-Shrink)
 * saat toggle "Contoh Data" diaktifkan di Tab Desain.
 */
function buildStressTestSampleValues(template: TemplateRecord): Record<string, string> {
  const sample: Record<string, string> = {};
  for (const v of Object.values(template.variables)) {
    if (v.scope === 'global' || v.type === 'image') continue;
    if (v.type === 'counter') continue; // Biarkan counter terformat otomatis
    if (v.type === 'date') {
      sample[v.key] = '2026-12-18';
    } else if (v.key.includes('nama')) {
      sample[v.key] = 'Prof. Dr. Ir. Muhammad Fathurrahman Al-Qadri, S.T., M.Eng.';
    } else if (v.key.includes('peran')) {
      sample[v.key] = 'Peserta Terbaik & Pembicara Tamu';
    } else if (v.key.includes('predikat')) {
      sample[v.key] = 'Sangat Memuaskan (Cum Laude)';
    } else if (v.key.includes('nilai')) {
      sample[v.key] = '96 / A';
    } else {
      sample[v.key] = `Contoh ${v.displayLabel}`;
    }
  }
  return sample;
}

export function CanvasViewport() {
  const template = useEditorStore((s) => s.template);
  const activePageIndex = useEditorStore((s) => s.activePageIndex);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const zoom = useEditorStore((s) => s.zoom);
  const showSafeMargin = useEditorStore((s) => s.showSafeMargin);
  const showGrid = useEditorStore((s) => s.showGrid);
  const showRulers = useEditorStore((s) => s.showRulers);
  const customGuides = useEditorStore((s) => s.customGuides);
  const designPreviewSample = useEditorStore((s) => s.designPreviewSample);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const setActivePageIndex = useEditorStore((s) => s.setActivePageIndex);
  const addPage = useEditorStore((s) => s.addPage);
  const removePage = useEditorStore((s) => s.removePage);
  const updateElement = useEditorStore((s) => s.updateElement);
  const updateMultipleElements = useEditorStore((s) => s.updateMultipleElements);
  const setRichTextSheetElementId = useEditorStore((s) => s.setRichTextSheetElementId);
  const deleteElements = useEditorStore((s) => s.deleteElements);
  const duplicateElements = useEditorStore((s) => s.duplicateElements);
  const copySelected = useEditorStore((s) => s.copySelected);
  const pasteClipboard = useEditorStore((s) => s.pasteClipboard);
  const nudgeSelected = useEditorStore((s) => s.nudgeSelected);
  const groupSelected = useEditorStore((s) => s.groupSelected);
  const ungroupSelected = useEditorStore((s) => s.ungroupSelected);
  const toggleSafeMargin = useEditorStore((s) => s.toggleSafeMargin);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const toggleRulers = useEditorStore((s) => s.toggleRulers);
  const addCustomGuide = useEditorStore((s) => s.addCustomGuide);
  const removeCustomGuide = useEditorStore((s) => s.removeCustomGuide);
  const clearCustomGuides = useEditorStore((s) => s.clearCustomGuides);
  const toggleDesignPreviewSample = useEditorStore((s) => s.toggleDesignPreviewSample);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const toast = useUiStore((s) => s.toast);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  const fabricRef = useRef<Canvas | null>(null);
  const isSyncingRef = useRef(false);
  const renderTokenRef = useRef(0);
  const snapLinesRef = useRef<Line[]>([]);

  // Touch gesture refs (Pinch-to-Zoom + Two-Finger Pan + Double-Tap Reset)
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const panMidRef = useRef<{ x: number; y: number } | null>(null);
  const lastBackdropTapRef = useRef<number>(0);

  const [fitZoom, setFitZoom] = useState(0.75);
  const [showMobileDPad, setShowMobileDPad] = useState(false);

  // Horizontal scroll controls for the bottom canvas bar (arrows + mouse wheel + click-and-drag)
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const activePageBtnRef = useRef<HTMLButtonElement>(null);
  const suppressNextBarClickRef = useRef(false);
  const bottomBarDragCleanupRef = useRef<(() => void) | null>(null);
  const [canScrollBarLeft, setCanScrollBarLeft] = useState(false);
  const [canScrollBarRight, setCanScrollBarRight] = useState(false);
  const [isDraggingBottomBar, setIsDraggingBottomBar] = useState(false);

  useEffect(() => {
    return () => {
      bottomBarDragCleanupRef.current?.();
      bottomBarDragCleanupRef.current = null;
    };
  }, []);

  const updateBottomBarScrollState = useCallback(() => {
    const el = bottomBarRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollBarLeft(el.scrollLeft > 2);
    setCanScrollBarRight(maxScroll - el.scrollLeft > 2);
  }, []);

  useEffect(() => {
    const el = bottomBarRef.current;
    if (!el) return;

    updateBottomBarScrollState();

    const onScroll = () => updateBottomBarScrollState();
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
        updateBottomBarScrollState();
      }
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => updateBottomBarScrollState());
    ro.observe(el);

    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
    };
  }, [template?.id, updateBottomBarScrollState]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => updateBottomBarScrollState());
    return () => cancelAnimationFrame(raf);
  }, [
    template?.pages.length,
    selectedIds.length,
    activePageIndex,
    designPreviewSample,
    updateBottomBarScrollState,
  ]);

  useEffect(() => {
    activePageBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
  }, [activePageIndex, template?.pages.length]);

  const scrollBottomBarBy = (direction: -1 | 1) => {
    const el = bottomBarRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.45));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const handleBottomBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = bottomBarRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;

    const startX = e.clientX;
    const startScrollLeft = el.scrollLeft;
    let dragged = false;

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!dragged && Math.abs(dx) > 5) {
        dragged = true;
        setIsDraggingBottomBar(true);
      }
      if (dragged) {
        el.scrollLeft = startScrollLeft - dx;
        updateBottomBarScrollState();
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (bottomBarDragCleanupRef.current === cleanup) {
        bottomBarDragCleanupRef.current = null;
      }
      if (dragged) {
        suppressNextBarClickRef.current = true;
        window.setTimeout(() => {
          suppressNextBarClickRef.current = false;
        }, 0);
      }
      setIsDraggingBottomBar(false);
    };

    bottomBarDragCleanupRef.current?.();
    bottomBarDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const handleBottomBarClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextBarClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextBarClickRef.current = false;
    }
  };

  const computeFitZoom = () => {
    if (!containerRef.current || !template) return 0.7;
    const rect = containerRef.current.getBoundingClientRect();
    const padX = window.innerWidth < 1024 ? 24 : 72;
    const padY = window.innerWidth < 1024 ? 36 : 84;
    const availW = Math.max(180, rect.width - padX);
    const availH = Math.max(180, rect.height - padY);
    const ratio = Math.min(
      availW / template.paper.logicalWidth,
      availH / template.paper.logicalHeight,
      1.15
    );
    return Math.max(0.22, Number(ratio.toFixed(2)));
  };

  useEffect(() => {
    const initialZoom = computeFitZoom();
    setFitZoom(initialZoom);
    setZoom(initialZoom);

    const handleResize = () => {
      setFitZoom(computeFitZoom());
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    const ro =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => handleResize())
        : null;
    if (ro && containerRef.current) {
      ro.observe(containerRef.current);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?.id, template?.paper.logicalWidth, template?.paper.logicalHeight]);

  // Reset D-pad drawer when selection clears
  useEffect(() => {
    if (selectedIds.length === 0) {
      setShowMobileDPad(false);
    }
  }, [selectedIds.length]);

  // Keyboard shortcuts desktop (Ctrl+Z/Y, Ctrl+C/V, Ctrl+D, Delete, Panah)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      // Abaikan pintasan kanvas jika ada dialog/modal atau editor teks kaya terbuka
      if (
        useEditorStore.getState().richTextSheetElementId ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteClipboard();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateElements(useEditorStore.getState().selectedIds);
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && !e.shiftKey) {
        e.preventDefault();
        if (useEditorStore.getState().groupSelected()) {
          toast('Elemen digabungkan menjadi grup (Ctrl+G).', 'info');
        }
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (useEditorStore.getState().ungroupSelected()) {
          toast('Grup elemen dipisahkan (Ctrl+Shift+G).', 'info');
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const ids = useEditorStore.getState().selectedIds;
        if (ids.length > 0) {
          e.preventDefault();
          deleteElements(ids);
        }
        return;
      }

      const step = e.shiftKey ? 5 : 1;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeSelected(-step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeSelected(step, 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeSelected(0, -step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeSelected(0, step);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [copySelected, deleteElements, duplicateElements, nudgeSelected, pasteClipboard, toast]);

  // Inisialisasi Fabric.js Canvas
  useEffect(() => {
    if (!canvasElRef.current || !template) return;

    const canvas = new Canvas(canvasElRef.current, {
      width: template.paper.logicalWidth,
      height: template.paper.logicalHeight,
      preserveObjectStacking: true,
      selection: true,
      selectionColor: 'rgba(79, 70, 229, 0.12)',
      selectionBorderColor: '#4F46E5',
      selectionLineWidth: 1.5,
    });
    fabricRef.current = canvas;

    const clearSnapLines = () => {
      snapLinesRef.current.forEach((l) => canvas.remove(l));
      snapLinesRef.current = [];
    };

    const drawSnapLines = (guides: SnapGuide[]) => {
      clearSnapLines();
      guides.forEach((g) => {
        const line = new Line([g.x1, g.y1, g.x2, g.y2], {
          stroke: '#4F46E5',
          strokeWidth: 1.2,
          strokeDashArray: [4, 4],
          selectable: false,
          evented: false,
          excludeFromExport: true,
        });
        snapLinesRef.current.push(line);
        canvas.add(line);
      });
    };

    // Snap magnetik presisi: ke tengah kanvas, margin aman 10mm, DAN tepi/tengah elemen saudara
    canvas.on('object:moving', (ev) => {
      const obj = ev.target;
      if (!obj) return;
      const st = useEditorStore.getState();
      if (!st.template) return;

      const W = st.template.paper.logicalWidth;
      const H = st.template.paper.logicalHeight;
      const marginPx = Math.round((10 / st.template.paper.widthMm) * W);
      const threshold = 6;

      const bw = obj.getScaledWidth();
      const bh = obj.getScaledHeight();
      const left = obj.left ?? 0;
      const top = obj.top ?? 0;
      const right = left + bw;
      const bottom = top + bh;
      const centerX = left + bw / 2;
      const centerY = top + bh / 2;

      const movingId = (obj as FabricObject & { data?: { elementId?: string } }).data?.elementId;
      const excludedIds = new Set<string>(st.selectedIds);
      if (movingId) excludedIds.add(movingId);
      const page = st.template.pages[st.activePageIndex];
      const siblings = (page?.elements ?? []).filter(
        (el) => el.visible && !excludedIds.has(el.id)
      );

      // Kumpulkan kandidat snap X dan Y (termasuk Custom Guides dari Penggaris)
      const xTargets: number[] = [W / 2, marginPx, W - marginPx];
      const yTargets: number[] = [H / 2, marginPx, H - marginPx];

      for (const g of st.customGuides) {
        if (g.axis === 'v') xTargets.push(g.pos);
        else yTargets.push(g.pos);
      }

      for (const s of siblings) {
        xTargets.push(s.x, s.x + s.width / 2, s.x + s.width);
        yTargets.push(s.y, s.y + s.height / 2, s.y + s.height);
      }

      const guides: SnapGuide[] = [];
      let bestDx = threshold + 1;
      let snapXVal = left;
      let snapXGuide: number | null = null;

      for (const tx of xTargets) {
        const checks = [
          { diff: Math.abs(left - tx), nextLeft: tx },
          { diff: Math.abs(centerX - tx), nextLeft: tx - bw / 2 },
          { diff: Math.abs(right - tx), nextLeft: tx - bw },
        ];
        for (const ch of checks) {
          if (ch.diff < bestDx) {
            bestDx = ch.diff;
            snapXVal = ch.nextLeft;
            snapXGuide = tx;
          }
        }
      }

      let bestDy = threshold + 1;
      let snapYVal = top;
      let snapYGuide: number | null = null;

      for (const ty of yTargets) {
        const checks = [
          { diff: Math.abs(top - ty), nextTop: ty },
          { diff: Math.abs(centerY - ty), nextTop: ty - bh / 2 },
          { diff: Math.abs(bottom - ty), nextTop: ty - bh },
        ];
        for (const ch of checks) {
          if (ch.diff < bestDy) {
            bestDy = ch.diff;
            snapYVal = ch.nextTop;
            snapYGuide = ty;
          }
        }
      }

      if (snapXGuide !== null) {
        guides.push({ x1: snapXGuide, y1: 0, x2: snapXGuide, y2: H });
      }
      if (snapYGuide !== null) {
        guides.push({ x1: 0, y1: snapYGuide, x2: W, y2: snapYGuide });
      }

      obj.set({ left: snapXVal, top: snapYVal });
      drawSnapLines(guides);
    });

    const syncSelection = () => {
      if (isSyncingRef.current) return;
      const activeObjs = canvas.getActiveObjects();
      const rawIds = activeObjs
        .map((o) => (o as FabricObject & { data?: { elementId?: string } }).data?.elementId)
        .filter((id): id is string => Boolean(id));

      // Perluas seleksi secara otomatis ke seluruh anggota groupId yang sama
      const st = useEditorStore.getState();
      const currPage = st.template?.pages[st.activePageIndex];
      if (currPage && rawIds.length > 0) {
        const groupIds = new Set<string>();
        currPage.elements.forEach((el) => {
          if (rawIds.includes(el.id) && el.groupId) groupIds.add(el.groupId);
        });
        if (groupIds.size > 0) {
          const expanded = new Set<string>(rawIds);
          currPage.elements.forEach((el) => {
            if (el.groupId && groupIds.has(el.groupId) && !el.locked && el.visible) {
              expanded.add(el.id);
            }
          });
          setSelectedIds(Array.from(expanded));
          return;
        }
      }

      setSelectedIds(rawIds);
    };

    canvas.on('selection:created', syncSelection);
    canvas.on('selection:updated', syncSelection);
    canvas.on('selection:cleared', () => {
      if (!isSyncingRef.current) setSelectedIds([]);
    });

    canvas.on('object:modified', (ev) => {
      clearSnapLines();
      if (isSyncingRef.current) return;
      const target = ev.target;
      if (!target) return;

      const st = useEditorStore.getState();
      const page = st.template?.pages[st.activePageIndex];
      if (!page) return;

      if (target instanceof ActiveSelection) {
        const objs = target.getObjects();
        const updates: Array<{ id: string; patch: { x: number; y: number } }> = [];
        objs.forEach((o) => {
          const elId = (o as FabricObject & { data?: { elementId?: string } }).data?.elementId;
          if (!elId) return;
          o.setCoords();
          const tl = o.getCoords()[0];
          updates.push({
            id: elId,
            patch: {
              x: Math.round(tl.x),
              y: Math.round(tl.y),
            },
          });
        });
        if (updates.length > 0) updateMultipleElements(updates);
        return;
      }

      const elId = (target as FabricObject & { data?: { elementId?: string } }).data?.elementId;
      if (!elId) return;
      const existingEl = page.elements.find((e) => e.id === elId);
      if (!existingEl) return;

      const nextX = Math.round(target.left ?? existingEl.x);
      const nextY = Math.round(target.top ?? existingEl.y);
      const nextW = Math.max(20, Math.round(target.getScaledWidth()));
      const nextH =
        existingEl.type === 'shape' && existingEl.shapeType === 'line'
          ? Math.max(2, existingEl.height)
          : Math.max(12, Math.round(target.getScaledHeight()));
      const nextRot = Math.round(target.angle ?? 0);

      if (
        nextX === existingEl.x &&
        nextY === existingEl.y &&
        nextW === existingEl.width &&
        nextH === existingEl.height &&
        nextRot === existingEl.rotation
      ) {
        return;
      }

      updateMultipleElements([
        {
          id: elId,
          patch: {
            x: nextX,
            y: nextY,
            width: nextW,
            height: nextH,
            rotation: nextRot,
          },
        },
      ]);
    });

    canvas.on('mouse:up', () => clearSnapLines());

    canvas.on('mouse:dblclick', (ev) => {
      const target = ev.target;
      if (!target) return;
      const elId = (target as FabricObject & { data?: { elementId?: string } }).data?.elementId;
      if (!elId) return;
      const st = useEditorStore.getState();
      const page = st.template?.pages[st.activePageIndex];
      const el = page?.elements.find((e) => e.id === elId);
      if (el && el.type === 'text' && !el.locked) {
        setRichTextSheetElementId(el.id);
      }
    });

    return () => {
      canvas.dispose();
      fabricRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?.id, template?.paper.logicalWidth, template?.paper.logicalHeight]);

  // Sinkronisasi ulang objek halaman ke Fabric Canvas saat state berubah
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas || !template) return;
    const page = template.pages[activePageIndex];
    if (!page) return;

    let cancelled = false;
    const token = ++renderTokenRef.current;
    const createdUrls: string[] = [];

    const run = async () => {
      isSyncingRef.current = true;
      try {
        await hydrateAllCustomFonts();
        await ensureFontsLoaded(collectTemplateFontFamilies(template));
        if (cancelled || renderTokenRef.current !== token) return;

        const assets = await storageRepo.getAssetsByTemplate(template.id);
        if (cancelled || renderTokenRef.current !== token) return;

        const assetUrls: Record<string, string> = {};
        for (const a of assets) {
          const u = URL.createObjectURL(a.blob);
          assetUrls[a.id] = u;
          createdUrls.push(u);
        }

        const recipientValues = designPreviewSample
          ? buildStressTestSampleValues(template)
          : {};
        const resolvedValues = resolveCertificateValues(template, recipientValues, 0);

        const objMap = await renderPageToFabricCanvas(canvas, page, {
          values: resolvedValues,
          preservePlaceholders: !designPreviewSample,
          assetUrls,
          dynamicPhotoUrls: {},
          paper: template.paper,
          interactive: true,
        });

        if (cancelled || renderTokenRef.current !== token) return;

        const selIds = useEditorStore.getState().selectedIds;
        const selectedFabricObjs = selIds
          .map((id) => objMap.get(id))
          .filter((o): o is FabricObject => Boolean(o && o.selectable));

        if (selectedFabricObjs.length === 1) {
          canvas.setActiveObject(selectedFabricObjs[0]);
        } else if (selectedFabricObjs.length > 1) {
          const multi = new ActiveSelection(selectedFabricObjs, { canvas });
          canvas.setActiveObject(multi);
        }
        canvas.requestRenderAll();
      } catch (err) {
        if (!cancelled && renderTokenRef.current === token) {
          toast(
            err instanceof Error ? err.message : 'Gagal merender halaman pada kanvas.',
            'error'
          );
        }
      } finally {
        if (renderTokenRef.current === token) {
          isSyncingRef.current = false;
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [template, activePageIndex, designPreviewSample, toast]);

  // Sinkronisasi seleksi jika diubah dari Layer Panel / Inspector
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas || isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      const objs = canvas.getObjects().filter((o) => {
        const id = (o as FabricObject & { data?: { elementId?: string } }).data?.elementId;
        return id ? selectedIds.includes(id) && o.selectable : false;
      });
      if (objs.length === 0) {
        canvas.discardActiveObject();
      } else if (objs.length === 1) {
        canvas.setActiveObject(objs[0]);
      } else {
        canvas.setActiveObject(new ActiveSelection(objs, { canvas }));
      }
      canvas.requestRenderAll();
    } finally {
      isSyncingRef.current = false;
    }
  }, [selectedIds]);

  // Gestur sentuh HP: Pinch-to-Zoom + Two-Finger Pan + Double-Tap Reset Zoom
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      pinchStartDistRef.current = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      pinchStartZoomRef.current = zoom;
      panMidRef.current = {
        x: (t0.clientX + t1.clientX) / 2,
        y: (t0.clientY + t1.clientY) / 2,
      };
    } else if (e.touches.length === 1 && e.target === containerRef.current) {
      const now = Date.now();
      if (now - lastBackdropTapRef.current < 300) {
        setZoom(fitZoom);
        toast('Zoom kanvas direset pas layar.', 'info');
      }
      lastBackdropTapRef.current = now;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (
      e.touches.length === 2 &&
      pinchStartDistRef.current !== null &&
      pinchStartDistRef.current > 10 &&
      panMidRef.current
    ) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      const scale = dist / pinchStartDistRef.current;
      if (Number.isFinite(scale) && scale > 0) {
        setZoom(Number((pinchStartZoomRef.current * scale).toFixed(2)));
      }

      // Two-finger pan scroll
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      if (containerRef.current) {
        containerRef.current.scrollLeft -= midX - panMidRef.current.x;
        containerRef.current.scrollTop -= midY - panMidRef.current.y;
      }
      panMidRef.current = { x: midX, y: midY };
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
    panMidRef.current = null;
  };

  if (!template) return null;

  const page = template.pages[activePageIndex];
  const primaryEl =
    selectedIds.length === 1
      ? page?.elements.find((e) => e.id === selectedIds[0])
      : undefined;

  const scaledW = Math.round(template.paper.logicalWidth * zoom);
  const scaledH = Math.round(template.paper.logicalHeight * zoom);
  // 10mm physical safe print margin in scaled screen px
  const safeMarginScreenPx = Math.max(
    6,
    Math.round((10 / template.paper.widthMm) * scaledW)
  );

  const selectedElements = (page?.elements ?? []).filter((e) => selectedIds.includes(e.id));
  const hasGroupedSelected = selectedElements.some((e) => Boolean(e.groupId));
  const isInstansi = getEffectiveTier() === 'institution';
  const maxAllowedPages = isInstansi ? 12 : 2;
  const pxPerMmX = scaledW / Math.max(1, template.paper.widthMm);
  const pxPerMmY = scaledH / Math.max(1, template.paper.heightMm);

  const handleTopRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const screenX = Math.max(0, Math.min(scaledW, e.clientX - rect.left));
    const logicalX = screenX / Math.max(0.05, zoom);
    addCustomGuide('v', logicalX);
    const mmVal = Math.round((logicalX / template.paper.logicalWidth) * template.paper.widthMm);
    toast(`Guide vertikal dipasang di ${mmVal} mm.`, 'info');
  };

  const handleLeftRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const screenY = Math.max(0, Math.min(scaledH, e.clientY - rect.top));
    const logicalY = screenY / Math.max(0.05, zoom);
    addCustomGuide('h', logicalY);
    const mmVal = Math.round((logicalY / template.paper.logicalHeight) * template.paper.heightMm);
    toast(`Guide horizontal dipasang di ${mmVal} mm.`, 'info');
  };

  const handleAddNextPage = () => {
    if (template.pages.length >= maxAllowedPages) {
      if (!isInstansi) {
        toast(
          'Halaman 3+ (Multi-Halaman Bebas hingga 12 halaman) khusus paket Instansi / Percetakan.',
          'info'
        );
      } else {
        toast('Batas maksimal 12 halaman per template telah tercapai.', 'info');
      }
      return;
    }
    addPage(maxAllowedPages);
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Main Scrollable Studio Canvas Area (m-auto keeps centered when fit AND scrollable to all 4 edges when zoomed) */}
      <div
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="studio-canvas-bg relative flex min-h-0 flex-1 overflow-auto p-4 sm:p-8"
      >
        <div
          className="relative m-auto shrink-0"
          style={{
            paddingTop: showRulers ? 22 : 0,
            paddingLeft: showRulers ? 24 : 0,
          }}
        >
          {/* Top & Left Interactive Millimeter Rulers */}
          {showRulers && (
            <>
              {/* Corner Unit Badge */}
              <button
                type="button"
                onClick={() => {
                  if (customGuides.length > 0) {
                    clearCustomGuides();
                    toast('Semua garis bantu (guides) dibersihkan.', 'info');
                  }
                }}
                title={
                  customGuides.length > 0
                    ? `Klik untuk menghapus ${customGuides.length} guide`
                    : 'Satuan milimeter (mm)'
                }
                className="absolute top-0 left-0 flex h-[22px] w-[24px] items-center justify-center border border-zinc-300 bg-zinc-100 font-mono text-[8px] font-semibold text-zinc-600 hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              >
                mm
              </button>

              {/* Top Horizontal Ruler (click to drop vertical guide) */}
              <div
                onClick={handleTopRulerClick}
                title="Klik penggaris atas untuk menambah Guide vertikal"
                className="absolute top-0 left-[24px] h-[22px] cursor-crosshair overflow-hidden border-y border-r border-zinc-300 bg-zinc-100/95 select-none dark:border-zinc-700 dark:bg-zinc-900/95"
                style={{ width: scaledW }}
              >
                {Array.from(
                  { length: Math.floor(template.paper.widthMm / 10) + 1 },
                  (_, i) => i * 10
                ).map((mm) => {
                  const isMajor = mm % 50 === 0;
                  return (
                    <div
                      key={mm}
                      className="absolute bottom-0 border-l border-zinc-400/80 dark:border-zinc-600"
                      style={{
                        left: Math.round(mm * pxPerMmX),
                        height: isMajor ? 11 : 5,
                      }}
                    >
                      {isMajor && mm > 0 && (
                        <span className="absolute -top-2.5 left-0.5 font-mono text-[8px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {mm}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Left Vertical Ruler (click to drop horizontal guide) */}
              <div
                onClick={handleLeftRulerClick}
                title="Klik penggaris kiri untuk menambah Guide horizontal"
                className="absolute top-[22px] left-0 w-[24px] cursor-crosshair overflow-hidden border-x border-b border-zinc-300 bg-zinc-100/95 select-none dark:border-zinc-700 dark:bg-zinc-900/95"
                style={{ height: scaledH }}
              >
                {Array.from(
                  { length: Math.floor(template.paper.heightMm / 10) + 1 },
                  (_, i) => i * 10
                ).map((mm) => {
                  const isMajor = mm % 50 === 0;
                  return (
                    <div
                      key={mm}
                      className="absolute right-0 border-t border-zinc-400/80 dark:border-zinc-600"
                      style={{
                        top: Math.round(mm * pxPerMmY),
                        width: isMajor ? 10 : 5,
                      }}
                    >
                      {isMajor && mm > 0 && (
                        <span className="absolute top-0.5 -left-3.5 font-mono text-[8px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {mm}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div
            className="relative shrink-0 rounded-sm bg-white shadow-[0_8px_30px_rgba(0,0,0,0.12)] ring-1 ring-black/10 dark:shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
            style={{ width: scaledW, height: scaledH }}
          >
            <div
              style={{
                width: template.paper.logicalWidth,
                height: template.paper.logicalHeight,
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
              }}
            >
              <canvas ref={canvasElRef} />
            </div>

            {/* Grid Overlay (non-printing) */}
            {showGrid && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(79,70,229,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(79,70,229,0.12) 1px, transparent 1px)',
                  backgroundSize: `${Math.max(16, Math.round(scaledW / 12))}px ${Math.max(16, Math.round(scaledW / 12))}px`,
                }}
              />
            )}

            {/* Safe Print Margin Overlay 10mm (non-printing) */}
            {showSafeMargin && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute border border-dashed border-sky-500/65"
                style={{
                  inset: `${safeMarginScreenPx}px`,
                }}
              >
                <span className="absolute -top-4 left-1 text-[9px] font-medium text-sky-600/80 dark:text-sky-400">
                  Margin Aman Cetak (10 mm)
                </span>
              </div>
            )}

            {/* Custom Guides from Rulers (non-printing, click badge to delete) */}
            {customGuides.map((g) => {
              if (g.axis === 'v') {
                const screenX = Math.round(g.pos * zoom);
                const mmVal = Math.round(
                  (g.pos / template.paper.logicalWidth) * template.paper.widthMm
                );
                return (
                  <div
                    key={g.id}
                    className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-cyan-500"
                    style={{ left: screenX }}
                  >
                    <button
                      type="button"
                      onClick={() => removeCustomGuide(g.id)}
                      title="Klik untuk menghapus guide vertikal ini"
                      className="pointer-events-auto absolute top-1 left-0.5 rounded bg-cyan-600 px-1 py-0.5 font-mono text-[8px] font-bold text-white shadow hover:bg-red-600"
                    >
                      {mmVal}mm ×
                    </button>
                  </div>
                );
              }
              const screenY = Math.round(g.pos * zoom);
              const mmVal = Math.round(
                (g.pos / template.paper.logicalHeight) * template.paper.heightMm
              );
              return (
                <div
                  key={g.id}
                  className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-cyan-500"
                  style={{ top: screenY }}
                >
                  <button
                    type="button"
                    onClick={() => removeCustomGuide(g.id)}
                    title="Klik untuk menghapus guide horizontal ini"
                    className="pointer-events-auto absolute top-0.5 left-1 rounded bg-cyan-600 px-1 py-0.5 font-mono text-[8px] font-bold text-white shadow hover:bg-red-600"
                  >
                    {mmVal}mm ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile Floating Quick-Action Bar + Toggleable D-Pad (sits cleanly ABOVE the h-11 Bottom Canvas Bar with zero overlap) */}
      {selectedIds.length > 0 && (
        <div className="pointer-events-none absolute right-2.5 bottom-13 left-2.5 z-20 flex flex-col items-end gap-2 lg:hidden">
          {showMobileDPad && (
            <div className="pointer-events-auto">
              <MobileDPad />
            </div>
          )}

          <div className="no-scrollbar pointer-events-auto mx-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white/95 px-2 py-1.5 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95">
            {primaryEl?.type === 'text' && (
              <button
                type="button"
                onClick={() => setRichTextSheetElementId(primaryEl.id)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white whitespace-nowrap"
              >
                <PencilLine className="h-3.5 w-3.5" />
                <span>Edit Teks</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={showMobileDPad}
              onClick={() => setShowMobileDPad((v) => !v)}
              className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ${
                showMobileDPad
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
              }`}
            >
              <Move className="h-3.5 w-3.5" />
              <span>Geser</span>
            </button>
            <button
              type="button"
              onClick={() => duplicateElements(selectedIds)}
              aria-label="Duplikat"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Copy className="h-4 w-4" />
            </button>
            {primaryEl && (
              <button
                type="button"
                onClick={() => updateElement(primaryEl.id, { locked: !primaryEl.locked })}
                aria-label={primaryEl.locked ? 'Buka kunci' : 'Kunci'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  primaryEl.locked
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
                }`}
              >
                {primaryEl.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => deleteElements(selectedIds)}
              aria-label="Hapus"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Canvas Bar: Multi-Page Switcher + Precision Toggles + Group/Ungroup + Zoom */}
      <div className="relative h-11 shrink-0 border-t border-zinc-200 bg-white text-xs dark:border-zinc-800 dark:bg-zinc-950">
        {canScrollBarLeft && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-20 flex items-center bg-gradient-to-r from-white via-white/95 to-transparent pr-3 pl-1 dark:from-zinc-950 dark:via-zinc-950/95">
            <button
              type="button"
              onClick={() => scrollBottomBarBy(-1)}
              aria-label="Geser bilah ke kiri"
              title="Geser bilah ke kiri"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 shadow-xs transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        )}

        <div
          ref={bottomBarRef}
          onPointerDown={handleBottomBarPointerDown}
          onClickCapture={handleBottomBarClickCapture}
          className={`no-scrollbar flex h-full items-center justify-between gap-2 overflow-x-auto px-2.5 touch-pan-x select-none sm:px-3 ${
            canScrollBarLeft || canScrollBarRight
              ? isDraggingBottomBar
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : ''
          }`}
        >
        {/* Multi-Page Tabs */}
        <div className="flex shrink-0 items-center gap-1">
          {template.pages.map((p, idx) => (
            <div key={p.id} className="flex items-center gap-0.5">
              <button
                ref={activePageIndex === idx ? activePageBtnRef : undefined}
                type="button"
                onClick={() => setActivePageIndex(idx)}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 font-medium transition-colors whitespace-nowrap ${
                  activePageIndex === idx
                    ? 'bg-indigo-600 text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                <span>Hal. {idx + 1}</span>
                {idx > 0 && <Lock className="h-2.5 w-2.5 opacity-70" />}
              </button>
              {idx > 0 && activePageIndex === idx && (
                <button
                  type="button"
                  onClick={() => {
                    removePage(idx);
                    toast(`Halaman ${idx + 1} dihapus (tekan Ctrl+Z untuk membatalkan).`, 'info');
                  }}
                  title={`Hapus Halaman ${idx + 1}`}
                  aria-label={`Hapus Halaman ${idx + 1}`}
                  className="flex h-7 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}

          {template.pages.length < 12 && (
            <button
              type="button"
              onClick={handleAddNextPage}
              title={
                template.pages.length >= 2 && !isInstansi
                  ? 'Halaman 3–12 tersedia pada paket Instansi / Percetakan'
                  : `Tambah Halaman ${template.pages.length + 1}`
              }
              className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-zinc-300 px-2 font-medium text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 whitespace-nowrap dark:border-zinc-700 dark:text-zinc-400"
            >
              {template.pages.length >= 2 && !isInstansi ? (
                <Crown className="h-3 w-3 text-amber-500" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>Hal. {template.pages.length + 1}</span>
            </button>
          )}
        </div>

        {/* Center Studio Precision Toggles: Group/Ungroup + Rulers + Safe Margin + Grid + Long-Name Data Preview */}
        <div className="flex shrink-0 items-center gap-1">
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                if (groupSelected()) toast('Elemen digabungkan menjadi grup (Ctrl+G).', 'info');
              }}
              title="Gabungkan elemen terpilih menjadi grup (Ctrl+G)"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              <Group className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Grup</span>
            </button>
          )}

          {hasGroupedSelected && (
            <button
              type="button"
              onClick={() => {
                if (ungroupSelected()) toast('Grup elemen dipisahkan (Ctrl+Shift+G).', 'info');
              }}
              title="Pisahkan grup elemen (Ctrl+Shift+G)"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-50 px-2 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 whitespace-nowrap dark:bg-amber-950/60 dark:text-amber-300"
            >
              <Ungroup className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Pisah</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={showRulers}
            onClick={toggleRulers}
            title="Tampilkan/Sembunyikan Penggaris (mm) & Guides"
            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showRulers
                ? 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Penggaris</span>
          </button>

          <button
            type="button"
            aria-pressed={showSafeMargin}
            onClick={toggleSafeMargin}
            title="Tampilkan/Sembunyikan Margin Aman Cetak 10 mm"
            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showSafeMargin
                ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            <Scan className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Margin 10mm</span>
          </button>

          <button
            type="button"
            aria-pressed={showGrid}
            onClick={toggleGrid}
            title="Tampilkan/Sembunyikan Grid Bantu"
            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showGrid
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>

          <button
            type="button"
            aria-pressed={designPreviewSample}
            onClick={toggleDesignPreviewSample}
            title="Uji Auto-Shrink dengan contoh nama panjang langsung di kanvas desain"
            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              designPreviewSample
                ? 'bg-emerald-600 text-white'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {designPreviewSample ? 'Contoh Nama Panjang' : 'Uji Contoh Data'}
            </span>
            <span className="md:hidden">
              {designPreviewSample ? 'Contoh' : '{{Tag}}'}
            </span>
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setZoom(Number((zoom - 0.1).toFixed(2)))}
            title="Perkecil"
            aria-label="Perkecil zoom kanvas"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(fitZoom)}
            title="Klik untuk reset pas layar"
            aria-label={`Zoom ${Math.round(zoom * 100)} persen, klik untuk reset pas layar`}
            className="w-10 text-center font-mono text-[11px] font-medium tabular-nums text-zinc-700 hover:text-indigo-600 dark:text-zinc-300"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(Number((zoom + 0.1).toFixed(2)))}
            title="Perbesar"
            aria-label="Perbesar zoom kanvas"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(fitZoom)}
            title="Paskan layar"
            aria-label="Paskan kanvas ke layar"
            className="hidden h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 sm:flex dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
        </div>

        {canScrollBarRight && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-20 flex items-center bg-gradient-to-l from-white via-white/95 to-transparent pr-1 pl-3 dark:from-zinc-950 dark:via-zinc-950/95">
            <button
              type="button"
              onClick={() => scrollBottomBarBy(1)}
              aria-label="Geser bilah ke kanan"
              title="Geser bilah ke kanan"
              className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 shadow-xs transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
