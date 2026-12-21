import type { PageSchema, TemplateRecord, VariableConfig } from '@/src/types/template';
import { formatCounter } from './counter';
import { formatIndonesianDate } from './date-id';

const VARIABLE_REGEX = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function normalizeVariableKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

export function formatDisplayLabel(raw: string): string {
  const cleaned = raw.trim().replace(/_/g, ' ');
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function extractTagsFromString(input: string): Array<{ key: string; raw: string }> {
  const found: Array<{ key: string; raw: string }> = [];
  if (!input) return found;
  let match: RegExpExecArray | null;
  VARIABLE_REGEX.lastIndex = 0;
  while ((match = VARIABLE_REGEX.exec(input)) !== null) {
    const raw = match[1].trim();
    const key = normalizeVariableKey(raw);
    if (key) found.push({ key, raw });
  }
  return found;
}

/**
 * Memindai seluruh halaman (Text runs, QR, Table cells, Dynamic Image) untuk
 * mendeteksi semua {{variabel}} secara otomatis (case-insensitive) tanpa menghapus konfigurasi lama.
 */
export function syncTemplateVariables(
  pages: PageSchema[],
  existing: Record<string, VariableConfig>
): Record<string, VariableConfig> {
  const detected = new Map<string, { raw: string; isImage: boolean }>();

  for (const page of pages) {
    for (const el of page.elements) {
      if (el.type === 'text') {
        for (const run of el.runs) {
          for (const tag of extractTagsFromString(run.text)) {
            if (!detected.has(tag.key)) detected.set(tag.key, { raw: tag.raw, isImage: false });
          }
        }
      } else if (el.type === 'qr') {
        for (const tag of extractTagsFromString(el.content)) {
          if (!detected.has(tag.key)) detected.set(tag.key, { raw: tag.raw, isImage: false });
        }
      } else if (el.type === 'table') {
        if (el.dynamicMode === 'transcript' && el.dataKey) {
          const tKey = normalizeVariableKey(el.dataKey);
          if (tKey && !detected.has(tKey)) {
            detected.set(tKey, { raw: el.dataKey, isImage: false });
          }
        }
        for (const row of el.cells) {
          for (const cell of row) {
            for (const tag of extractTagsFromString(cell)) {
              if (!detected.has(tag.key)) detected.set(tag.key, { raw: tag.raw, isImage: false });
            }
          }
        }
      } else if (el.type === 'image' && el.mode === 'dynamic' && el.variableKey) {
        const key = normalizeVariableKey(el.variableKey);
        if (key) {
          detected.set(key, { raw: el.variableKey, isImage: true });
        }
      }
    }
  }

  const next: Record<string, VariableConfig> = { ...existing };

  for (const [key, meta] of detected.entries()) {
    if (!next[key]) {
      const isDateHint = key.includes('tanggal') || key.includes('tgl') || key.includes('date');
      const isCounterHint = key.includes('nomor') || key.includes('no_sertifikat');
      next[key] = {
        key,
        displayLabel: formatDisplayLabel(meta.raw),
        scope: 'recipient',
        required: !meta.isImage,
        type: meta.isImage ? 'image' : isCounterHint ? 'counter' : isDateHint ? 'date' : 'text',
        counterConfig: isCounterHint
          ? { prefix: 'NO. ', currentNumber: 1, digits: 3, suffix: '/2026' }
          : undefined,
        dateConfig: isDateHint ? { format: 'DD MMMM YYYY' } : undefined,
      };
    } else if (meta.isImage && next[key].type !== 'image') {
      next[key] = { ...next[key], type: 'image' };
    }
  }

  return next;
}

/**
 * Membangun kamus nilai terformat untuk 1 lembar sertifikat (menggabungkan Global,
 * Per Penerima, Counter otomatis dengan override, dan format Tanggal Indonesia).
 */
export function resolveCertificateValues(
  template: TemplateRecord,
  recipientValues: Record<string, string>,
  rowIndex = 0
): Record<string, string> {
  const resolved: Record<string, string> = {};

  for (const [key, cfg] of Object.entries(template.variables)) {
    let raw = cfg.scope === 'global' ? (cfg.globalValue ?? '') : (recipientValues[key] ?? '');

    if (cfg.type === 'counter' && cfg.counterConfig) {
      // Otomatis isi dari counter jika kosong, namun nilai eksplisit (misal dari Excel) menimpa
      if (!raw || raw.trim() === '') {
        raw = formatCounter(cfg.counterConfig, rowIndex);
      }
    } else if (cfg.type === 'date') {
      if (raw && raw.trim() !== '') {
        raw = formatIndonesianDate(raw, cfg.dateConfig?.format ?? 'DD MMMM YYYY');
      }
    }

    resolved[key] = raw;
  }

  // Sertakan juga key tambahan yang mungkin ada di recipientValues
  for (const [k, v] of Object.entries(recipientValues)) {
    const norm = normalizeVariableKey(k);
    if (norm && !(norm in resolved)) {
      resolved[norm] = v;
    }
  }

  return resolved;
}

/**
 * Menginterpolasi string yang berisi {{variabel}} secara case-insensitive.
 * Jika mode desain (preservePlaceholders = true), tag kosong dibiarkan tampil sebagai {{tag}}.
 */
export function interpolateString(
  text: string,
  values: Record<string, string>,
  preservePlaceholders = false
): string {
  if (!text) return '';
  return text.replace(VARIABLE_REGEX, (fullMatch, rawName: string) => {
    const key = normalizeVariableKey(rawName);
    const val = values[key];
    if (val !== undefined && val !== '') {
      return val;
    }
    return preservePlaceholders ? fullMatch : '';
  });
}

export function getActiveVariableKeys(template: TemplateRecord): Set<string> {
  const keys = new Set<string>();
  for (const page of template.pages) {
    for (const el of page.elements) {
      if (el.type === 'text') {
        el.runs.forEach((r) => extractTagsFromString(r.text).forEach((t) => keys.add(t.key)));
      } else if (el.type === 'qr') {
        extractTagsFromString(el.content).forEach((t) => keys.add(t.key));
      } else if (el.type === 'table') {
        if (el.dynamicMode === 'transcript' && el.dataKey) {
          const tKey = normalizeVariableKey(el.dataKey);
          if (tKey) keys.add(tKey);
        }
        el.cells.forEach((row) =>
          row.forEach((cell) => extractTagsFromString(cell).forEach((t) => keys.add(t.key)))
        );
      } else if (el.type === 'image' && el.mode === 'dynamic' && el.variableKey) {
        keys.add(normalizeVariableKey(el.variableKey));
      }
    }
  }
  return keys;
}
