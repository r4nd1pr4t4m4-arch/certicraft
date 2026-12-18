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

  for (const sheet of renderedPages) {
    let baseName = recipientBaseMap.get(sheet.recipientIndex);
    if (!baseName) {
      const rawBase = buildRecipientBaseFilename(
        filenamePattern,
        sheet.resolvedValues,
        sheet.recipientIndex
      );
      baseName = allocator.allocateBase(rawBase);
      recipientBaseMap.set(sheet.recipientIndex, baseName);
    }

    const pageSuffix = isTwoPage ? `_Halaman${sheet.pageIndex + 1}` : '';
    const finalName = allocator.allocate(baseName, 'png', pageSuffix);

    zip.file(finalName, sheet.pngBytes);
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
