import { useState } from 'react';
import { Plus, SlidersHorizontal, Layers, Frame, X } from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';
import type { TextElement } from '@/src/types/template';
import { LeftToolPanel } from './LeftToolPanel';
import { CanvasViewport } from './CanvasViewport';
import { PropertyInspector } from './PropertyInspector';
import { RichTextSheet } from './RichTextSheet';
import { FontManagerModal } from './FontManagerModal';

export function DesignTab() {
  const {
    template,
    activePageIndex,
    selectedIds,
    richTextSheetElementId,
    setRichTextSheetElementId,
    updateElement,
  } = useEditorStore();

  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<
    null | 'elements' | 'background' | 'layers' | 'inspector'
  >(null);

  if (!template) return null;
  const page = template.pages[activePageIndex];
  const richTextEl = richTextSheetElementId
    ? (page?.elements.find((e) => e.id === richTextSheetElementId && e.type === 'text') as
        | TextElement
        | undefined)
    : undefined;

  const selectedTextEl =
    selectedIds.length === 1
      ? page?.elements.find((e) => e.id === selectedIds[0] && e.type === 'text')
      : undefined;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      {/* Desktop Left Panel */}
      <div className="hidden min-h-0 shrink-0 lg:flex">
        <LeftToolPanel onOpenFontManager={() => setFontModalOpen(true)} />
      </div>

      {/* Center Canvas Viewport (occupies exact remaining height above Mobile Bottom Bar) */}
      <CanvasViewport />

      {/* Desktop Right Inspector */}
      <div className="hidden min-h-0 shrink-0 lg:flex">
        <PropertyInspector onOpenFontManager={() => setFontModalOpen(true)} />
      </div>

      {/* Mobile Bottom Tool Bar (real flex child — zero overlap with canvas controls!) */}
      <div className="pb-safe z-20 flex shrink-0 items-center justify-around border-t border-zinc-200 bg-white px-2 lg:hidden dark:border-zinc-800 dark:bg-zinc-950">
        <button
          type="button"
          onClick={() => setMobileDrawer('elements')}
          className="flex h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-100 dark:text-zinc-300 dark:active:bg-zinc-900"
        >
          <Plus className="h-4 w-4" />
          <span>Elemen</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawer('background')}
          className="flex h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-100 dark:text-zinc-300 dark:active:bg-zinc-900"
        >
          <Frame className="h-4 w-4" />
          <span>Latar</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawer('inspector')}
          className={`flex h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:bg-zinc-100 dark:active:bg-zinc-900 ${
            selectedIds.length > 0
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-zinc-700 dark:text-zinc-300'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>Properti</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawer('layers')}
          className="flex h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-zinc-700 active:bg-zinc-100 dark:text-zinc-300 dark:active:bg-zinc-900"
        >
          <Layers className="h-4 w-4" />
          <span>Layer</span>
        </button>
      </div>

      {/* Mobile Drawer Overlay */}
      {mobileDrawer && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/45 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileDrawer(null);
          }}
        >
          <div className="pb-safe flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl dark:bg-zinc-950">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {mobileDrawer === 'inspector'
                  ? 'Properti Elemen'
                  : mobileDrawer === 'layers'
                  ? 'Daftar Layer'
                  : mobileDrawer === 'background'
                  ? 'Latar & Ukuran Kertas'
                  : 'Tambah Elemen'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer(null)}
                aria-label="Tutup panel"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {mobileDrawer === 'inspector' ? (
                <PropertyInspector onOpenFontManager={() => setFontModalOpen(true)} />
              ) : (
                <LeftToolPanel
                  defaultSubTab={mobileDrawer}
                  onOpenFontManager={() => setFontModalOpen(true)}
                  onActionDone={() => setMobileDrawer(null)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rich Text Mixed-Style Sheet */}
      {richTextEl && (
        <RichTextSheet
          element={richTextEl}
          onClose={() => setRichTextSheetElementId(null)}
        />
      )}

      {/* Font Manager Modal */}
      <FontManagerModal
        open={fontModalOpen}
        onClose={() => setFontModalOpen(false)}
        selectedFamily={selectedTextEl?.type === 'text' ? selectedTextEl.fontFamily : undefined}
        onSelectFamily={(fam) => {
          if (selectedTextEl?.type === 'text') {
            updateElement(selectedTextEl.id, { fontFamily: fam } as Partial<TextElement>);
          }
        }}
      />
    </div>
  );
}
