import { useMemo } from 'react';
import { Settings2 } from 'lucide-react';
import type { DateConfig, VariableConfig } from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';
import { formatCounter } from '@/src/lib/variables/counter';
import { formatIndonesianDate, toIsoDateInputValue } from '@/src/lib/variables/date-id';

const MAX_COUNTER_NUMBER = 99_999_999;

export function VariableConfigPanel() {
  const template = useEditorStore((s) => s.template);
  const updateVariable = useEditorStore((s) => s.updateVariable);

  const vars = useMemo(() => {
    if (!template) return [];
    const activeKeys = getActiveVariableKeys(template);
    return Object.values(template.variables).filter((v) => activeKeys.has(v.key));
  }, [template]);

  if (!template) return null;

  if (vars.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        Belum ada variabel <code className="font-mono">{'{{variabel}}'}</code> terdeteksi di kanvas.
        Tambahkan teks atau QR dengan format <code className="font-mono">{'{{nama_peserta}}'}</code>{' '}
        di Tab Desain.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
        <Settings2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
        <span>Pengaturan {vars.length} Variabel Terdeteksi</span>
      </div>

      <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
        {vars.map((v) => (
          <div key={v.key} className="space-y-2.5 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {v.displayLabel}
                </div>
                <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {`{{${v.key}}}`}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Toggle Global vs Per Penerima */}
                {v.type !== 'image' && (
                  <div className="flex rounded-md bg-zinc-100 p-0.5 text-[11px] font-medium dark:bg-zinc-800">
                    <button
                      type="button"
                      aria-pressed={v.scope === 'global'}
                      onClick={() => updateVariable(v.key, { scope: 'global' })}
                      className={`min-h-7 rounded px-2 py-1 transition-colors ${
                        v.scope === 'global'
                          ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                          : 'text-zinc-500'
                      }`}
                    >
                      Global
                    </button>
                    <button
                      type="button"
                      aria-pressed={v.scope === 'recipient'}
                      onClick={() => updateVariable(v.key, { scope: 'recipient' })}
                      className={`min-h-7 rounded px-2 py-1 transition-colors ${
                        v.scope === 'recipient'
                          ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                          : 'text-zinc-500'
                      }`}
                    >
                      Per Penerima
                    </button>
                  </div>
                )}

                {/* Toggle Wajib vs Opsional */}
                <button
                  type="button"
                  aria-pressed={v.required}
                  onClick={() => updateVariable(v.key, { required: !v.required })}
                  className={`min-h-7 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    v.required
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : 'border-zinc-200 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'
                  }`}
                >
                  {v.required ? 'Wajib' : 'Opsional'}
                </button>
              </div>
            </div>

            {/* Type Selector */}
            {v.type !== 'image' && (
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-0.5 text-[11px] font-medium dark:bg-zinc-800">
                {(
                  [
                    ['text', 'Teks'],
                    ['counter', 'Nomor Otomatis'],
                    ['date', 'Tanggal (ID)'],
                  ] as const
                ).map(([typeId, label]) => (
                  <button
                    key={typeId}
                    type="button"
                    aria-pressed={v.type === typeId}
                    onClick={() => {
                      const patch: Partial<VariableConfig> = { type: typeId };
                      if (typeId === 'counter' && !v.counterConfig) {
                        patch.counterConfig = {
                          prefix: 'NO. ',
                          currentNumber: 1,
                          digits: 3,
                          suffix: '/2026',
                        };
                      }
                      if (typeId === 'date' && !v.dateConfig) {
                        patch.dateConfig = { format: 'DD MMMM YYYY' };
                      }
                      updateVariable(v.key, patch);
                    }}
                    className={`min-h-8 rounded-md transition-colors ${
                      v.type === typeId
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-950 dark:text-zinc-100'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Counter Config (Prefix + Awal + Digit + Suffix — mobile-safe 2x2 grid) */}
            {v.type === 'counter' && v.counterConfig && (
              <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/50">
                <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                  <label className="flex flex-col gap-1 text-zinc-500">
                    <span>Prefix</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={v.counterConfig.prefix}
                      onChange={(e) =>
                        updateVariable(v.key, {
                          counterConfig: { ...v.counterConfig!, prefix: e.target.value },
                        })
                      }
                      className="h-8 w-full min-w-0 rounded border border-zinc-200 bg-white px-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-zinc-500">
                    <span>Awal</span>
                    <input
                      type="number"
                      min={0}
                      max={MAX_COUNTER_NUMBER}
                      value={v.counterConfig.currentNumber}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        updateVariable(v.key, {
                          counterConfig: {
                            ...v.counterConfig!,
                            currentNumber: Number.isFinite(raw)
                              ? Math.max(0, Math.min(MAX_COUNTER_NUMBER, Math.floor(raw)))
                              : 0,
                          },
                        });
                      }}
                      className="h-8 w-full min-w-0 rounded border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-zinc-500">
                    <span>Digit</span>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={v.counterConfig.digits}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        updateVariable(v.key, {
                          counterConfig: {
                            ...v.counterConfig!,
                            digits: Number.isFinite(raw) ? Math.max(1, Math.min(8, Math.floor(raw))) : 1,
                          },
                        });
                      }}
                      className="h-8 w-full min-w-0 rounded border border-zinc-200 bg-white px-2 font-mono text-xs tabular-nums text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-zinc-500">
                    <span>Suffix</span>
                    <input
                      type="text"
                      maxLength={40}
                      value={v.counterConfig.suffix}
                      onChange={(e) =>
                        updateVariable(v.key, {
                          counterConfig: { ...v.counterConfig!, suffix: e.target.value },
                        })
                      }
                      className="h-8 w-full min-w-0 rounded border border-zinc-200 bg-white px-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                </div>
                <div className="text-[11px] text-zinc-500">
                  Contoh hasil:{' '}
                  <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                    {formatCounter(v.counterConfig, 0)}
                  </span>{' '}
                  (otomatis +1 per unduh satuan / mengisi baris Excel kosong)
                </div>
              </div>
            )}

            {/* Date Format Config */}
            {v.type === 'date' && (
              <div className="flex flex-col gap-1.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                <span className="text-[11px] text-zinc-500">Format Tanggal Indonesia</span>
                <select
                  aria-label={`Format tanggal untuk ${v.displayLabel}`}
                  value={v.dateConfig?.format ?? 'DD MMMM YYYY'}
                  onChange={(e) =>
                    updateVariable(v.key, {
                      dateConfig: { format: e.target.value as DateConfig['format'] },
                    })
                  }
                  className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-xs sm:w-auto dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="DD MMMM YYYY">18 Desember 2026 (DD MMMM YYYY)</option>
                  <option value="DD/MM/YYYY">18/12/2026 (DD/MM/YYYY)</option>
                  <option value="MMMM YYYY">Desember 2026 (MMMM YYYY)</option>
                </select>
              </div>
            )}

            {/* Global Default Value Input */}
            {v.scope === 'global' && v.type !== 'image' && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Nilai Global (Berlaku untuk seluruh lembar &amp; ikut tersimpan di .certpack)
                </label>
                {v.type === 'date' ? (
                  <div className="mt-1 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <input
                      type="date"
                      value={toIsoDateInputValue(v.globalValue)}
                      onChange={(e) => updateVariable(v.key, { globalValue: e.target.value })}
                      className="h-9 w-full flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <span className="text-xs text-zinc-500">
                      → {formatIndonesianDate(v.globalValue, v.dateConfig?.format)}
                    </span>
                  </div>
                ) : (
                  <input
                    type="text"
                    maxLength={500}
                    value={v.globalValue ?? ''}
                    onChange={(e) => updateVariable(v.key, { globalValue: e.target.value })}
                    placeholder={`Isi ${v.displayLabel}...`}
                    className="mt-1 h-9 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
