import type {
  AssetRecord,
  CustomFontRecord,
  LocalTemplateVersionRecord,
  TemplateRecord,
} from './template';
import type { SessionRecord, StorageUsageInfo } from './session';

/**
 * Kontrak penyimpanan abstrak (Repository Pattern).
 * v1: IndexedDBRepository (Dexie.js)
 * v2: SupabaseRepository (PostgreSQL + Storage Bucket) tanpa mengubah UI/Canvas.
 */
export interface IStorageRepository {
  // Templates
  listTemplates(): Promise<TemplateRecord[]>;
  getTemplate(id: string): Promise<TemplateRecord | undefined>;
  saveTemplate(template: TemplateRecord): Promise<void>;
  deleteTemplate(id: string): Promise<void>;
  duplicateTemplate(id: string): Promise<TemplateRecord | null>;

  // Template Version History (lokal IndexedDB)
  listTemplateVersions(templateId: string): Promise<LocalTemplateVersionRecord[]>;
  saveTemplateVersion(version: LocalTemplateVersionRecord): Promise<void>;
  deleteTemplateVersion(id: string): Promise<void>;

  // Assets
  getAsset(id: string): Promise<AssetRecord | undefined>;
  getAssetsByTemplate(templateId: string): Promise<AssetRecord[]>;
  saveAsset(asset: AssetRecord): Promise<void>;
  deleteAsset(id: string): Promise<void>;

  // Fonts (global browser library)
  listFonts(): Promise<CustomFontRecord[]>;
  getFont(id: string): Promise<CustomFontRecord | undefined>;
  getFontByFamily(familyName: string): Promise<CustomFontRecord | undefined>;
  saveFont(font: CustomFontRecord): Promise<void>;
  deleteFont(id: string): Promise<void>;

  // Sessions (auto-save data sementara per template)
  getSession(templateId: string): Promise<SessionRecord | undefined>;
  saveSession(session: SessionRecord): Promise<void>;
  deleteSession(templateId: string): Promise<void>;

  // Storage metrics
  getStorageUsage(): Promise<StorageUsageInfo>;
}
