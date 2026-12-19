import JSZip from 'jszip';
import type { AssetRecord, CustomFontRecord, TemplateRecord } from '@/src/types/template';
import { storageRepo } from '@/src/lib/storage';
import { collectTemplateFontFamilies } from './render-pipeline';
import { registerCustomFontFace } from '@/src/lib/fonts/font-registry';
import { sanitizeFilename } from './filename';
import { createId } from '@/src/lib/utils/id';

const ALLOWED_ASSET_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);
const MAX_CERTPACK_ASSETS = 200;
const MAX_CERTPACK_FONTS = 50;
const MAX_CERTPACK_ENTRY_BYTES = 50 * 1024 * 1024;

function parseSafeJson<T>(raw: string): T {
  return JSON.parse(raw, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  }) as T;
}

function isSafeArchivePath(filePath: unknown, requiredPrefix: string): filePath is string {
  if (typeof filePath !== 'string' || !filePath.startsWith(requiredPrefix)) return false;
  if (filePath.includes('..') || filePath.includes('\\') || filePath.startsWith('/')) return false;
  return true;
}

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

  const manifest = parseSafeJson<CertpackManifest>(await manifestFile.async('string'));
  if (!manifest || manifest.format !== 'certicraft-pack') {
    throw new Error('Format arsip tidak dikenali sebagai paket myCertiCraft (.certpack).');
  }

  const template = parseSafeJson<TemplateRecord>(await templateFile.async('string'));
  if (
    !template ||
    typeof template.id !== 'string' ||
    !template.id.trim() ||
    !Array.isArray(template.pages) ||
    template.pages.length === 0 ||
    !template.paper ||
    !Number.isFinite(template.paper.logicalWidth) ||
    !Number.isFinite(template.paper.logicalHeight) ||
    template.paper.logicalWidth <= 0 ||
    template.paper.logicalHeight <= 0
  ) {
    throw new Error('Struktur template.json rusak atau tidak lengkap.');
  }

  const rawAssets = Array.isArray(manifest.assets) ? manifest.assets.slice(0, MAX_CERTPACK_ASSETS) : [];
  const assets: InspectedCertpack['assets'] = [];
  for (const meta of rawAssets) {
    if (!meta || !isSafeArchivePath(meta.filePath, 'assets/')) continue;
    const f = zip.file(meta.filePath);
    if (f) {
      const ab = await f.async('arraybuffer');
      if (ab.byteLength === 0 || ab.byteLength > MAX_CERTPACK_ENTRY_BYTES) continue;
      const safeMime = ALLOWED_ASSET_MIMES.has(meta.mimeType) ? meta.mimeType : 'image/png';
      assets.push({
        meta: { ...meta, mimeType: safeMime },
        blob: new Blob([ab], { type: safeMime }),
      });
    }
  }

  const rawFonts = Array.isArray(manifest.fonts) ? manifest.fonts.slice(0, MAX_CERTPACK_FONTS) : [];
  const fonts: InspectedCertpack['fonts'] = [];
  for (const meta of rawFonts) {
    if (!meta || !isSafeArchivePath(meta.filePath, 'fonts/')) continue;
    const f = zip.file(meta.filePath);
    if (f) {
      const ab = await f.async('arraybuffer');
      if (ab.byteLength === 0 || ab.byteLength > MAX_CERTPACK_ENTRY_BYTES) continue;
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

  const nextTemplateId = isCopy ? createId() : pack.template.id;
  const assetIdMap = new Map<string, string>();
  const keptAssetIds = new Set<string>();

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
    const newAssetId = isCopy ? createId() : aItem.meta.id;
    assetIdMap.set(aItem.meta.id, newAssetId);
    keptAssetIds.add(newAssetId);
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

  // Bersihkan aset yatim saat menimpa template lama agar IndexedDB tidak membengkak
  if (!isCopy && pack.existingTemplate) {
    const previousAssets = await storageRepo.getAssetsByTemplate(nextTemplateId);
    for (const oldAsset of previousAssets) {
      if (!keptAssetIds.has(oldAsset.id)) {
        await storageRepo.deleteAsset(oldAsset.id);
      }
    }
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
      id: isCopy ? createId() : page.id,
      background:
        page.background.type === 'asset'
          ? { ...page.background, assetId: remap(page.background.assetId) || page.background.assetId }
          : page.background,
      elements: page.elements.map((el) => {
        if (el.type === 'image' && el.assetId) {
          return { ...el, id: isCopy ? createId() : el.id, assetId: remap(el.assetId) };
        }
        return { ...el, id: isCopy ? createId() : el.id };
      }),
    })),
  };

  await storageRepo.saveTemplate(finalTemplate);
  return finalTemplate;
}
