import { StaticCanvas } from 'fabric';
import type { TemplateRecord } from '@/src/types/template';
import { storageRepo } from '@/src/lib/storage';
import { computeExportMultiplier } from '@/src/lib/canvas/coordinate-math';
import { renderPageToFabricCanvas } from '@/src/lib/canvas/fabric-compiler';
import { ensureFontsLoaded } from '@/src/lib/fonts/curated-fonts';
import { hydrateAllCustomFonts } from '@/src/lib/fonts/font-registry';
import { resolveCertificateValues } from '@/src/lib/variables/parser';
import { resolveBulkPhotoBlob } from '@/src/lib/excel/validator';

export const MAX_BATCH_SIZE = 10;

export interface ExportRecipientInput {
  rowIndex: number;
  values: Record<string, string>;
  directPhotoBlobs?: Record<string, Blob>; // For single mode
  bulkPhotoMap?: Record<string, Blob>; // For bulk mode
}

export interface RenderedSheetPage {
  recipientIndex: number;
  pageIndex: number;
  pngBytes: Uint8Array;
  resolvedValues: Record<string, string>;
}

export interface RenderProgressEvent {
  current: number;
  total: number;
  label: string;
}

function yieldMicroFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function collectTemplateFontFamilies(template: TemplateRecord): string[] {
  const families = new Set<string>();
  for (const page of template.pages) {
    for (const el of page.elements) {
      if (el.type === 'text' || el.type === 'table') {
        if (el.fontFamily) families.add(el.fontFamily);
      }
    }
  }
  return Array.from(families);
}

/**
 * Merender daftar penerima (1 lembar atau 1 batch maks. 10 peserta) dalam urutan duplex
 * (Hal 1 A → Hal 2 A → Hal 1 B → Hal 2 B) dengan dispose() per lembar & font gate.
 */
export async function renderRecipientsBatch(
  template: TemplateRecord,
  recipients: ExportRecipientInput[],
  targetDpi: 150 | 300,
  onProgress?: (ev: RenderProgressEvent) => void,
  extraAssetUrls?: Record<string, string>
): Promise<RenderedSheetPage[]> {
  // 1. Font Gate: pastikan seluruh Google Fonts & Custom Fonts telah siap
  await hydrateAllCustomFonts();
  await ensureFontsLoaded(collectTemplateFontFamilies(template));

  // 2. Muat seluruh aset template dari IndexedDB ke ObjectURL + gabungkan inline cloud assets bila ada
  const templateAssets = await storageRepo.getAssetsByTemplate(template.id);
  const assetUrls: Record<string, string> = { ...(extraAssetUrls ?? {}) };
  const localObjectUrls: string[] = [];
  for (const a of templateAssets) {
    const objUrl = URL.createObjectURL(a.blob);
    assetUrls[a.id] = objUrl;
    localObjectUrls.push(objUrl);
  }

  const multiplier = computeExportMultiplier(template.paper, targetDpi);
  const totalPagesToRender = recipients.length * template.pages.length;
  let renderedCount = 0;
  const results: RenderedSheetPage[] = [];

  try {
    for (let i = 0; i < recipients.length; i++) {
      const rec = recipients[i];
      const resolvedValues = resolveCertificateValues(template, rec.values, rec.rowIndex);

      // Siapkan foto dinamis peserta ini
      const dynamicPhotoUrls: Record<string, string> = {};
      const tempUrlsToRevoke: string[] = [];

      for (const v of Object.values(template.variables)) {
        if (v.type !== 'image') continue;
        let blob: Blob | undefined;
        if (rec.directPhotoBlobs && rec.directPhotoBlobs[v.key]) {
          blob = rec.directPhotoBlobs[v.key];
        } else if (rec.bulkPhotoMap) {
          const filename = rec.values[v.key] || resolvedValues[v.key];
          blob = resolveBulkPhotoBlob(filename, rec.bulkPhotoMap);
        }
        if (blob) {
          const u = URL.createObjectURL(blob);
          dynamicPhotoUrls[v.key] = u;
          tempUrlsToRevoke.push(u);
        }
      }

      try {
        // Urutan duplex: Hal 1 peserta ini → Hal 2 peserta ini
        for (const page of template.pages) {
          renderedCount++;
          onProgress?.({
            current: renderedCount,
            total: totalPagesToRender,
            label: `Merender Peserta ${i + 1}/${recipients.length} (Hal. ${page.index + 1})`,
          });

          const offCanvas = new StaticCanvas(undefined, {
            width: template.paper.logicalWidth,
            height: template.paper.logicalHeight,
            enableRetinaScaling: false,
          });

          try {
            await renderPageToFabricCanvas(offCanvas, page, {
              values: resolvedValues,
              preservePlaceholders: false,
              assetUrls,
              dynamicPhotoUrls,
              paper: template.paper,
              interactive: false,
            });

            const dataUrl = offCanvas.toDataURL({
              format: 'png',
              multiplier,
            });
            const pngBytes = dataUrlToUint8Array(dataUrl);

            results.push({
              recipientIndex: rec.rowIndex,
              pageIndex: page.index,
              pngBytes,
              resolvedValues,
            });
          } finally {
            // Bebaskan RAM segera per lembar
            offCanvas.dispose();
          }

          await yieldMicroFrame();
        }
      } finally {
        tempUrlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
      }
    }
  } finally {
    localObjectUrls.forEach((u) => URL.revokeObjectURL(u));
  }

  return results;
}

/**
 * Merender thumbnail cepat halaman 1 atau 2 untuk Dashboard kartu template.
 */
export async function renderTemplateThumbnailBlob(
  template: TemplateRecord,
  pageIndex = 0
): Promise<Blob | null> {
  try {
    await hydrateAllCustomFonts();
    await ensureFontsLoaded(collectTemplateFontFamilies(template));

    const templateAssets = await storageRepo.getAssetsByTemplate(template.id);
    const assetUrls: Record<string, string> = {};
    for (const a of templateAssets) {
      assetUrls[a.id] = URL.createObjectURL(a.blob);
    }

    const page = template.pages[pageIndex] ?? template.pages[0];
    if (!page) return null;

    const offCanvas = new StaticCanvas(undefined, {
      width: template.paper.logicalWidth,
      height: template.paper.logicalHeight,
      enableRetinaScaling: false,
    });

    try {
      const resolved = resolveCertificateValues(template, {}, 0);
      await renderPageToFabricCanvas(offCanvas, page, {
        values: resolved,
        preservePlaceholders: true,
        assetUrls,
        dynamicPhotoUrls: {},
        paper: template.paper,
        interactive: false,
      });

      const multiplier = 420 / Math.max(template.paper.logicalWidth, template.paper.logicalHeight);
      const dataUrl = offCanvas.toDataURL({ format: 'jpeg', quality: 0.82, multiplier });
      const res = await fetch(dataUrl);
      return await res.blob();
    } finally {
      offCanvas.dispose();
      Object.values(assetUrls).forEach((u) => URL.revokeObjectURL(u));
    }
  } catch {
    return null;
  }
}
