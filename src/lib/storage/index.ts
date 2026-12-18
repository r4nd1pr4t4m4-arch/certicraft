import type { IStorageRepository } from '@/src/types/storage';
import { IndexedDBRepository } from './indexeddb-repo';

// Titik tukar tunggal menuju SupabaseRepository pada versi 2
export const storageRepo: IStorageRepository = new IndexedDBRepository();

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
