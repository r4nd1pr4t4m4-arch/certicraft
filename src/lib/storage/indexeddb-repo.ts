import { db } from './dexie-db';
import type { IStorageRepository } from '@/src/types/storage';
import type {
  AssetRecord,
  CustomFontRecord,
  LocalTemplateVersionRecord,
  TemplateRecord,
} from '@/src/types/template';
import type { SessionRecord, StorageUsageInfo } from '@/src/types/session';

import { createId } from '@/src/lib/utils/id';

export class IndexedDBRepository implements IStorageRepository {
  async listTemplates(): Promise<TemplateRecord[]> {
    return db.templates.orderBy('updatedAt').reverse().toArray();
  }

  async getTemplate(id: string): Promise<TemplateRecord | undefined> {
    return db.templates.get(id);
  }

  async saveTemplate(template: TemplateRecord): Promise<void> {
    await db.templates.put({
      ...template,
      updatedAt: new Date().toISOString(),
    });
  }

  async deleteTemplate(id: string): Promise<void> {
    await db.transaction(
      'rw',
      [db.templates, db.assets, db.sessions, db.templateVersions],
      async () => {
        await db.templates.delete(id);
        await db.assets.where('templateId').equals(id).delete();
        await db.sessions.delete(id);
        await db.templateVersions.where('templateId').equals(id).delete();
      }
    );
  }

  async listTemplateVersions(templateId: string): Promise<LocalTemplateVersionRecord[]> {
    const items = await db.templateVersions.where('templateId').equals(templateId).toArray();
    return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async saveTemplateVersion(version: LocalTemplateVersionRecord): Promise<void> {
    await db.templateVersions.put(version);
  }

  async deleteTemplateVersion(id: string): Promise<void> {
    await db.templateVersions.delete(id);
  }

  async duplicateTemplate(id: string): Promise<TemplateRecord | null> {
    const original = await db.templates.get(id);
    if (!original) return null;

    const newId = createId();
    const now = new Date().toISOString();
    const assets = await db.assets.where('templateId').equals(id).toArray();
    const assetIdMap = new Map<string, string>();

    const clonedAssets: AssetRecord[] = assets.map((a) => {
      const nextAssetId = createId();
      assetIdMap.set(a.id, nextAssetId);
      return {
        ...a,
        id: nextAssetId,
        templateId: newId,
        createdAt: now,
      };
    });

    const remapAsset = (oldId?: string | null): string | null => {
      if (!oldId) return null;
      return assetIdMap.get(oldId) ?? oldId;
    };

    const clonedPages = original.pages.map((page) => ({
      ...page,
      id: createId(),
      background:
        page.background.type === 'asset'
          ? { ...page.background, assetId: remapAsset(page.background.assetId) || page.background.assetId }
          : { ...page.background },
      elements: page.elements.map((el) => {
        if (el.type === 'image' && el.assetId) {
          return { ...el, id: createId(), assetId: remapAsset(el.assetId) };
        }
        return { ...el, id: createId() };
      }),
    }));

    const duplicated: TemplateRecord = {
      ...structuredClone(original),
      id: newId,
      name: `${original.name} (Salinan)`,
      thumbnailAssetId: remapAsset(original.thumbnailAssetId),
      createdAt: now,
      updatedAt: now,
      pages: clonedPages,
    };

    await db.transaction('rw', db.templates, db.assets, async () => {
      await db.templates.put(duplicated);
      if (clonedAssets.length > 0) {
        await db.assets.bulkPut(clonedAssets);
      }
    });

    return duplicated;
  }

  async getAsset(id: string): Promise<AssetRecord | undefined> {
    return db.assets.get(id);
  }

  async getAssetsByTemplate(templateId: string): Promise<AssetRecord[]> {
    return db.assets.where('templateId').equals(templateId).toArray();
  }

  async saveAsset(asset: AssetRecord): Promise<void> {
    await db.assets.put(asset);
  }

  async deleteAsset(id: string): Promise<void> {
    await db.assets.delete(id);
  }

  async listFonts(): Promise<CustomFontRecord[]> {
    return db.fonts.orderBy('createdAt').reverse().toArray();
  }

  async getFont(id: string): Promise<CustomFontRecord | undefined> {
    return db.fonts.get(id);
  }

  async getFontByFamily(familyName: string): Promise<CustomFontRecord | undefined> {
    return db.fonts.where('familyName').equals(familyName).first();
  }

  async saveFont(font: CustomFontRecord): Promise<void> {
    await db.fonts.put(font);
  }

  async deleteFont(id: string): Promise<void> {
    await db.fonts.delete(id);
  }

  async getSession(templateId: string): Promise<SessionRecord | undefined> {
    return db.sessions.get(templateId);
  }

  async saveSession(session: SessionRecord): Promise<void> {
    await db.sessions.put({
      ...session,
      updatedAt: new Date().toISOString(),
    });
  }

  async deleteSession(templateId: string): Promise<void> {
    await db.sessions.delete(templateId);
  }

  async getStorageUsage(): Promise<StorageUsageInfo> {
    const [templates, assets, fonts, sessions] = await Promise.all([
      db.templates.toArray(),
      db.assets.toArray(),
      db.fonts.toArray(),
      db.sessions.toArray(),
    ]);

    const templatesBytes = templates.reduce((acc, t) => acc + JSON.stringify(t).length * 2, 0);
    const assetsBytes = assets.reduce((acc, a) => acc + (a.sizeBytes || a.blob?.size || 0), 0);
    const fontsBytes = fonts.reduce((acc, f) => acc + (f.sizeBytes || f.blob?.size || 0), 0);
    const sessionsBytes = sessions.reduce((acc, s) => {
      let bytes = JSON.stringify({
        mode: s.mode,
        singleValues: s.singleValues,
        bulkRows: s.bulkRows,
        columnMapping: s.columnMapping,
      }).length * 2;
      Object.values(s.singlePhotoAssets || {}).forEach((b) => {
        if (b && typeof b.size === 'number') bytes += b.size;
      });
      Object.values(s.bulkPhotoMap || {}).forEach((b) => {
        if (b && typeof b.size === 'number') bytes += b.size;
      });
      return acc + bytes;
    }, 0);

    let quotaBytes: number | null = null;
    let estimatedUsage: number | null = null;
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        quotaBytes = est.quota ?? null;
        estimatedUsage = est.usage ?? null;
      } catch {
        // Ignore browser restriction
      }
    }

    const totalCalculated = templatesBytes + assetsBytes + fontsBytes + sessionsBytes;
    return {
      usedBytes: Math.max(totalCalculated, estimatedUsage ?? 0),
      quotaBytes,
      breakdown: {
        templatesBytes,
        assetsBytes,
        fontsBytes,
        sessionsBytes,
      },
    };
  }
}
