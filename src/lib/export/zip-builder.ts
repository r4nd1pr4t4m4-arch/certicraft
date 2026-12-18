import JSZip from 'jszip';
import type { TemplateRecord } from '@/src/types/template';
import type { RenderedSheetPage } from './render-pipeline';
import { buildRecipientBaseFilename, UniqueFilenameAllocator } from './filename';

/**
 * Membungkus seluruh hasil PNG ke dalam arsip .zip dengan pola nama file bervariabel,
 * sanitasi karakter ilegal, anti-duplikat _(2), dan sufiks _Halaman1/_Halaman2 jika 2 halaman.
 */
export async function buildPngZipBlob(
  template: TemplateRecord,
  renderedPages: RenderedSheetPage[],
  filenamePattern: string
): Promise<Blob> {
  const zip = new JSZip();
  const allocator = new UniqueFilenameAllocator();
  const isTwoPage = template.pages.length > 1;

  // Map recipientIndex -> allocated baseName so Page 1 and Page 2 share identical base + dedup number
  const recipientBaseMap = new Map<number, string>();
  const baseCounts = new Map<string, number>();

  for (const sheet of renderedPages) {
    let baseName = recipientBaseMap.get(sheet.recipientIndex);
    if (!baseName) {
      const rawBase = buildRecipientBaseFilename(
        filenamePattern,
        sheet.resolvedValues,
        sheet.recipientIndex
      );
      const count = baseCounts.get(rawBase.toLowerCase()) ?? 0;
      baseCounts.set(rawBase.toLowerCase(), count + 1);
      baseName = count === 0 ? rawBase : `${rawBase}_(${count + 1})`;
      recipientBaseMap.set(sheet.recipientIndex, baseName);
    }

    const pageSuffix = isTwoPage ? `_Halaman${sheet.pageIndex + 1}` : '';
    const finalName = isTwoPage
      ? `${baseName}${pageSuffix}.png`
      : allocator.allocate(baseName, 'png');

    zip.file(finalName, sheet.pngBytes);
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
