#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const bytesArgIndex = args.indexOf('--bytes');
const byteLength =
  bytesArgIndex !== -1 && Number.isInteger(Number(args[bytesArgIndex + 1]))
    ? Math.max(32, Math.min(128, Number(args[bytesArgIndex + 1])))
    : 32;

const salt = crypto.randomBytes(byteLength).toString('hex');

if (args.includes('--write-env')) {
  const envPath = path.resolve(process.cwd(), '.env');
  const line = `IP_LOCK_SALT=${salt}`;
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    if (/^IP_LOCK_SALT=.*$/m.test(content)) {
      fs.writeFileSync(envPath, content.replace(/^IP_LOCK_SALT=.*$/m, line), 'utf8');
    } else {
      const separator = content.endsWith('\n') || content.length === 0 ? '' : '\n';
      fs.writeFileSync(envPath, `${content}${separator}${line}\n`, 'utf8');
    }
  } else {
    fs.writeFileSync(envPath, `${line}\n`, 'utf8');
  }
  console.log('IP_LOCK_SALT berhasil ditulis ke file .env lokal.');
}

console.log(`IP_LOCK_SALT=${salt}`);
