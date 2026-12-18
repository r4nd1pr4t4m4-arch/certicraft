import JSZip from 'jszip';
import type { AssetRecord, CustomFontRecord, TemplateRecord } from '@/src/types/template';
import { storageRepo } from '@/src/lib/storage';
import { collectTemplateFontFamilies } from './render-pipeline';
import { registerCustomFontFace } from '@/src/lib/fonts/font-registry';
import { sanitizeFilename } from './filename';

interface CertpackManifest {
  format: 'certicraft-pack';
  schemaVersion: number;
  exportedAt: string;
  assets: Array<{
    id: string;
    filePath: string;
    kind: AssetRecord['kind'];
    mimeType: string;
    width: number;
    height: number;
  }>;
  fonts: Array<{
    id: string;
    familyName: string;
    fileName: string;
    format: CustomFontRecord['format'];
    filePath: string;
  }>;
}

export interface InspectedCertpack {
  manifest: CertpackManifest;
  template: TemplateRecord;
  assets: Array<{ meta: CertpackManifest['assets'][number]; blob: Blob }>;
  fonts: Array<{ meta: CertpackManifest['fonts'][number]; blob: Blob }>;
  existingTemplate: TemplateRecord | null;
}

function extFromMime(mime: string): string {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('svg')) return 'svg';
  return 'png';
}

/**
 * Mengekspor template menjadi file .certpack (ZIP self-contained: manifest + template + aset + font kustom terpakai).
 * Data peserta (session) TIDAK disertakan; globalValue tetap disimpan.
 */
export async function buildCertpackBlob(templateId: string): Promise<{ blob: Blob; filename: string }> {
  const template = await storageRepo.getTemplate(templateId);
  if (!template) throw new Error('Template tidak ditemukan');

  const zip = new JSZip();

  // Kumpulkan assetId yang benar-benar dipakai oleh template
  const referencedAssetIds = new Set<string>();
  if (template.thumbnailAssetId) referencedAssetIds.add(template.thumbnailAssetId);
  for (const page of template.pages) {
    if (page.background.type === 'asset' && page.background.assetId) {
      referencedAssetIds.add(page.background.assetId);
    }
    for (const el of page.elements) {
      if (el.type === 'image' && el.mode === 'static' && el.assetId) {
        referencedAssetIds.add(el.assetId);
      }
    }
  }

  const manifestAssets: CertpackManifest['assets'] = [];
  for (const assetId of referencedAssetIds) {
    const asset = await storageRepo.getAsset(assetId);
    if (!asset) continue;
    const ext = extFromMime(asset.mimeType);
    const filePath = `assets/${asset.id}.${ext}`;
    zip.file(filePath, asset.blob);
    manifestAssets.push({
      id: asset.id,
      filePath,
      kind: asset.kind,
      mimeType: asset.mimeType,
      width: asset.width,
      height: asset.height,
    });
  }

  // Kumpulkan hanya custom font yang dipakai di template ini
  const usedFamilies = new Set(collectTemplateFontFamilies(template));
  const allCustomFonts = await storageRepo.listFonts();
  const manifestFonts: CertpackManifest['fonts'] = [];

  for (const font of allCustomFonts) {
    if (!usedFamilies.has(font.familyName)) continue;
    const ext = font.format === 'opentype' ? 'otf' : 'ttf';
    const filePath = `fonts/${font.id}.${ext}`;
    zip.file(filePath, font.blob);
    manifestFonts.push({
      id: font.id,
      familyName: font.familyName,
      fileName: font.fileName,
      format: font.format,
      filePath,
    });
  }

  const manifest: CertpackManifest = {
    format: 'certicraft-pack',
    schemaVersion: template.schemaVersion || 1,
    exportedAt: new Date().toISOString(),
    assets: manifestAssets,
    fonts: manifestFonts,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('template.json', JSON.stringify(template, null, 2));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `${sanitizeFilename(template.name)}.certpack`;
  return { blob, filename };
}

/**
 * Membaca paket .certpack dan memeriksa konflik duplikat UUID template di IndexedDB.
 */
export async function inspectCertpackFile(file: File): Promise<InspectedCertpack> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  const templateFile = zip.file('template.json');

  if (!manifestFile || !templateFile) {
    throw new Error('File .certpack tidak valid (manifest.json atau template.json tidak ditemukan).');
  }

  const manifest = JSON.parse(await manifestFile.async('string')) as CertpackManifest;
  if (manifest.format !== 'certicraft-pack') {
    throw new Error('Format arsip tidak dikenali sebagai paket CertiCraft (.certpack).');
  }

  const template = JSON.parse(await templateFile.async('string')) as TemplateRecord;
  if (!template.id || !Array.isArray(template.pages)) {
    throw new Error('Struktur template.json rusak atau tidak lengkap.');
  }

  const assets: InspectedCertpack['assets'] = [];
  for (const meta of manifest.assets ?? []) {
    const f = zip.file(meta.filePath);
    if (f) {
      const ab = await f.async('arraybuffer');
      assets.push({ meta, blob: new Blob([ab], { type: meta.mimeType }) });
    }
  }

  const fonts: InspectedCertpack['fonts'] = [];
  for (const meta of manifest.fonts ?? []) {
    const f = zip.file(meta.filePath);
    if (f) {
      const ab = await f.async('arraybuffer');
      fonts.push({ meta, blob: new Blob([ab]) });
    }
  }

  const existingTemplate = (await storageRepo.getTemplate(template.id)) ?? null;

  return {
    manifest,
    template,
    assets,
    fonts,
    existingTemplate,
  };
}

/**
 * Menyimpan paket .certpack ke IndexedDB.
 * strategy: 'overwrite' (timpa yang lama) atau 'copy' (buat salinan baru dengan UUID baru).
 */
export async function commitCertpackImport(
  pack: InspectedCertpack,
  strategy: 'overwrite' | 'copy'
): Promise<TemplateRecord> {
  const now = new Date().toISOString();
  const isCopy = strategy === 'copy';

  const nextTemplateId = isCopy ? crypto.randomUUID() : pack.template.id;
  const assetIdMap = new Map<string, string>();

  // 1. Simpan custom fonts (reuse jika familyName sudah ada di browser)
  for (const fItem of pack.fonts) {
    const existing = await storageRepo.getFontByFamily(fItem.meta.familyName);
    const fontRec: CustomFontRecord = {
      id: existing?.id ?? fItem.meta.id,
      familyName: fItem.meta.familyName,
      fileName: fItem.meta.fileName,
      format: fItem.meta.format,
      blob: fItem.blob,
      sizeBytes: fItem.blob.size,
      createdAt: existing?.createdAt ?? now,
    };
    await storageRepo.saveFont(fontRec);
    await registerCustomFontFace(fontRec);
  }

  // 2. Simpan assets
  for (const aItem of pack.assets) {
    const newAssetId = isCopy ? crypto.randomUUID() : aItem.meta.id;
    assetIdMap.set(aItem.meta.id, newAssetId);
    const assetRec: AssetRecord = {
      id: newAssetId,
      templateId: nextTemplateId,
      kind: aItem.meta.kind,
      mimeType: aItem.meta.mimeType,
      width: aItem.meta.width,
      height: aItem.meta.height,
      blob: aItem.blob,
      sizeBytes: aItem.blob.size,
      createdAt: now,
    };
    await storageRepo.saveAsset(assetRec);
  }

  const remap = (oldId?: string | null): string | null => {
    if (!oldId) return null;
    return assetIdMap.get(oldId) ?? oldId;
  };

  // 3. Simpan template
  const finalTemplate: TemplateRecord = {
    ...structuredClone(pack.template),
    id: nextTemplateId,
    name: isCopy && pack.existingTemplate ? `${pack.template.name} (Impor)` : pack.template.name,
    thumbnailAssetId: remap(pack.template.thumbnailAssetId),
    updatedAt: now,
    createdAt: isCopy ? now : pack.template.createdAt,
    pages: pack.template.pages.map((page) => ({
      ...page,
      id: isCopy ? crypto.randomUUID() : page.id,
      background:
        page.background.type === 'asset'
          ? { ...page.background, assetId: remap(page.background.assetId) || page.background.assetId }
          : page.background,
      elements: page.elements.map((el) => {
        if (el.type === 'image' && el.assetId) {
          return { ...el, id: isCopy ? crypto.randomUUID() : el.id, assetId: remap(el.assetId) };
        }
        return { ...el, id: isCopy ? crypto.randomUUID() : el.id };
      }),
    })),
  };

  await storageRepo.saveTemplate(finalTemplate);
  return finalTemplate;
}
