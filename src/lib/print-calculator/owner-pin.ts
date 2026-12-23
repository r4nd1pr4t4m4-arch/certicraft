/**
 * Utilitas proteksi PIN Mode Pemilik menggunakan Web Crypto API (SHA-256 + random salt).
 * PIN teks biasa tidak pernah disimpan ke Firestore maupun localStorage.
 */

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

export function generatePinSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic mixing if subtle crypto unavailable in non-secure context
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < data.length; i += 1) {
    h1 = Math.imul(h1 ^ data[i], 2654435761);
    h2 = Math.imul(h2 ^ data[i], 1597334677);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function createSaltedPinHash(
  pin: string
): Promise<{ hash: string; salt: string }> {
  const clean = pin.trim();
  const salt = generatePinSalt();
  const hash = await sha256Hex(`mc_owner_pin::${salt}::${clean}`);
  return { hash, salt };
}

export async function verifyOwnerPin(
  pin: string,
  storedHash: string,
  storedSalt: string
): Promise<boolean> {
  if (!storedHash || !storedSalt) return false;
  const clean = pin.trim();
  if (!clean) return false;
  const candidate = await sha256Hex(`mc_owner_pin::${storedSalt}::${clean}`);
  return candidate === storedHash;
}
