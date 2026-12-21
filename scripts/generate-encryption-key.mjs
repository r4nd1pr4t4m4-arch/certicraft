import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates a cryptographically strong 256-bit (32-byte) key encoded as base64url
 * for AES-256-GCM server-side encryption of BYOK WhatsApp Gateway credentials.
 *
 * Usage:
 *   node scripts/generate-encryption-key.mjs            # print key only
 *   node scripts/generate-encryption-key.mjs --write-env # write/update INTEGRATION_ENCRYPTION_KEY in .env
 */
const key = crypto.randomBytes(32).toString('base64url');
const shouldWriteEnv = process.argv.includes('--write-env');

if (shouldWriteEnv) {
  const envPath = path.resolve(process.cwd(), '.env');
  const exists = fs.existsSync(envPath);
  const current = exists ? fs.readFileSync(envPath, 'utf8') : '';
  const line = `INTEGRATION_ENCRYPTION_KEY=${key}`;

  if (/^INTEGRATION_ENCRYPTION_KEY=.*$/m.test(current)) {
    const updated = current.replace(/^INTEGRATION_ENCRYPTION_KEY=.*$/m, line);
    fs.writeFileSync(envPath, updated, { encoding: 'utf8', mode: 0o600 });
    console.log('Updated INTEGRATION_ENCRYPTION_KEY in .env');
  } else {
    const prefix = current && !current.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(envPath, `${current}${prefix}${line}\n`, { encoding: 'utf8', mode: 0o600 });
    console.log('Appended INTEGRATION_ENCRYPTION_KEY to .env');
  }
}

console.log(`INTEGRATION_ENCRYPTION_KEY=${key}`);
