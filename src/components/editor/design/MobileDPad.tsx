import { useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
} from 'lucide-react';
import { useEditorStore } from '@/src/store/useEditorStore';

export function MobileDPad() {
  const template = useEditorStore((s) => s.template);
  const activePageIndex = useEditorStore((s) => s.activePageIndex);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const nudgeSelected = useEditorStore((s) => s.nudgeSelected);
  const updateElement = useEditorStore((s) => s.updateElement);

  const [step, setStep] = useState<1 | 5>(1);

  if (!template || selectedIds.length === 0) return null;
  const page = template.pages[activePageIndex];
  const primary = page?.elements.find((e) => e.id === selectedIds[0]);
  if (!primary) return null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white/95 px-3 py-2 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setStep(step === 1 ? 5 : 1)}
          aria-label={`Langkah geser ${step} piksel, klik untuk mengubah`}
          className="h-9 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-xs font-semibold text-zinc-700 tabular-nums dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          title="Ubah langkah geser halus"
        >
          ±{step}px
        </button>

        <button
          type="button"
          aria-pressed={Boolean(primary.locked)}
          aria-label={primary.locked ? 'Buka kunci layer' : 'Kunci layer'}
          onClick={() => updateElement(primary.id, { locked: !primary.locked })}
          className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
            primary.locked
              ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
          }`}
          title={primary.locked ? 'Buka kunci layer' : 'Kunci layer'}
        >
          {primary.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        </button>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={primary.locked}
          onClick={() => nudgeSelected(-step, 0)}
          aria-label="Geser kiri"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 active:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={primary.locked}
            onClick={() => nudgeSelected(0, -step)}
            aria-label="Geser atas"
            className="flex h-9 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 active:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={primary.locked}
            onClick={() => nudgeSelected(0, step)}
            aria-label="Geser bawah"
            className="flex h-9 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 active:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
        <button
          type="button"
          disabled={primary.locked}
          onClick={() => nudgeSelected(step, 0)}
          aria-label="Geser kanan"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 active:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
