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
  private usedBases = new Set<string>();
  private usedFiles = new Set<string>();

  allocateBase(baseName: string): string {
    const cleanBase = baseName || 'Sertifikat';
    if (!this.usedBases.has(cleanBase.toLowerCase())) {
      this.usedBases.add(cleanBase.toLowerCase());
      return cleanBase;
    }
    let counter = 2;
    let candidate = `${cleanBase}_(${counter})`;
    while (this.usedBases.has(candidate.toLowerCase())) {
      counter += 1;
      candidate = `${cleanBase}_(${counter})`;
    }
    this.usedBases.add(candidate.toLowerCase());
    return candidate;
  }

  allocate(baseName: string, extension: string, pageSuffix = ''): string {
    const cleanBase = baseName || 'Sertifikat';
    const makeName = (suffixNum?: number) =>
      suffixNum ? `${cleanBase}_(${suffixNum})${pageSuffix}.${extension}` : `${cleanBase}${pageSuffix}.${extension}`;

    let candidate = makeName();
    let counter = 2;
    while (this.usedFiles.has(candidate.toLowerCase())) {
      candidate = makeName(counter);
      counter += 1;
    }
    this.usedFiles.add(candidate.toLowerCase());
    return candidate;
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
