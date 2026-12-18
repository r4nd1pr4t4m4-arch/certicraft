import { interpolateString } from '@/src/lib/variables/parser';

export function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120);
  return cleaned || 'Sertifikat';
}

export function buildRecipientBaseFilename(
  pattern: string,
  resolvedValues: Record<string, string>,
  fallbackIndex: number
): string {
  const interpolated = interpolateString(pattern || 'Sertifikat_{{nama_peserta}}', resolvedValues, false);
  const sanitized = sanitizeFilename(interpolated);
  return sanitized || `Sertifikat_${fallbackIndex + 1}`;
}

export class UniqueFilenameAllocator {
  private counts = new Map<string, number>();

  allocate(baseName: string, extension: string, pageSuffix = ''): string {
    const key = `${baseName.toLowerCase()}${pageSuffix.toLowerCase()}.${extension.toLowerCase()}`;
    const current = this.counts.get(key) ?? 0;
    this.counts.set(key, current + 1);
    if (current === 0) {
      return `${baseName}${pageSuffix}.${extension}`;
    }
    return `${baseName}_(${current + 1})${pageSuffix}.${extension}`;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
