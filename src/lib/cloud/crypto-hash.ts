/**
 * Menghasilkan hash SHA-256 deterministik (hex lowercase 64 karakter) untuk pencarian portal privat anti-scraping.
 * Jika accessCode diberikan (portal dengan Kode Akses Acara wajib), hash ikut mengikat accessCode tersebut.
 */
export async function computePortalLookupHash(
  portalSlug: string,
  rawQuery: string,
  accessCode?: string
): Promise<string> {
  const normalized = rawQuery.trim().toLowerCase().replace(/\s+/g, ' ');
  const normalizedCode = (accessCode || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const payload = normalizedCode
    ? `${portalSlug.trim().toLowerCase()}::${normalizedCode}::${normalized}`
    : `${portalSlug.trim().toLowerCase()}::${normalized}`;
  const data = new TextEncoder().encode(payload);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback non-subtle deterministic hex (for unusual insecure test origins)
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fb_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function generateVerificationCode(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  const bytes = new Uint8Array(7);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  for (let i = 0; i < bytes.length; i++) {
    rand += alphabet[bytes[i] % alphabet.length];
  }
  return `MCC-${year}-${rand}`;
}

export function generateReferralCodeFromName(displayName: string, uid: string): string {
  const prefix = displayName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5)
    .padEnd(3, 'M');
  const suffix = uid
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  return `${prefix}${suffix}`;
}

export function slugifyPortalName(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${base || 'acara'}-${rand}`;
}

function resolvePublicOrigin(customDomain?: string): string {
  const cleanDomain = (customDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (cleanDomain && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)) {
    return `https://${cleanDomain}`;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function buildVerifyUrl(code: string, customDomain?: string): string {
  return `${resolvePublicOrigin(customDomain)}/verify/${encodeURIComponent(code)}`;
}

export function buildPortalUrl(slug: string, customDomain?: string): string {
  return `${resolvePublicOrigin(customDomain)}/portal/${encodeURIComponent(slug)}`;
}

export function buildClaimUrl(slug: string, customDomain?: string): string {
  return `${resolvePublicOrigin(customDomain)}/klaim/${encodeURIComponent(slug)}`;
}
