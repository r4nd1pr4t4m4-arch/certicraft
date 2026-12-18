import { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Plus,
  Trash2,
  X,
  Braces,
  Scissors,
} from 'lucide-react';
import type { RichTextRun, TextElement } from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { normalizeVariableKey } from '@/src/lib/variables/parser';
import { loadGoogleFontOnDemand } from '@/src/lib/fonts/curated-fonts';

interface RichTextSheetProps {
  element: TextElement;
  onClose: () => void;
}

const TYPO_PRESETS = [
  {
    id: 'judul',
    label: 'Judul Formal',
    fontFamily: 'Playfair Display',
    fontSize: 44,
    bold: true,
    italic: false,
    color: '#0F172A',
    letterSpacing: 60,
  },
  {
    id: 'kaligrafi',
    label: 'Nama Kaligrafi',
    fontFamily: 'Great Vibes',
    fontSize: 60,
    bold: false,
    italic: false,
    color: '#0F172A',
    letterSpacing: 0,
  },
  {
    id: 'subjudul',
    label: 'Subjudul Resmi',
    fontFamily: 'Montserrat',
    fontSize: 18,
    bold: true,
    italic: false,
    color: '#475569',
    letterSpacing: 100,
  },
  {
    id: 'catatan',
    label: 'Catatan Kaki',
    fontFamily: 'Plus Jakarta Sans',
    fontSize: 14,
    bold: false,
    italic: true,
    color: '#64748B',
    letterSpacing: 0,
  },
] as const;

export function RichTextSheet({ element, onClose }: RichTextSheetProps) {
  const { template, updateElement } = useEditorStore();
  const { toast } = useUiStore();
  const [activeRunIdx, setActiveRunIdx] = useState(0);
  const [newVarName, setNewVarName] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const runs =
    element.runs.length > 0 ? element.runs : [{ text: '', fontSize: 22, color: '#0F172A' }];
  const safeIdx = Math.min(activeRunIdx, runs.length - 1);
  const activeRun = runs[safeIdx];

  const existingVarKeys = Object.keys(template?.variables ?? {}).filter(
    (k) => template?.variables[k]?.type !== 'image'
  );

  const updateRun = (idx: number, patch: Partial<RichTextRun>) => {
    const nextRuns = runs.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    updateElement(element.id, { runs: nextRuns } as Partial<TextElement>);
  };

  const addRun = () => {
    const base = activeRun ?? { fontSize: 20, color: '#0F172A' };
    const nextRuns: RichTextRun[] = [
      ...runs,
      {
        text: ' teks baru',
        bold: false,
        italic: false,
        underline: false,
        color: base.color ?? '#0F172A',
        fontSize: base.fontSize ?? 20,
      },
    ];
    updateElement(element.id, { runs: nextRuns } as Partial<TextElement>);
    setActiveRunIdx(nextRuns.length - 1);
  };

  const removeRun = (idx: number) => {
    if (runs.length <= 1) return;
    const nextRuns = runs.filter((_, i) => i !== idx);
    updateElement(element.id, { runs: nextRuns } as Partial<TextElement>);
    setActiveRunIdx(Math.max(0, idx - 1));
  };

  const splitSelectedPhraseIntoRun = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;
    if (start === end) {
      toast('Blok/sorot dulu kata di kotak teks untuk dipisahkan gayanya.', 'info');
      return;
    }
    const text = activeRun.text || '';
    const before = text.slice(0, start);
    const middle = text.slice(start, end);
    const after = text.slice(end);

    const pieces: RichTextRun[] = [];
    if (before) pieces.push({ ...activeRun, text: before });
    const middleIndex = safeIdx + pieces.length;
    pieces.push({ ...activeRun, text: middle, bold: !activeRun.bold });
    if (after) pieces.push({ ...activeRun, text: after });

    const nextRuns = [...runs.slice(0, safeIdx), ...pieces, ...runs.slice(safeIdx + 1)];
    updateElement(element.id, { runs: nextRuns } as Partial<TextElement>);
    setActiveRunIdx(middleIndex);
  };

  const applyTypoPreset = async (preset: (typeof TYPO_PRESETS)[number]) => {
    await loadGoogleFontOnDemand(preset.fontFamily);
    const nextRuns = runs.map((r) => ({
      ...r,
      bold: preset.bold,
      italic: preset.italic,
      color: preset.color,
      fontSize: preset.fontSize,
    }));
    updateElement(element.id, {
      fontFamily: preset.fontFamily,
      letterSpacing: preset.letterSpacing,
      runs: nextRuns,
    } as Partial<TextElement>);
  };

  const insertVariableTag = (key: string) => {
    const norm = normalizeVariableKey(key);
    if (!norm) return;
    const tag = `{{${norm}}}`;
    const currentText = activeRun.text || '';
    const ta = textareaRef.current;

    if (ta && typeof ta.selectionStart === 'number' && typeof ta.selectionEnd === 'number') {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const before = currentText.slice(0, start);
      const after = currentText.slice(end);
      const needsLeadSpace = before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n');
      const insertion = `${needsLeadSpace ? ' ' : ''}${tag}`;
      const nextText = `${before}${insertion}${after}`;
      updateRun(safeIdx, { text: nextText });
      const nextCursor = before.length + insertion.length;
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(nextCursor, nextCursor);
      });
      return;
    }

    const sep = currentText && !currentText.endsWith(' ') && !currentText.endsWith('\n') ? ' ' : '';
    updateRun(safeIdx, { text: `${currentText}${sep}${tag}` });
  };

  const handleInsertCustomVar = () => {
    const norm = normalizeVariableKey(newVarName);
    if (!norm) return;
    insertVariableTag(norm);
    setNewVarName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Editor Teks Mixed-Style — ${element.name}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-zinc-200 bg-white shadow-2xl sm:max-w-2xl sm:rounded-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Editor Teks Mixed-Style — {element.name}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Sorot kata lalu pisahkan segmen untuk memformat kata tertentu, atau pilih preset
              tipografi cepat.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Mixed-Style Preview */}
        <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Pratinjau Gabungan (Klik segmen untuk mengedit)
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {TYPO_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyTypoPreset(p)}
                  className="rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 transition-colors hover:border-indigo-500 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div
            className="mt-2 min-h-[48px] rounded-lg border border-zinc-200 bg-white p-3 leading-relaxed whitespace-pre-wrap dark:border-zinc-800 dark:bg-zinc-900"
            style={{
              fontFamily: element.fontFamily,
              textAlign: element.textAlign,
            }}
          >
            {runs.map((run, idx) => (
              <span
                key={idx}
                onClick={() => setActiveRunIdx(idx)}
                className={`cursor-pointer rounded px-0.5 transition-colors ${
                  idx === safeIdx
                    ? 'bg-indigo-100 ring-1 ring-indigo-500 dark:bg-indigo-950/80'
                    : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
                style={{
                  fontWeight: run.bold ? 700 : 400,
                  fontStyle: run.italic ? 'italic' : 'normal',
                  textDecoration: run.underline ? 'underline' : 'none',
                  color: run.color || '#0F172A',
                  fontSize: `${Math.max(12, Math.min(28, (run.fontSize ?? 20) * 0.85))}px`,
                }}
              >
                {run.text || '␣'}
              </span>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Segment tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {runs.map((r, idx) => (
              <div
                key={idx}
                className={`flex items-center rounded-lg border text-xs ${
                  idx === safeIdx
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                    : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveRunIdx(idx)}
                  className="max-w-[140px] truncate px-2.5 py-1.5 font-medium"
                >
                  Segmen {idx + 1}: {r.text.trim().slice(0, 14) || '(kosong)'}
                </button>
                {runs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRun(idx)}
                    title="Hapus segmen"
                    className="pr-2 text-zinc-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={addRun}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Segmen Baru</span>
            </button>
          </div>

          {/* Active Run Formatting Toolbar */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
            <button
              type="button"
              onClick={() => updateRun(safeIdx, { bold: !activeRun.bold })}
              className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm transition-colors ${
                activeRun.bold
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200'
              }`}
              title="Tebal (Bold)"
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => updateRun(safeIdx, { italic: !activeRun.italic })}
              className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm transition-colors ${
                activeRun.italic
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200'
              }`}
              title="Miring (Italic)"
            >
              <Italic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => updateRun(safeIdx, { underline: !activeRun.underline })}
              className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm transition-colors ${
                activeRun.underline
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200'
              }`}
              title="Garis Bawah (Underline)"
            >
              <Underline className="h-4 w-4" />
            </button>

            <div className="h-6 w-px bg-zinc-200 dark:bg-zinc-700" />

            <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              <span>Ukuran</span>
              <input
                type="number"
                min={8}
                max={180}
                value={activeRun.fontSize ?? 20}
                onChange={(e) => updateRun(safeIdx, { fontSize: Math.max(8, Number(e.target.value)) })}
                className="h-9 w-16 rounded-md border border-zinc-200 bg-white px-2 text-xs font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              <span>Warna</span>
              <input
                type="color"
                value={activeRun.color ?? '#0F172A'}
                onChange={(e) => updateRun(safeIdx, { color: e.target.value })}
                className="h-9 w-10 cursor-pointer rounded-md border border-zinc-200 bg-white p-0.5 dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>

            <button
              type="button"
              onClick={splitSelectedPhraseIntoRun}
              title="Sorot kata di kotak teks di bawah, lalu klik untuk memformat kata tersebut terpisah"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-indigo-500 hover:text-indigo-700 whitespace-nowrap sm:ml-auto dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>Pisah Kata Terpilih</span>
            </button>
          </div>

          {/* Textarea for active segment */}
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Isi Teks Segmen {safeIdx + 1}
            </label>
            <textarea
              ref={textareaRef}
              rows={3}
              value={activeRun.text}
              onChange={(e) => updateRun(safeIdx, { text: e.target.value })}
              placeholder="Ketik teks atau sisipkan {{nama_variabel}}..."
              className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white p-3 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          {/* Quick + Sisipkan {{variabel}} Bar */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              <Braces className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Sisipkan {'{{variabel}}'} Cepat</span>
            </div>

            {existingVarKeys.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {existingVarKeys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => insertVariableTag(key)}
                    className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 font-mono text-xs text-zinc-700 transition-colors hover:border-indigo-500 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                  >
                    + {`{{${key}}}`}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={newVarName}
                onChange={(e) => setNewVarName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleInsertCustomVar();
                  }
                }}
                placeholder="Buat variabel baru, misal: instansi"
                className="h-9 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={handleInsertCustomVar}
                className="inline-flex h-9 items-center gap-1 rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Sisipkan</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pb-safe flex items-center justify-end border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
