import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import type { TemplateRecord } from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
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
  const {
    template,
    activePageIndex,
    selectedIds,
    zoom,
    showSafeMargin,
    showGrid,
    designPreviewSample,
    setZoom,
    setSelectedIds,
    setActivePageIndex,
    addSecondPage,
    removeSecondPage,
    updateElement,
    updateMultipleElements,
    setRichTextSheetElementId,
    deleteElements,
    duplicateElements,
    copySelected,
    pasteClipboard,
    nudgeSelected,
    toggleSafeMargin,
    toggleGrid,
    toggleDesignPreviewSample,
  } = useEditorStore();
  const { toast } = useUiStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  const fabricRef = useRef<Canvas | null>(null);
  const isSyncingRef = useRef(false);
  const snapLinesRef = useRef<Line[]>([]);

  // Touch gesture refs (Pinch-to-Zoom + Two-Finger Pan + Double-Tap Reset)
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const panMidRef = useRef<{ x: number; y: number } | null>(null);
  const lastBackdropTapRef = useRef<number>(0);

  const [fitZoom, setFitZoom] = useState(0.75);
  const [showMobileDPad, setShowMobileDPad] = useState(false);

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
    return () => window.removeEventListener('resize', handleResize);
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
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (useEditorStore.temporal.getState().pastStates.length > 0) {
          useEditorStore.getState().undoTemplate();
          toast('Perubahan diurungkan (Undo).', 'info');
        }
        return;
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        if (useEditorStore.temporal.getState().futureStates.length > 0) {
          useEditorStore.getState().redoTemplate();
          toast('Perubahan diulangi (Redo).', 'info');
        }
        return;
      }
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

      // Kumpulkan kandidat snap X dan Y
      const xTargets: number[] = [W / 2, marginPx, W - marginPx];
      const yTargets: number[] = [H / 2, marginPx, H - marginPx];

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
      const ids = activeObjs
        .map((o) => (o as FabricObject & { data?: { elementId?: string } }).data?.elementId)
        .filter((id): id is string => Boolean(id));
      setSelectedIds(ids);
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

      const nextW = Math.max(20, Math.round(target.getScaledWidth()));
      const nextH =
        existingEl.type === 'shape' && existingEl.shapeType === 'line'
          ? Math.max(2, existingEl.height)
          : Math.max(12, Math.round(target.getScaledHeight()));

      updateMultipleElements([
        {
          id: elId,
          patch: {
            x: Math.round(target.left ?? existingEl.x),
            y: Math.round(target.top ?? existingEl.y),
            width: nextW,
            height: nextH,
            rotation: Math.round(target.angle ?? 0),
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
    const createdUrls: string[] = [];

    const run = async () => {
      isSyncingRef.current = true;
      try {
        await hydrateAllCustomFonts();
        await ensureFontsLoaded(collectTemplateFontFamilies(template));
        if (cancelled) return;

        const assets = await storageRepo.getAssetsByTemplate(template.id);
        if (cancelled) return;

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

        if (cancelled) return;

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
      } finally {
        isSyncingRef.current = false;
      }
    };

    run();

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [template, activePageIndex, designPreviewSample]);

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
    if (e.touches.length === 2 && pinchStartDistRef.current && panMidRef.current) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
      const scale = dist / pinchStartDistRef.current;
      setZoom(Number((pinchStartZoomRef.current * scale).toFixed(2)));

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
          className="relative m-auto shrink-0 rounded-sm bg-white shadow-[0_8px_30px_rgba(0,0,0,0.12)] ring-1 ring-black/10 dark:shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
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

      {/* Bottom Canvas Bar: Page 1/2 Duplex Switcher + Precision Toggles + Zoom */}
      <div className="no-scrollbar flex h-11 shrink-0 items-center justify-between gap-2 overflow-x-auto border-t border-zinc-200 bg-white px-2.5 text-xs sm:px-3 dark:border-zinc-800 dark:bg-zinc-950">
        {/* Pages */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePageIndex(0)}
            className={`h-7 rounded-md px-2.5 font-medium transition-colors whitespace-nowrap ${
              activePageIndex === 0
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            Hal. 1
          </button>

          {template.pages.length >= 2 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActivePageIndex(1)}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 font-medium transition-colors whitespace-nowrap ${
                  activePageIndex === 1
                    ? 'bg-indigo-600 text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                <span>Hal. 2</span>
                <Lock className="h-3 w-3 opacity-70" />
              </button>
              <button
                type="button"
                onClick={removeSecondPage}
                title="Hapus Halaman 2"
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={addSecondPage}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-zinc-300 px-2 font-medium text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 whitespace-nowrap dark:border-zinc-700 dark:text-zinc-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Hal. 2</span>
            </button>
          )}
        </div>

        {/* Center Studio Precision Toggles: Safe Margin + Grid + Long-Name Data Preview */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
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
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom(Number((zoom - 0.1).toFixed(2)))}
            title="Perkecil"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(fitZoom)}
            title="Klik untuk reset pas layar"
            className="w-10 text-center font-mono text-[11px] font-medium tabular-nums text-zinc-700 hover:text-indigo-600 dark:text-zinc-300"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(Number((zoom + 0.1).toFixed(2)))}
            title="Perbesar"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(fitZoom)}
            title="Paskan layar"
            className="hidden h-7 w-7 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 sm:flex dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
