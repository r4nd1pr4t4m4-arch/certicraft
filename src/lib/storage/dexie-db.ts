import Dexie, { type Table } from 'dexie';
import type { AssetRecord, CustomFontRecord, TemplateRecord } from '@/src/types/template';
import type { SessionRecord } from '@/src/types/session';

export class CertiCraftDB extends Dexie {
  templates!: Table<TemplateRecord, string>;
  assets!: Table<AssetRecord, string>;
  fonts!: Table<CustomFontRecord, string>;
  sessions!: Table<SessionRecord, string>;

  constructor() {
    super('certicraft_v1_db');
    this.version(1).stores({
      templates: 'id, updatedAt, createdAt, name',
      assets: 'id, templateId, kind, createdAt',
      fonts: 'id, familyName, createdAt',
      sessions: 'templateId, updatedAt',
    });
  }
}

export const db = new CertiCraftDB();
