import { storageRepo } from '@/src/lib/storage';
import type { CustomFontRecord } from '@/src/types/template';

const registeredCustomFonts = new Set<string>();

export async function registerCustomFontFace(font: CustomFontRecord): Promise<void> {
  if (registeredCustomFonts.has(font.familyName)) return;
  try {
    const buffer = await font.blob.arrayBuffer();
    const face = new FontFace(font.familyName, buffer);
    const loaded = await face.load();
    document.fonts.add(loaded);
    registeredCustomFonts.add(font.familyName);
  } catch (err) {
    console.warn(`Gagal memuat font kustom ${font.familyName}:`, err);
  }
}

export async function hydrateAllCustomFonts(): Promise<CustomFontRecord[]> {
  const fonts = await storageRepo.listFonts();
  await Promise.all(fonts.map((f) => registerCustomFontFace(f)));
  return fonts;
}

export async function uploadCustomFontFile(file: File): Promise<CustomFontRecord> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext !== 'ttf' && ext !== 'otf') {
    throw new Error('Format font harus .ttf atau .otf');
  }

  const baseName = file.name
    .replace(/\.(ttf|otf)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim();
  const familyName = baseName || `Font Kustom ${Date.now()}`;

  const existing = await storageRepo.getFontByFamily(familyName);
  const record: CustomFontRecord = {
    id: existing?.id ?? crypto.randomUUID(),
    familyName,
    fileName: file.name,
    format: ext === 'otf' ? 'opentype' : 'truetype',
    blob: file,
    sizeBytes: file.size,
    createdAt: new Date().toISOString(),
  };

  await registerCustomFontFace(record);
  await storageRepo.saveFont(record);
  return record;
}
