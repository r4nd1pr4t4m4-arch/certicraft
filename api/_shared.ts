import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import nodemailer from 'nodemailer';

export interface ApiRequest {
  method?: string;
  url?: string;
  query?: Record<string, unknown>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export interface ApiResponse {
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => unknown;
  statusCode?: number;
  setHeader: (name: string, value: string) => unknown;
  end?: (chunk?: string) => unknown;
}

function sendJson(res: ApiResponse, statusCode: number, body: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (typeof res.status === 'function') {
    const next = res.status(statusCode);
    if (typeof next.json === 'function') {
      next.json(body);
      return;
    }
  }
  res.statusCode = statusCode;
  if (typeof res.end === 'function') {
    res.end(JSON.stringify(body));
  }
}

const DEFAULT_FIREBASE_PROJECT_ID = 'laughing-notch-j3x0l';

function loadFirebaseProjectId(): string {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && typeof parsed.projectId === 'string') {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // fallback below
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function loadFirebaseDatabaseId(): string {
  const fromEnv = (process.env.FIREBASE_DATABASE_ID || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        firestoreDatabaseId?: string;
      };
      if (parsed.firestoreDatabaseId && typeof parsed.firestoreDatabaseId === 'string') {
        return parsed.firestoreDatabaseId.trim();
      }
    }
  } catch {
    // fallback below
  }
  return '(default)';
}

const FIREBASE_DATABASE_ID = loadFirebaseDatabaseId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Failed to fetch Google x509 certificates.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGooglePublicCerts();
    let certPem = certs[header.kid];
    if (!certPem) {
      certCache = null;
      const refreshed = await getGooglePublicCerts();
      certPem = refreshed[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, base64UrlToBuffer(sigB64));
    if (!signatureValid) return null;

    const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

function getHeaderString(req: ApiRequest, name: string): string {
  const val = req.headers[name] ?? req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

export function getTrustedClientIp(req: ApiRequest): string {
  // On Vercel, x-vercel-forwarded-for and x-real-ip are set and overwritten by the trusted edge proxy.
  if (process.env.VERCEL === '1') {
    const vercelFwd = getHeaderString(req, 'x-vercel-forwarded-for');
    if (vercelFwd) {
      const first = vercelFwd.split(',')[0]?.trim();
      if (first) return first.replace(/^::ffff:/, '');
    }
    const realIp = getHeaderString(req, 'x-real-ip').trim();
    if (realIp) return realIp.replace(/^::ffff:/, '');
  }
  // On Express (trust proxy = 1), req.ip is derived safely without accepting spoofed leftmost X-Forwarded-For.
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').trim() || 'unknown';
}

function parseJsonBody(req: ApiRequest): Record<string, unknown> {
  if (!req.body) return {};
  if (Buffer.isBuffer(req.body)) {
    try {
      const parsed = JSON.parse(req.body.toString('utf8'));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
}

// Lightweight per-IP sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(req: ApiRequest, maxRequests = 45, windowMs = 60_000): boolean {
  const now = Date.now();
  const key = getTrustedClientIp(req);
  const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) return false;

  timestamps.push(now);
  rateBuckets.set(key, timestamps);

  if (rateBuckets.size > 2000) {
    for (const [ip, list] of rateBuckets.entries()) {
      const recent = list.filter((t) => now - t < windowMs);
      if (recent.length === 0) rateBuckets.delete(ip);
      else rateBuckets.set(ip, recent);
    }
  }
  return true;
}

export function setSecurityHeaders(res: ApiResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

export function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const midtransProd =
    String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';
  return {
    configured: Boolean(serverKey && clientKey),
    serverKey,
    clientKey,
    isProduction: midtransProd,
    snapApiUrl: midtransProd
      ? 'https://app.midtrans.com/snap/v1/transactions'
      : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    coreApiUrl: midtransProd
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com',
    snapJsUrl: midtransProd
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js',
  };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const SERVER_IP_LOCK_SALT =
  (process.env.IP_LOCK_SALT || '').trim() || crypto.randomBytes(32).toString('hex');

async function authenticateRequest(
  req: ApiRequest,
  res: ApiResponse
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = getHeaderString(req, 'authorization');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    sendJson(res, 401, { error: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.' });
    return null;
  }
  const verified = await verifyFirebaseIdToken(match[1].trim());
  if (!verified || !verified.emailVerified) {
    sendJson(res, 401, { error: 'Token sesi tidak valid atau email belum terverifikasi.' });
    return null;
  }
  return verified;
}

export function handleMidtransStatus(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const cfg = getMidtransConfig();
  sendJson(res, 200, {
    configured: cfg.configured,
    isProduction: cfg.isProduction,
    clientKey: cfg.configured ? cfg.clientKey : null,
    snapJsUrl: cfg.snapJsUrl,
  });
}

export async function handleMidtransCreateSnap(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req)) {
    sendJson(res, 429, {
      error: 'Terlalu banyak permintaan dari jaringan Anda. Coba lagi sebentar lagi.',
    });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const cfg = getMidtransConfig();
  if (!cfg.configured) {
    sendJson(res, 503, {
      configured: false,
      error:
        'Midtrans Server Key belum dikonfigurasi pada Environment Variables server (MIDTRANS_SERVER_KEY & MIDTRANS_CLIENT_KEY). Gunakan Konfirmasi Manual atau Saldo Akun.',
    });
    return;
  }

  const body = parseJsonBody(req);
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const grossAmount = Number(body.grossAmount);
  const itemName =
    typeof body.itemName === 'string'
      ? body.itemName.trim().slice(0, 50)
      : 'Paket myCertiCraft';
  const customerName =
    typeof body.customerName === 'string'
      ? body.customerName.trim().slice(0, 100)
      : 'Pelanggan myCertiCraft';
  const customerEmail =
    user.email ||
    (typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 160) : '');

  if (!orderId || !/^[a-zA-Z0-9_-]{4,64}$/.test(orderId)) {
    sendJson(res, 400, { error: 'Format orderId tidak valid.' });
    return;
  }
  if (!Number.isFinite(grossAmount) || grossAmount < 1000 || grossAmount > 100_000_000) {
    sendJson(res, 400, { error: 'Nominal pembayaran Midtrans minimal Rp 1.000.' });
    return;
  }

  // Resolve trusted public origin for Midtrans Snap redirection URLs
  const originHeader = getHeaderString(req, 'origin').trim();
  const hostHeader = getHeaderString(req, 'x-forwarded-host').trim() || getHeaderString(req, 'host').trim();
  const protoHeader = getHeaderString(req, 'x-forwarded-proto').trim() || 'https';
  let safeOrigin = '';
  if (/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(originHeader)) {
    safeOrigin = originHeader;
  } else if (hostHeader && /^[a-zA-Z0-9.-]+(:\d+)?$/.test(hostHeader)) {
    safeOrigin = `${protoHeader === 'http' ? 'http' : 'https'}://${hostHeader}`;
  } else if (process.env.APP_URL && /^https?:\/\//.test(process.env.APP_URL)) {
    safeOrigin = process.env.APP_URL.replace(/\/+$/, '');
  }

  const authHeader = Buffer.from(`${cfg.serverKey}:`).toString('base64');
  try {
    const midtransRes = await fetch(cfg.snapApiUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: orderId,
          gross_amount: Math.round(grossAmount),
        },
        item_details: [
          {
            id: orderId.slice(0, 32),
            price: Math.round(grossAmount),
            quantity: 1,
            name: itemName,
          },
        ],
        customer_details: {
          first_name: customerName,
          email: customerEmail || undefined,
        },
        ...(safeOrigin
          ? {
              callbacks: {
                finish: `${safeOrigin}/payment/success`,
                error: `${safeOrigin}/payment/failed`,
              },
            }
          : {}),
      }),
    });

    const payload = (await midtransRes.json()) as {
      token?: string;
      redirect_url?: string;
      error_messages?: string[];
    };

    if (!midtransRes.ok || !payload.token) {
      sendJson(res, 502, {
        error: payload.error_messages?.join('; ') || 'Midtrans menolak pembuatan transaksi.',
      });
      return;
    }

    sendJson(res, 200, {
      token: payload.token,
      redirectUrl: payload.redirect_url || null,
      clientKey: cfg.clientKey,
      snapJsUrl: cfg.snapJsUrl,
    });
  } catch {
    sendJson(res, 502, { error: 'Gagal menghubungi server Midtrans.' });
  }
}

export function handleMidtransWebhook(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const cfg = getMidtransConfig();
  if (!cfg.configured) {
    sendJson(res, 503, { error: 'Midtrans webhook belum dikonfigurasi.' });
    return;
  }

  const body = parseJsonBody(req);
  const orderId = typeof body.order_id === 'string' ? body.order_id : '';
  const statusCode = typeof body.status_code === 'string' ? body.status_code : '';
  const grossAmount = typeof body.gross_amount === 'string' ? body.gross_amount : '';
  const signatureKey = typeof body.signature_key === 'string' ? body.signature_key : '';

  if (!orderId || !statusCode || !grossAmount || !signatureKey) {
    sendJson(res, 400, { error: 'Payload webhook tidak lengkap.' });
    return;
  }

  const expectedSig = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${cfg.serverKey}`)
    .digest('hex');

  if (!timingSafeHexEqual(expectedSig, signatureKey)) {
    sendJson(res, 403, { error: 'Tanda tangan Midtrans tidak valid.' });
    return;
  }

  sendJson(res, 200, {
    received: true,
    orderId,
    transactionStatus:
      typeof body.transaction_status === 'string' ? body.transaction_status : 'unknown',
  });
}

export async function handleIpFingerprint(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req)) {
    sendJson(res, 429, {
      error: 'Terlalu banyak permintaan dari jaringan Anda. Coba lagi sebentar lagi.',
    });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const body = parseJsonBody(req);
  const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
  if (!templateId || !/^[a-zA-Z0-9_-]{4,64}$/.test(templateId)) {
    sendJson(res, 400, { error: 'Format templateId tidak valid.' });
    return;
  }

  const normalizedIp = getTrustedClientIp(req);
  const ipHash = crypto
    .createHmac('sha256', SERVER_IP_LOCK_SALT)
    .update(`${templateId}:${normalizedIp}`)
    .digest('hex')
    .slice(0, 32);

  sendJson(res, 200, { ipHash });
}

export async function handleMidtransVerifyStatus(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req, 40, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan pengecekan status. Coba lagi sebentar lagi.' });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const cfg = getMidtransConfig();
  if (!cfg.serverKey) {
    sendJson(res, 200, {
      configured: false,
      found: false,
      settled: false,
      transactionStatus: 'unconfigured',
      message: 'MIDTRANS_SERVER_KEY belum dikonfigurasi di server.',
    });
    return;
  }

  const body = parseJsonBody(req);
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  if (!orderId || !/^[a-zA-Z0-9_-]{4,64}$/.test(orderId)) {
    sendJson(res, 400, { error: 'Format orderId tidak valid.' });
    return;
  }

  const authHeader = Buffer.from(`${cfg.serverKey}:`).toString('base64');
  try {
    const statusRes = await fetch(
      `${cfg.coreApiUrl}/v2/${encodeURIComponent(orderId)}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
      }
    );

    const payload = (await statusRes.json()) as {
      status_code?: string;
      status_message?: string;
      order_id?: string;
      transaction_status?: string;
      fraud_status?: string;
      payment_type?: string;
      gross_amount?: string;
      transaction_time?: string;
    };

    if (statusRes.status === 404 || payload.status_code === '404') {
      sendJson(res, 200, {
        configured: true,
        found: false,
        orderId,
        transactionStatus: 'not_found',
        settled: false,
        message: 'Transaksi belum tercatat di Midtrans (kemungkinan jendela pembayaran ditutup sebelum memilih kanal).',
      });
      return;
    }

    if (!statusRes.ok && !payload.transaction_status) {
      sendJson(res, 502, {
        configured: true,
        found: false,
        settled: false,
        error: payload.status_message || 'Midtrans gagal mengembalikan status transaksi.',
      });
      return;
    }

    const txStatus = (payload.transaction_status || 'unknown').toLowerCase();
    const fraudStatus = (payload.fraud_status || '').toLowerCase();
    const settled =
      txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus !== 'challenge');

    sendJson(res, 200, {
      configured: true,
      found: true,
      orderId: payload.order_id || orderId,
      transactionStatus: txStatus,
      fraudStatus: fraudStatus || null,
      paymentType: payload.payment_type || null,
      grossAmount: payload.gross_amount ? Number(payload.gross_amount) : null,
      transactionTime: payload.transaction_time || null,
      settled,
      verifiedAt: new Date().toISOString(),
    });
  } catch {
    sendJson(res, 502, {
      configured: true,
      found: false,
      settled: false,
      error: 'Gagal terhubung ke Midtrans Core API untuk memeriksa status pembayaran.',
    });
  }
}

const userRateBuckets = new Map<string, number[]>();

function checkUserRateLimit(
  bucket: string,
  uid: string,
  maxRequests: number,
  windowMs = 60_000
): boolean {
  const now = Date.now();
  const key = `${bucket}:${uid}`;
  const timestamps = (userRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) return false;

  timestamps.push(now);
  userRateBuckets.set(key, timestamps);

  if (userRateBuckets.size > 4000) {
    for (const [k, list] of userRateBuckets.entries()) {
      const recent = list.filter((t) => now - t < windowMs);
      if (recent.length === 0) userRateBuckets.delete(k);
      else userRateBuckets.set(k, recent);
    }
  }
  return true;
}

function getIntegrationEncryptionKey(): Buffer | null {
  const raw = (process.env.INTEGRATION_ENCRYPTION_KEY || '').trim();
  if (!raw || raw.length < 32) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

function buildCredentialAad(scope: string, scopeId: string, provider: string): Buffer {
  return Buffer.from(`v1|${scope}|${scopeId}|${provider}`, 'utf8');
}

function encryptSecretPayload(payload: Record<string, string>, aad: Buffer): string | null {
  const key = getIntegrationEncryptionKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSecretPayload(
  ciphertext: string,
  aad: Buffer
): Record<string, string> | null {
  const key = getIntegrationEncryptionKey();
  if (!key) return null;
  const parts = ciphertext.trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || data.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

function maskSecretSuffix(raw: string): string {
  const clean = raw.trim();
  if (clean.length >= 8) return `••••${clean.slice(-4)}`;
  if (clean.length >= 4) return `••••${clean.slice(-2)}`;
  return '••••';
}

function normalizeWablasDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
}

export function handleWhatsappStatus(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const encryptionReady = getIntegrationEncryptionKey() !== null;
  sendJson(res, 200, {
    mode: 'byok',
    encryptionReady,
    fonnte: false,
    wablas: false,
    metaCloud: false,
    waMeFallback: true,
  });
}

export async function handleWhatsappEncrypt(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const user = await authenticateRequest(req, res);
  if (!user) return;

  if (!checkUserRateLimit('wa_encrypt', user.uid, 30, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan penyimpanan kredensial. Tunggu sebentar.' });
    return;
  }

  if (!getIntegrationEncryptionKey()) {
    sendJson(res, 503, {
      error:
        'INTEGRATION_ENCRYPTION_KEY belum dikonfigurasi di server. Hubungi pengelola server atau gunakan tautan wa.me.',
    });
    return;
  }

  const body = parseJsonBody(req);
  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  const scopeId = typeof body.scopeId === 'string' ? body.scopeId.trim() : '';
  const provider = typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';

  if (scope !== 'user' && scope !== 'workspace') {
    sendJson(res, 400, { error: 'Cakupan integrasi tidak valid (pilih user atau workspace).' });
    return;
  }
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(scopeId)) {
    sendJson(res, 400, { error: 'ID cakupan integrasi tidak valid.' });
    return;
  }
  if (scope === 'user' && scopeId !== user.uid) {
    sendJson(res, 403, { error: 'Anda hanya dapat mengenkripsi kredensial untuk akun Anda sendiri.' });
    return;
  }
  if (!['fonnte', 'wablas', 'meta_cloud'].includes(provider)) {
    sendJson(res, 400, { error: 'Penyedia WhatsApp tidak valid.' });
    return;
  }
  if (!token || token.length < 8 || token.length > 600) {
    sendJson(res, 400, { error: 'API Token harus terdiri dari 8 sampai 600 karakter.' });
    return;
  }

  const payload: Record<string, string> = { token };
  let domain: string | undefined;
  let phoneNumberIdMasked: string | undefined;

  if (provider === 'wablas') {
    const rawDomain = typeof body.domain === 'string' ? body.domain : '';
    const cleanDomain = normalizeWablasDomain(rawDomain);
    if (!/^[a-z0-9.-]+\.wablas\.com$/i.test(cleanDomain)) {
      sendJson(res, 400, {
        error: 'Domain Wablas tidak valid. Gunakan subdomain resmi *.wablas.com (contoh: kudus.wablas.com).',
      });
      return;
    }
    payload.domain = cleanDomain;
    domain = cleanDomain;
  } else if (provider === 'meta_cloud') {
    const phoneNumberId =
      typeof body.phoneNumberId === 'string' ? body.phoneNumberId.trim() : '';
    if (!/^[0-9]{5,30}$/.test(phoneNumberId)) {
      sendJson(res, 400, {
        error: 'Phone Number ID Meta tidak valid (hanya angka 5–30 digit).',
      });
      return;
    }
    payload.phoneNumberId = phoneNumberId;
    phoneNumberIdMasked = maskSecretSuffix(phoneNumberId);
  }

  const aad = buildCredentialAad(scope, scopeId, provider);
  const ciphertext = encryptSecretPayload(payload, aad);
  if (!ciphertext || ciphertext.length > 4096) {
    sendJson(res, 500, { error: 'Gagal mengenkripsi kredensial gateway.' });
    return;
  }

  sendJson(res, 200, {
    ciphertext,
    maskedHint: maskSecretSuffix(token),
    ...(domain ? { domain } : {}),
    ...(phoneNumberIdMasked ? { phoneNumberIdMasked } : {}),
  });
}

function normalizePhoneServer(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export async function handleWhatsappSend(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const user = await authenticateRequest(req, res);
  if (!user) return;

  const body = parseJsonBody(req);
  const isTest = body.isTest === true;
  if (!checkUserRateLimit(isTest ? 'wa_test' : 'wa_send', user.uid, isTest ? 12 : 60, 60_000)) {
    sendJson(res, 429, { error: 'Batas pengiriman per menit tercapai. Tunggu sebentar lalu coba lagi.' });
    return;
  }

  if (!getIntegrationEncryptionKey()) {
    sendJson(res, 503, {
      error:
        'INTEGRATION_ENCRYPTION_KEY belum dikonfigurasi di server. Gunakan tautan wa.me hingga kunci enkripsi dipasang.',
    });
    return;
  }

  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  const scopeId = typeof body.scopeId === 'string' ? body.scopeId.trim() : '';
  const provider = typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
  const ciphertext = typeof body.ciphertext === 'string' ? body.ciphertext.trim() : '';
  const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (scope !== 'user' && scope !== 'workspace') {
    sendJson(res, 400, { error: 'Cakupan gateway WhatsApp tidak valid.' });
    return;
  }
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(scopeId)) {
    sendJson(res, 400, { error: 'ID cakupan gateway tidak valid.' });
    return;
  }
  if (scope === 'user' && scopeId !== user.uid) {
    sendJson(res, 403, { error: 'Tidak diizinkan menggunakan kredensial akun lain.' });
    return;
  }
  if (!['fonnte', 'wablas', 'meta_cloud'].includes(provider)) {
    sendJson(res, 400, { error: 'Penyedia WhatsApp tidak valid (pilih fonnte, wablas, atau meta_cloud).' });
    return;
  }
  if (!ciphertext || ciphertext.length < 16 || ciphertext.length > 4096) {
    sendJson(res, 400, { error: 'Kredensial terenkripsi tidak ditemukan. Simpan ulang token di halaman Integrasi.' });
    return;
  }
  const phone = normalizePhoneServer(rawPhone);
  if (!/^[1-9][0-9]{8,14}$/.test(phone)) {
    sendJson(res, 400, { error: 'Nomor WhatsApp tidak valid. Gunakan format 08xxx atau 628xxx.' });
    return;
  }
  if (!message || message.length > 2000) {
    sendJson(res, 400, { error: 'Isi pesan WhatsApp harus antara 1 sampai 2000 karakter.' });
    return;
  }

  const aad = buildCredentialAad(scope, scopeId, provider);
  const secret = decryptSecretPayload(ciphertext, aad);
  if (!secret || !secret.token) {
    sendJson(res, 400, {
      error:
        'Gagal mendekripsi kredensial gateway (kemungkinan kunci server berubah atau token rusak). Silakan simpan ulang token di pengaturan.',
    });
    return;
  }

  try {
    if (provider === 'fonnte') {
      const form = new URLSearchParams();
      form.set('target', phone);
      form.set('message', message);
      form.set('countryCode', '62');
      const gwRes = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: {
          Authorization: secret.token,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      const data = (await gwRes.json().catch(() => ({}))) as {
        status?: boolean;
        reason?: string;
        detail?: string;
      };
      if (!gwRes.ok || data.status === false) {
        sendJson(res, 502, {
          sent: false,
          provider: 'fonnte',
          error: data.reason || data.detail || 'Fonnte menolak pengiriman pesan. Periksa validitas token Anda.',
        });
        return;
      }
      sendJson(res, 200, {
        sent: true,
        provider: 'fonnte',
        phone,
        detail: data.detail || 'Terkirim via Fonnte',
      });
      return;
    }

    if (provider === 'wablas') {
      const domain = normalizeWablasDomain(secret.domain || '');
      if (!domain || !/^[a-z0-9.-]+\.wablas\.com$/i.test(domain)) {
        sendJson(res, 400, {
          error: 'Domain Wablas pada kredensial tidak valid (harus subdomain *.wablas.com).',
        });
        return;
      }
      const gwRes = await fetch(`https://${domain}/api/send-message`, {
        method: 'POST',
        headers: {
          Authorization: secret.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phone, message }),
      });
      const data = (await gwRes.json().catch(() => ({}))) as {
        status?: boolean;
        message?: string;
      };
      if (!gwRes.ok || data.status === false) {
        sendJson(res, 502, {
          sent: false,
          provider: 'wablas',
          error: data.message || 'Wablas menolak pengiriman pesan. Periksa token dan domain Anda.',
        });
        return;
      }
      sendJson(res, 200, {
        sent: true,
        provider: 'wablas',
        phone,
        detail: data.message || 'Terkirim via Wablas',
      });
      return;
    }

    // Meta WhatsApp Cloud API
    const phoneNumberId = (secret.phoneNumberId || '').trim();
    if (!phoneNumberId || !/^[0-9]{5,30}$/.test(phoneNumberId)) {
      sendJson(res, 400, {
        error: 'Phone Number ID Meta tidak valid. Simpan ulang kredensial Meta Cloud API Anda.',
      });
      return;
    }
    const gwRes = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: { preview_url: true, body: message },
      }),
    });
    const data = (await gwRes.json().catch(() => ({}))) as {
      error?: { message?: string };
      messages?: Array<{ id?: string }>;
    };
    if (!gwRes.ok || data.error) {
      sendJson(res, 502, {
        sent: false,
        provider: 'meta_cloud',
        error:
          data.error?.message ||
          'Meta WhatsApp Cloud API menolak pengiriman pesan. Periksa token dan Phone Number ID.',
      });
      return;
    }
    sendJson(res, 200, {
      sent: true,
      provider: 'meta_cloud',
      phone,
      detail: data.messages?.[0]?.id
        ? `Terkirim (ID: ${data.messages[0].id})`
        : 'Terkirim via Meta Cloud API',
    });
  } catch {
    sendJson(res, 502, { sent: false, provider, error: 'Gagal menghubungi gateway WhatsApp.' });
  }
}

function isSafePublicFqdn(host: string): boolean {
  if (host.length < 4 || host.length > 120) return false;
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    return false;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  const blockedSuffixes = ['.local', '.localhost', '.internal', '.arpa', '.home', '.lan'];
  if (host === 'localhost' || blockedSuffixes.some((s) => host.endsWith(s))) return false;
  return true;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handleDomainVerifyDns(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req, 20, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan verifikasi DNS. Coba lagi sebentar lagi.' });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const body = parseJsonBody(req);
  const hostname = typeof body.hostname === 'string' ? body.hostname.trim().toLowerCase() : '';
  const expectedTxtToken =
    typeof body.expectedTxtToken === 'string' ? body.expectedTxtToken.trim() : '';

  if (!isSafePublicFqdn(hostname)) {
    sendJson(res, 400, {
      error: 'Format domain tidak valid. Gunakan subdomain publik seperti sertifikat.instansi.ac.id.',
    });
    return;
  }
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(expectedTxtToken)) {
    sendJson(res, 400, { error: 'Token TXT verifikasi tidak valid.' });
    return;
  }

  const expectedCname = (process.env.CUSTOM_DOMAIN_CNAME_TARGET || 'cname.vercel-dns.com')
    .trim()
    .toLowerCase();

  const observedCname = await withTimeout(
    dns
      .resolveCname(hostname)
      .then((records) => records.map((r) => r.toLowerCase().replace(/\.$/, '')))
      .catch(() => [] as string[]),
    5000,
    [] as string[]
  );

  const [subTxt, rootTxt] = await Promise.all([
    withTimeout(
      dns
        .resolveTxt(`_mycerticraft-verify.${hostname}`)
        .then((rows) => rows.map((parts) => parts.join('')))
        .catch(() => [] as string[]),
      5000,
      [] as string[]
    ),
    withTimeout(
      dns
        .resolveTxt(hostname)
        .then((rows) => rows.map((parts) => parts.join('')))
        .catch(() => [] as string[]),
      5000,
      [] as string[]
    ),
  ]);

  const observedTxt = [...subTxt, ...rootTxt];
  const cnameMatches = observedCname.some(
    (c) => c === expectedCname || c.endsWith('.vercel-dns.com') || c === 'mycerticraft.vercel.app'
  );
  const txtMatches = observedTxt.some((entry) => entry.includes(expectedTxtToken));
  const verified = cnameMatches && txtMatches;

  const checkHttps = body.checkHttps === true;
  let httpsReachable: boolean | undefined;
  let httpsStatus: number | undefined;
  if (checkHttps) {
    const publicSafe = await resolvesToPublicIpOnly(hostname);
    if (publicSafe) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const probe = await fetch(`https://${hostname}/`, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: { 'User-Agent': 'myCertiCraft-DomainCheck/1.0' },
          });
          httpsStatus = probe.status;
          httpsReachable = probe.status >= 200 && probe.status < 500;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        httpsReachable = false;
      }
    } else {
      httpsReachable = false;
    }
  }

  let message = 'DNS terverifikasi penuh (CNAME & TXT cocok).';
  if (!cnameMatches && !txtMatches) {
    message = `Record CNAME (${expectedCname}) dan TXT verifikasi belum terdeteksi di DNS publik. Tunggu propagasi DNS 5–30 menit.`;
  } else if (!cnameMatches) {
    message = `TXT sudah terdeteksi, namun CNAME untuk ${hostname} belum mengarah ke ${expectedCname}.`;
  } else if (!txtMatches) {
    message = `CNAME sudah mengarah ke target, namun TXT _mycerticraft-verify.${hostname} belum cocok.`;
  } else if (checkHttps && httpsReachable === false) {
    message = 'DNS valid, namun koneksi HTTPS ke domain belum merespons (cek SSL atau konfigurasi hosting custom domain).';
  }

  sendJson(res, 200, {
    verified,
    cnameMatches,
    txtMatches,
    expectedCname,
    observedCname,
    observedTxt,
    ...(checkHttps ? { httpsReachable, httpsStatus: httpsStatus ?? null, httpsCheckedAt: new Date().toISOString() } : {}),
    message,
    checkedAt: new Date().toISOString(),
  });
}

// =========================================================================
// VERSI 4: DOMAIN CONFIG, EMAIL BYOK, GOOGLE SHEETS PROXY, & OPEN GRAPH
// =========================================================================

function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.replace(/^::ffff:/i, '').toLowerCase();
  const ver = net.isIP(cleaned);
  if (ver === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (ver === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA
    if (cleaned.startsWith('fe80') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true;
    }
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function resolvesToPublicIpOnly(host: string): Promise<boolean> {
  if (!isSafePublicFqdn(host)) return false;
  const records = await withTimeout(
    dns.lookup(host, { all: true }).catch(() => [] as Array<{ address: string }>),
    4000,
    [] as Array<{ address: string }>
  );
  if (records.length === 0) return false;
  return records.every((rec) => !isPrivateOrReservedIp(rec.address));
}

function getExpectedCnameTarget(): string {
  return (process.env.CUSTOM_DOMAIN_CNAME_TARGET || 'cname.vercel-dns.com')
    .trim()
    .toLowerCase();
}

export function handleDomainConfig(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const expectedCname = getExpectedCnameTarget();
  const isCustomConfigured = Boolean((process.env.CUSTOM_DOMAIN_CNAME_TARGET || '').trim());
  sendJson(res, 200, {
    expectedCname,
    isCustomConfigured,
    optionalNote:
      'Fitur custom domain bersifat opsional. Jika aplikasi Anda belum dipetakan ke custom domain pada penyedia hosting, peserta tetap dapat menggunakan tautan verifikasi default.',
  });
}

function buildEmailCredentialAad(scope: string, scopeId: string, provider: string): Buffer {
  return Buffer.from(`v1|email|${scope}|${scopeId}|${provider}`, 'utf8');
}

function isValidEmailAddress(raw: string): boolean {
  const email = raw.trim();
  if (!email || email.length > 180) return false;
  if (/[\r\n<>]/.test(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function stripHeaderControls(raw: string, maxLen: number): string {
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeHexColor(raw: string, fallback = '#4F46E5'): string {
  const clean = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

const ALLOWED_SMTP_PORTS = new Set([465, 587, 2525, 25]);

export function handleEmailStatus(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  sendJson(res, 200, {
    mode: 'byok',
    encryptionReady: getIntegrationEncryptionKey() !== null,
    providers: ['smtp', 'resend', 'brevo'],
  });
}

export async function handleEmailEncrypt(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const user = await authenticateRequest(req, res);
  if (!user) return;

  if (!checkUserRateLimit('email_encrypt', user.uid, 25, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan penyimpanan kredensial email. Tunggu sebentar.' });
    return;
  }
  if (!getIntegrationEncryptionKey()) {
    sendJson(res, 503, {
      error: 'INTEGRATION_ENCRYPTION_KEY belum dikonfigurasi di server. Hubungi pengelola server.',
    });
    return;
  }

  const body = parseJsonBody(req);
  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  const scopeId = typeof body.scopeId === 'string' ? body.scopeId.trim() : '';
  const provider = typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
  const fromName = stripHeaderControls(typeof body.fromName === 'string' ? body.fromName : '', 100);
  const fromEmail = typeof body.fromEmail === 'string' ? body.fromEmail.trim().toLowerCase() : '';

  if (scope !== 'user' && scope !== 'workspace') {
    sendJson(res, 400, { error: 'Cakupan integrasi email tidak valid.' });
    return;
  }
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(scopeId)) {
    sendJson(res, 400, { error: 'ID cakupan integrasi tidak valid.' });
    return;
  }
  if (scope === 'user' && scopeId !== user.uid) {
    sendJson(res, 403, { error: 'Anda hanya dapat mengenkripsi kredensial untuk akun sendiri.' });
    return;
  }
  if (!['smtp', 'resend', 'brevo'].includes(provider)) {
    sendJson(res, 400, { error: 'Penyedia email tidak valid (pilih smtp, resend, atau brevo).' });
    return;
  }
  if (!fromName || !isValidEmailAddress(fromEmail)) {
    sendJson(res, 400, { error: 'Nama pengirim dan alamat email pengirim (From) harus valid.' });
    return;
  }

  let payload: Record<string, string>;
  let maskedHint = '••••';
  let smtpHost: string | undefined;
  let smtpPort: number | undefined;
  let smtpSecure: boolean | undefined;

  if (provider === 'smtp') {
    const rawHost = typeof body.host === 'string' ? body.host.trim().toLowerCase() : '';
    const portNum = Number(body.port);
    const smtpUser = typeof body.user === 'string' ? body.user.trim() : '';
    const smtpPass = typeof body.pass === 'string' ? body.pass : '';
    const secure = typeof body.secure === 'boolean' ? body.secure : portNum === 465;

    if (!isSafePublicFqdn(rawHost)) {
      sendJson(res, 400, { error: 'Host SMTP tidak valid. Gunakan domain publik seperti smtp.gmail.com.' });
      return;
    }
    const safePublic = await resolvesToPublicIpOnly(rawHost);
    if (!safePublic) {
      sendJson(res, 400, { error: 'Host SMTP tidak dapat dijangkau atau mengarah ke jaringan privat.' });
      return;
    }
    if (!Number.isInteger(portNum) || !ALLOWED_SMTP_PORTS.has(portNum)) {
      sendJson(res, 400, { error: 'Port SMTP harus 465, 587, 2525, atau 25.' });
      return;
    }
    if (!smtpUser || smtpUser.length > 200 || !smtpPass || smtpPass.length > 400) {
      sendJson(res, 400, { error: 'Username dan password/App Password SMTP wajib diisi.' });
      return;
    }

    payload = {
      host: rawHost,
      port: String(portNum),
      user: smtpUser,
      pass: smtpPass,
      secure: secure ? 'true' : 'false',
      fromName,
      fromEmail,
    };
    maskedHint = maskSecretSuffix(smtpPass);
    smtpHost = rawHost;
    smtpPort = portNum;
    smtpSecure = secure;
  } else {
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length < 8 || apiKey.length > 400) {
      sendJson(res, 400, { error: 'API Key harus terdiri dari 8 sampai 400 karakter.' });
      return;
    }
    payload = { apiKey, fromName, fromEmail };
    maskedHint = maskSecretSuffix(apiKey);
  }

  const aad = buildEmailCredentialAad(scope, scopeId, provider);
  const ciphertext = encryptSecretPayload(payload, aad);
  if (!ciphertext || ciphertext.length > 4096) {
    sendJson(res, 500, { error: 'Gagal mengenkripsi kredensial email.' });
    return;
  }

  sendJson(res, 200, {
    ciphertext,
    maskedHint,
    fromName,
    fromEmail,
    ...(smtpHost ? { smtpHost, smtpPort, smtpSecure } : {}),
  });
}

function buildBrandedCertificateEmailHtml(opts: {
  brandName: string;
  brandColor: string;
  recipientName: string;
  eventTitle: string;
  issuerName: string;
  messageText: string;
  verifyUrl: string;
  portalUrl: string;
  accessCode: string;
  certCode: string;
  isTest: boolean;
}): { html: string; text: string } {
  const safeBrand = escapeHtml(opts.brandName || opts.issuerName || 'myCertiCraft');
  const safeColor = sanitizeHexColor(opts.brandColor, '#4F46E5');
  const safeRecipient = escapeHtml(opts.recipientName || 'Peserta');
  const safeEvent = escapeHtml(opts.eventTitle || 'Sertifikat Digital');
  const safeIssuer = escapeHtml(opts.issuerName || opts.brandName || 'Penyelenggara');
  const safeMessageHtml = escapeHtml(opts.messageText).replace(/\n/g, '<br />');
  const safeCertCode = escapeHtml(opts.certCode || '');
  const safeAccessCode = escapeHtml(opts.accessCode || '');
  const safeVerifyUrl = sanitizeHttpUrl(opts.verifyUrl);
  const safePortalUrl = sanitizeHttpUrl(opts.portalUrl);

  const primaryBtn = safeVerifyUrl
    ? `<a href="${escapeHtml(safeVerifyUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:${safeColor};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;margin-right:10px;margin-bottom:8px;">Lihat &amp; Verifikasi Sertifikat</a>`
    : '';
  const secondaryBtn = safePortalUrl
    ? `<a href="${escapeHtml(safePortalUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#f4f4f5;color:#18181b;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:8px;border:1px solid #e4e4e7;margin-bottom:8px;">Unduh PDF di Portal</a>`
    : '';

  const metaRows = [
    safeCertCode ? `Kode Verifikasi: <strong style="font-family:monospace;">${safeCertCode}</strong>` : '',
    safeAccessCode ? `Kode Akses Portal: <strong style="font-family:monospace;">${safeAccessCode}</strong>` : '',
  ]
    .filter(Boolean)
    .join(' &nbsp;&middot;&nbsp; ');

  const testBanner = opts.isTest
    ? `<div style="background:#fef3c7;color:#92400e;font-size:12px;font-weight:600;padding:8px 16px;text-align:center;border-bottom:1px solid #fde68a;">EMAIL UJI COBA GATEWAY MANDIRI (BYOK)</div>`
    : '';

  const html = `<!doctype html>
<html lang="id">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#f6f6f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f6f4;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:12px;overflow:hidden;">
          ${testBanner}
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #f4f4f5;border-top:4px solid ${safeColor};">
              <div style="font-size:16px;font-weight:700;color:#18181b;letter-spacing:-0.01em;">${safeBrand}</div>
              <div style="font-size:12px;color:#71717a;margin-top:2px;">${safeIssuer}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 6px;font-size:13px;color:#71717a;">Kepada Yth.</p>
              <h1 style="margin:0 0 18px;font-size:20px;font-weight:700;color:#18181b;">${safeRecipient}</h1>
              <div style="font-size:14px;line-height:1.65;color:#27272a;margin-bottom:22px;">${safeMessageHtml}</div>
              ${
                metaRows
                  ? `<div style="background:#f8fafc;border:1px solid #e4e4e7;border-radius:8px;padding:12px 16px;font-size:12px;color:#3f3f46;margin-bottom:24px;">${metaRows}</div>`
                  : ''
              }
              <div style="margin-bottom:10px;">
                ${primaryBtn}${secondaryBtn}
              </div>
              <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#71717a;">
                Kegiatan: <strong>${safeEvent}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#fafafa;border-top:1px solid #f4f4f5;font-size:11px;color:#71717a;">
              Email ini dikirim otomatis oleh <strong>${safeIssuer}</strong>. Bila tombol tidak dapat diklik, salin tautan verifikasi: ${
                safeVerifyUrl ? escapeHtml(safeVerifyUrl) : '-'
              }
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    `Kepada Yth. ${opts.recipientName || 'Peserta'},`,
    '',
    opts.messageText,
    '',
    opts.certCode ? `Kode Verifikasi: ${opts.certCode}` : '',
    opts.accessCode ? `Kode Akses Portal: ${opts.accessCode}` : '',
    safeVerifyUrl ? `Verifikasi Sertifikat: ${safeVerifyUrl}` : '',
    safePortalUrl ? `Unduh PDF di Portal: ${safePortalUrl}` : '',
    '',
    `Kegiatan: ${opts.eventTitle || 'Sertifikat Digital'}`,
    `Penyelenggara: ${opts.issuerName || opts.brandName || 'myCertiCraft'}`,
  ].filter((line) => line !== undefined);

  return { html, text: textParts.join('\n') };
}

export async function handleEmailSend(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const user = await authenticateRequest(req, res);
  if (!user) return;

  const body = parseJsonBody(req);
  const isTest = body.isTest === true;
  if (!checkUserRateLimit(isTest ? 'email_test' : 'email_send', user.uid, isTest ? 12 : 45, 60_000)) {
    sendJson(res, 429, { error: 'Batas pengiriman email per menit tercapai. Tunggu sebentar lalu coba lagi.' });
    return;
  }
  if (!getIntegrationEncryptionKey()) {
    sendJson(res, 503, { error: 'INTEGRATION_ENCRYPTION_KEY belum dikonfigurasi di server.' });
    return;
  }

  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  const scopeId = typeof body.scopeId === 'string' ? body.scopeId.trim() : '';
  const provider = typeof body.provider === 'string' ? body.provider.trim().toLowerCase() : '';
  const ciphertext = typeof body.ciphertext === 'string' ? body.ciphertext.trim() : '';
  const toEmail = typeof body.to === 'string' ? body.to.trim().toLowerCase() : '';
  const subject = stripHeaderControls(typeof body.subject === 'string' ? body.subject : '', 160);
  const messageText = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';

  if (scope !== 'user' && scope !== 'workspace') {
    sendJson(res, 400, { error: 'Cakupan gateway email tidak valid.' });
    return;
  }
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(scopeId)) {
    sendJson(res, 400, { error: 'ID cakupan gateway email tidak valid.' });
    return;
  }
  if (scope === 'user' && scopeId !== user.uid) {
    sendJson(res, 403, { error: 'Tidak diizinkan menggunakan kredensial akun lain.' });
    return;
  }
  if (!['smtp', 'resend', 'brevo'].includes(provider)) {
    sendJson(res, 400, { error: 'Penyedia email tidak valid.' });
    return;
  }
  if (!ciphertext || ciphertext.length < 16 || ciphertext.length > 4096) {
    sendJson(res, 400, { error: 'Kredensial email terenkripsi tidak ditemukan.' });
    return;
  }
  if (!isValidEmailAddress(toEmail)) {
    sendJson(res, 400, { error: 'Alamat email tujuan tidak valid.' });
    return;
  }
  if (!subject || !messageText) {
    sendJson(res, 400, { error: 'Subjek dan isi email wajib diisi.' });
    return;
  }

  const aad = buildEmailCredentialAad(scope, scopeId, provider);
  const secret = decryptSecretPayload(ciphertext, aad);
  if (!secret || !secret.fromEmail || !secret.fromName) {
    sendJson(res, 400, {
      error: 'Gagal mendekripsi kredensial email (kemungkinan kunci server berubah). Simpan ulang di pengaturan.',
    });
    return;
  }

  const { html, text } = buildBrandedCertificateEmailHtml({
    brandName: typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 100) : secret.fromName,
    brandColor: typeof body.brandColor === 'string' ? body.brandColor : '#4F46E5',
    recipientName: typeof body.recipientName === 'string' ? body.recipientName.trim().slice(0, 120) : 'Peserta',
    eventTitle: typeof body.eventTitle === 'string' ? body.eventTitle.trim().slice(0, 140) : '',
    issuerName: typeof body.issuerName === 'string' ? body.issuerName.trim().slice(0, 120) : secret.fromName,
    messageText,
    verifyUrl: typeof body.verifyUrl === 'string' ? body.verifyUrl : '',
    portalUrl: typeof body.portalUrl === 'string' ? body.portalUrl : '',
    accessCode: typeof body.accessCode === 'string' ? body.accessCode.trim().slice(0, 40) : '',
    certCode: typeof body.certCode === 'string' ? body.certCode.trim().slice(0, 64) : '',
    isTest,
  });

  const safeFromName = stripHeaderControls(secret.fromName, 100).replace(/"/g, '');
  const formattedFrom = `"${safeFromName}" <${secret.fromEmail}>`;

  try {
    if (provider === 'smtp') {
      const host = (secret.host || '').trim().toLowerCase();
      const port = Number(secret.port || 587);
      const secure = secret.secure === 'true';
      if (!isSafePublicFqdn(host) || !ALLOWED_SMTP_PORTS.has(port) || !secret.user || !secret.pass) {
        sendJson(res, 400, { error: 'Konfigurasi SMTP tersimpan tidak lengkap atau tidak valid.' });
        return;
      }
      const safePublic = await resolvesToPublicIpOnly(host);
      if (!safePublic) {
        sendJson(res, 400, { error: 'Host SMTP mengarah ke alamat privat yang tidak diizinkan.' });
        return;
      }

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user: secret.user, pass: secret.pass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });

      const info = await transporter.sendMail({
        from: formattedFrom,
        to: toEmail,
        subject,
        text,
        html,
      });

      sendJson(res, 200, {
        sent: true,
        provider: 'smtp',
        to: toEmail,
        detail: info.messageId ? `Terkirim (${info.messageId})` : 'Terkirim via SMTP',
      });
      return;
    }

    if (provider === 'resend') {
      if (!secret.apiKey) {
        sendJson(res, 400, { error: 'API Key Resend tidak ditemukan. Simpan ulang kredensial.' });
        return;
      }
      const gwRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: formattedFrom,
          to: [toEmail],
          subject,
          html,
          text,
        }),
      });
      const data = (await gwRes.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!gwRes.ok) {
        sendJson(res, 502, {
          sent: false,
          provider: 'resend',
          error: data.message || 'Resend menolak pengiriman email. Periksa API Key dan domain pengirim.',
        });
        return;
      }
      sendJson(res, 200, {
        sent: true,
        provider: 'resend',
        to: toEmail,
        detail: data.id ? `Terkirim (ID: ${data.id})` : 'Terkirim via Resend',
      });
      return;
    }

    // Brevo
    if (!secret.apiKey) {
      sendJson(res, 400, { error: 'API Key Brevo tidak ditemukan. Simpan ulang kredensial.' });
      return;
    }
    const gwRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': secret.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: safeFromName, email: secret.fromEmail },
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    const data = (await gwRes.json().catch(() => ({}))) as { messageId?: string; message?: string };
    if (!gwRes.ok) {
      sendJson(res, 502, {
        sent: false,
        provider: 'brevo',
        error: data.message || 'Brevo menolak pengiriman email. Periksa API Key dan sender terverifikasi.',
      });
      return;
    }
    sendJson(res, 200, {
      sent: true,
      provider: 'brevo',
      to: toEmail,
      detail: data.messageId ? `Terkirim (ID: ${data.messageId})` : 'Terkirim via Brevo',
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Gagal menghubungi server email.';
    sendJson(res, 502, {
      sent: false,
      provider,
      error: `Gagal mengirim email melalui ${provider.toUpperCase()}: ${rawMsg.slice(0, 180)}`,
    });
  }
}

function isAllowedGoogleSheetRedirectHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'docs.google.com' || h.endsWith('.docs.googleusercontent.com');
}

function normalizeGoogleSheetCsvUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '' || parsed.username || parsed.password) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  // Initial user-provided URL must always originate from docs.google.com/spreadsheets/d/...
  if (host !== 'docs.google.com') return null;

  // Already a published CSV URL (/spreadsheets/d/e/.../pub?output=csv)
  if (parsed.pathname.includes('/spreadsheets/d/e/') && parsed.pathname.endsWith('/pub')) {
    parsed.searchParams.set('output', 'csv');
    return parsed.toString();
  }

  // Already an export URL
  if (parsed.pathname.includes('/spreadsheets/d/') && parsed.pathname.endsWith('/export')) {
    parsed.searchParams.set('format', 'csv');
    return parsed.toString();
  }

  // Standard Google Sheets share/edit URL -> convert to CSV export URL
  const idMatch = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{16,120})/.exec(parsed.pathname);
  if (idMatch) {
    const sheetId = idMatch[1];
    let gid = parsed.searchParams.get('gid') || '';
    if (!gid && parsed.hash) {
      const hashGid = /gid=(\d+)/.exec(parsed.hash);
      if (hashGid) gid = hashGid[1];
    }
    const exportUrl = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
    exportUrl.searchParams.set('format', 'csv');
    if (gid && /^\d+$/.test(gid)) exportUrl.searchParams.set('gid', gid);
    return exportUrl.toString();
  }

  return null;
}

async function readResponseWithByteCap(
  resp: Response,
  maxBytes: number
): Promise<{ ok: true; buffer: Buffer } | { ok: false; tooLarge: true }> {
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) return { ok: false, tooLarge: true };
    return { ok: true, buffer: buf };
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, tooLarge: true };
        }
        chunks.push(value);
      }
    }
    return { ok: true, buffer: Buffer.concat(chunks.map((c) => Buffer.from(c))) };
  } finally {
    reader.releaseLock();
  }
}

export async function handleSheetsFetchCsv(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  const user = await authenticateRequest(req, res);
  if (!user) return;

  const authHeader = getHeaderString(req, 'authorization');
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = tokenMatch?.[1]?.trim() || '';
  if (!bearerToken) {
    sendJson(res, 401, { error: 'Token autentikasi tidak ditemukan.' });
    return;
  }

  // Enforce server-side Pro / Instansi / Admin authorization (anti-bypass)
  try {
    const uidEncoded = encodeURIComponent(user.uid);
    const [subDoc, adminDoc] = await Promise.all([
      fetchFirestoreDocWithToken(`subscriptions/${uidEncoded}`, bearerToken),
      fetchFirestoreDocWithToken(`admins/${uidEncoded}`, bearerToken),
    ]);
    const isAdmin =
      adminDoc.exists ||
      (user.emailVerified && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL_SERVER);
    const sFields = subDoc.fields;
    const rawTier = fsGetString(sFields, 'tier', 'free');
    const rawStatus = fsGetString(sFields, 'status', 'active');
    const expiresAt = fsGetString(sFields, 'expiresAt', '');
    const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN;
    const isPaidActive =
      (rawTier === 'pro' || rawTier === 'institution') &&
      rawStatus === 'active' &&
      (!Number.isFinite(expiresMs) || expiresMs >= Date.now());
    if (!isPaidActive && !isAdmin) {
      sendJson(res, 403, {
        error: 'Fitur impor langsung Google Sheets khusus untuk paket Pro & Instansi aktif.',
      });
      return;
    }
  } catch {
    sendJson(res, 503, {
      error: 'Gagal memverifikasi status langganan akun. Coba beberapa saat lagi.',
    });
    return;
  }

  if (!checkUserRateLimit('sheets_csv', user.uid, 25, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan sinkronisasi Google Sheets. Tunggu sebentar.' });
    return;
  }

  const body = parseJsonBody(req);
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
  const sourceUrl = normalizeGoogleSheetCsvUrl(rawUrl);
  if (!sourceUrl) {
    sendJson(res, 400, {
      error:
        'Tautan Google Sheets tidak valid. Gunakan URL resmi https://docs.google.com/spreadsheets/d/... yang dapat dilihat siapa saja dengan tautan.',
    });
    return;
  }

  const MAX_CSV_BYTES = 2 * 1024 * 1024;
  try {
    let currentUrl = sourceUrl;
    let finalRes: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let resp: Response;
      try {
        resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.1',
            'User-Agent': 'myCertiCraft-SheetsSync/1.0',
          },
        });
      } finally {
        clearTimeout(timer);
      }

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location') || '';
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl);
        if (nextUrl.hostname.toLowerCase() === 'accounts.google.com') {
          sendJson(res, 403, {
            error:
              'Google Sheets masih terkunci privat. Ubah akses berbagi menjadi "Siapa saja yang memiliki tautan dapat melihat" atau Publikasikan ke Web sebagai CSV.',
          });
          return;
        }
        if (
          nextUrl.protocol !== 'https:' ||
          nextUrl.port !== '' ||
          nextUrl.username ||
          nextUrl.password ||
          !isAllowedGoogleSheetRedirectHost(nextUrl.hostname)
        ) {
          sendJson(res, 400, { error: 'Pengalihan URL Google Sheets menuju domain yang tidak diizinkan.' });
          return;
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      finalRes = resp;
      break;
    }

    if (!finalRes) {
      sendJson(res, 502, { error: 'Terlalu banyak pengalihan saat mengambil Google Sheets.' });
      return;
    }
    if (!finalRes.ok) {
      sendJson(res, 502, {
        error:
          'Google Sheets menolak akses. Pastikan akses berbagi "Siapa saja dengan tautan (Viewer)" sudah aktif atau gunakan tautan Publikasikan ke Web (CSV).',
      });
      return;
    }

    const contentType = (finalRes.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      sendJson(res, 403, {
        error:
          'Respons Google Sheets berupa halaman login HTML, bukan CSV. Aktifkan "Siapa saja yang memiliki tautan dapat melihat" pada Google Sheets Anda.',
      });
      return;
    }

    const declaredLen = Number(finalRes.headers.get('content-length') || 0);
    if (declaredLen > MAX_CSV_BYTES) {
      sendJson(res, 413, { error: 'Ukuran CSV Google Sheets melebihi batas maksimal 2 MB.' });
      return;
    }

    const readResult = await readResponseWithByteCap(finalRes, MAX_CSV_BYTES);
    if (!readResult.ok) {
      sendJson(res, 413, { error: 'Ukuran CSV Google Sheets melebihi batas maksimal 2 MB.' });
      return;
    }
    const csv = readResult.buffer.toString('utf8');
    const rowHint = Math.max(0, csv.split(/\r?\n/).filter((l) => l.trim().length > 0).length - 1);

    sendJson(res, 200, {
      csv,
      sourceUrl,
      rowHint,
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    sendJson(res, 502, { error: 'Gagal mengunduh CSV dari Google Sheets (waktu habis atau koneksi terputus).' });
  }
}

interface PublicCertSummary {
  code: string;
  recipientName: string;
  eventTitle: string;
  issuerName: string;
  serialNumber: string;
  status: string;
  issuedAt: string;
  revisionCount: number;
}

function readFirestoreString(fields: Record<string, unknown>, key: string): string {
  const field = fields[key] as { stringValue?: string } | undefined;
  return typeof field?.stringValue === 'string' ? field.stringValue : '';
}

function readFirestoreInt(fields: Record<string, unknown>, key: string): number {
  const field = fields[key] as { integerValue?: string | number; doubleValue?: number } | undefined;
  if (typeof field?.integerValue === 'string') return Number(field.integerValue) || 0;
  if (typeof field?.integerValue === 'number') return field.integerValue;
  if (typeof field?.doubleValue === 'number') return Math.floor(field.doubleValue);
  return 0;
}

async function fetchPublicCertificateSummary(code: string): Promise<PublicCertSummary | null> {
  const cleanCode = code.trim();
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(cleanCode)) return null;
  if (!FIREBASE_PROJECT_ID) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(
    FIREBASE_DATABASE_ID
  )}/documents/certificates/${encodeURIComponent(cleanCode)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    const doc = (await resp.json()) as { fields?: Record<string, unknown> };
    const fields = doc.fields;
    if (!fields || typeof fields !== 'object') return null;
    return {
      code: readFirestoreString(fields, 'code') || cleanCode,
      recipientName: readFirestoreString(fields, 'recipientName') || 'Penerima Sertifikat',
      eventTitle: readFirestoreString(fields, 'eventTitle') || 'Sertifikat Digital',
      issuerName: readFirestoreString(fields, 'issuerName') || 'myCertiCraft',
      serialNumber: readFirestoreString(fields, 'serialNumber'),
      status: readFirestoreString(fields, 'status') || 'active',
      issuedAt: readFirestoreString(fields, 'issuedAt'),
      revisionCount: readFirestoreInt(fields, 'revisionCount'),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

export async function handleOgVerifyCard(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  let rawCode = '';
  if (typeof req.query?.code === 'string') {
    rawCode = req.query.code;
  } else if (typeof req.url === 'string') {
    try {
      rawCode = new URL(req.url, 'http://localhost').searchParams.get('code') || '';
    } catch {
      rawCode = '';
    }
  }
  const cert = await fetchPublicCertificateSummary(rawCode);
  const isRevoked = cert?.status === 'revoked';
  const statusLabel = cert
    ? isRevoked
      ? 'SERTIFIKAT DICABUT'
      : 'TERVERIFIKASI ASLI'
    : 'VERIFIKASI SERTIFIKAT DIGITAL';
  const accent = !cert ? '#4F46E5' : isRevoked ? '#DC2626' : '#059669';
  const softBg = !cert ? '#EEF2FF' : isRevoked ? '#FEF2F2' : '#ECFDF5';

  const recipient = escapeXml(truncateText(cert?.recipientName || 'Cek Keaslian Sertifikat', 42));
  const eventTitle = escapeXml(
    truncateText(cert?.eventTitle || 'Portal Verifikasi Resmi myCertiCraft', 60)
  );
  const issuer = escapeXml(truncateText(cert?.issuerName || 'myCertiCraft', 48));
  const codeText = escapeXml(truncateText(cert?.code || rawCode.trim() || 'VERIFIKASI', 36));
  const serialText = cert?.serialNumber ? ` · Seri ${escapeXml(truncateText(cert.serialNumber, 28))}` : '';
  const revText = cert && cert.revisionCount > 0 ? ` · Revisi ke-${cert.revisionCount}` : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#F6F6F4"/>
  <rect x="48" y="48" width="1104" height="534" rx="24" fill="#FFFFFF" stroke="#E4E4E7" stroke-width="2"/>
  <rect x="48" y="48" width="1104" height="10" rx="5" fill="${accent}"/>
  <rect x="96" y="108" width="290" height="44" rx="22" fill="${softBg}"/>
  <circle cx="122" cy="130" r="7" fill="${accent}"/>
  <text x="142" y="136" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" fill="${accent}" letter-spacing="0.06em">${statusLabel}</text>
  <text x="1104" y="138" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="#18181B">myCertiCraft</text>
  <text x="96" y="250" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="500" fill="#71717A">Diberikan kepada</text>
  <text x="96" y="318" font-family="system-ui, -apple-system, sans-serif" font-size="54" font-weight="700" fill="#18181B">${recipient}</text>
  <text x="96" y="382" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="500" fill="#3F3F46">${eventTitle}</text>
  <line x1="96" y1="456" x2="1104" y2="456" stroke="#E4E4E7" stroke-width="2"/>
  <text x="96" y="502" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="500" fill="#71717A">Penerbit</text>
  <text x="96" y="534" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="700" fill="#18181B">${issuer}</text>
  <text x="1104" y="502" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="500" fill="#71717A">Kode Verifikasi</text>
  <text x="1104" y="534" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" font-weight="700" fill="#18181B">${codeText}${serialText}${revText}</text>
</svg>`;

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 200;
  if (typeof res.end === 'function') res.end(svg);
}

export async function renderVerifyPageWithOg(
  baseHtml: string,
  code: string,
  reqOrigin: string
): Promise<string> {
  const cleanCode = code.trim();
  const safeOrigin = sanitizeHttpUrl(reqOrigin).replace(/\/+$/, '');
  const cert = await fetchPublicCertificateSummary(cleanCode);

  const title = cert
    ? cert.status === 'revoked'
      ? `Sertifikat Dicabut: ${cert.recipientName} — ${cert.issuerName}`
      : `Sertifikat Terverifikasi: ${cert.recipientName} — ${cert.eventTitle}`
    : `Verifikasi Sertifikat ${cleanCode} — myCertiCraft`;

  const description = cert
    ? cert.status === 'revoked'
      ? `Sertifikat atas nama ${cert.recipientName} untuk ${cert.eventTitle} oleh ${cert.issuerName} berstatus dicabut (Kode: ${cert.code}).`
      : `Sertifikat resmi atas nama ${cert.recipientName} untuk ${cert.eventTitle} yang diterbitkan oleh ${cert.issuerName} (Kode: ${cert.code}).`
    : `Periksa keaslian sertifikat digital berkode ${cleanCode} melalui portal verifikasi resmi myCertiCraft.`;

  const verifyUrl = safeOrigin ? `${safeOrigin}/verify/${encodeURIComponent(cleanCode)}` : '';
  const ogImageUrl = safeOrigin
    ? `${safeOrigin}/api/og/verify-card?code=${encodeURIComponent(cleanCode)}`
    : `/api/og/verify-card?code=${encodeURIComponent(cleanCode)}`;

  const escTitle = escapeHtml(title);
  const escDesc = escapeHtml(description);
  const escImage = escapeHtml(ogImageUrl);
  const escUrl = escapeHtml(verifyUrl);

  let html = baseHtml;
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${escTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escDesc}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escTitle}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escDesc}" />`
  );

  const extraTags = [
    `<meta property="og:image" content="${escImage}" />`,
    verifyUrl ? `<meta property="og:url" content="${escUrl}" />` : '',
    `<meta name="twitter:title" content="${escTitle}" />`,
    `<meta name="twitter:description" content="${escDesc}" />`,
    `<meta name="twitter:image" content="${escImage}" />`,
  ]
    .filter(Boolean)
    .join('\n    ');

  return html.replace('</head>', `    ${extraTags}\n  </head>`);
}

// ============================================================================
// PHOTO BACKGROUND REMOVAL QUOTA VERIFICATION & CONSUMPTION (/api/photo/bg-quota)
// ============================================================================

const BOOTSTRAP_ADMIN_EMAIL_SERVER = 'r4nd1pr4t4m4@gmail.com';

function fsGetNumber(
  fields: Record<string, Record<string, unknown>> | undefined,
  key: string,
  fallback: number
): number {
  const raw = fields?.[key];
  if (!raw || typeof raw !== 'object') return fallback;
  if (typeof raw.integerValue === 'string' || typeof raw.integerValue === 'number') {
    const n = Number(raw.integerValue);
    return Number.isFinite(n) ? n : fallback;
  }
  if (typeof raw.doubleValue === 'number' || typeof raw.doubleValue === 'string') {
    const n = Number(raw.doubleValue);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function fsGetString(
  fields: Record<string, Record<string, unknown>> | undefined,
  key: string,
  fallback = ''
): string {
  const raw = fields?.[key];
  if (!raw || typeof raw !== 'object') return fallback;
  return typeof raw.stringValue === 'string' ? raw.stringValue : fallback;
}

function getServerWibDateAndPeriod(now: Date = new Date()): { dateKey: string; periodKey: string } {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return { dateKey: `${y}-${m}-${d}`, periodKey: `${y}-${m}` };
}

async function fetchFirestoreDocWithToken(
  docPath: string,
  bearerToken: string
): Promise<{ exists: boolean; fields?: Record<string, Record<string, unknown>> }> {
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/${docPath}`;
  const resp = await fetch(base, {
    method: 'GET',
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (resp.status === 404) {
    return { exists: false };
  }
  if (!resp.ok) {
    return { exists: false };
  }
  const json = (await resp.json()) as { fields?: Record<string, Record<string, unknown>> };
  return { exists: true, fields: json.fields || {} };
}

async function patchFirestoreDocWithToken(
  docPath: string,
  bearerToken: string,
  fields: Record<string, Record<string, unknown>>,
  fieldPaths: string[]
): Promise<{ ok: boolean; status: number }> {
  const maskQuery = fieldPaths
    .map((fp) => `updateMask.fieldPaths=${encodeURIComponent(fp)}`)
    .join('&');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/${docPath}?${maskQuery}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  return { ok: resp.ok, status: resp.status };
}

export async function handlePhotoBgQuota(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req, 30, 60_000)) {
    sendJson(res, 429, {
      error: 'Terlalu banyak permintaan hapus background. Coba lagi sebentar lagi.',
    });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const authHeader = getHeaderString(req, 'authorization');
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = tokenMatch?.[1]?.trim() || '';
  if (!bearerToken) {
    sendJson(res, 401, { error: 'Token autentikasi tidak ditemukan.' });
    return;
  }

  const body = parseJsonBody(req);
  const action = body.action === 'consume' ? 'consume' : body.action === 'check' ? 'check' : null;
  if (!action) {
    sendJson(res, 400, { error: 'Parameter action tidak valid (gunakan check atau consume).' });
    return;
  }

  try {
    const uidEncoded = encodeURIComponent(user.uid);
    const [pricingDoc, subDoc, adminDoc] = await Promise.all([
      fetchFirestoreDocWithToken('appConfig/pricing', bearerToken),
      fetchFirestoreDocWithToken(`subscriptions/${uidEncoded}`, bearerToken),
      fetchFirestoreDocWithToken(`admins/${uidEncoded}`, bearerToken),
    ]);

    const isAdmin =
      adminDoc.exists ||
      (user.emailVerified && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL_SERVER);

    const pFields = pricingDoc.fields;
    const proDailyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'proDailyBgQuota', 5)));
    const proMonthlyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'proMonthlyBgQuota', 100)));
    const instDailyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'instDailyBgQuota', 12)));
    const instMonthlyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'instMonthlyBgQuota', 250)));
    const addonMaxCap = Math.max(
      1,
      Math.min(150, Math.floor(fsGetNumber(pFields, 'bgAddonMaxPurchaseQuota', 150)))
    );

    const sFields = subDoc.fields;
    const rawTier = fsGetString(sFields, 'tier', 'free');
    const rawStatus = fsGetString(sFields, 'status', 'active');
    const expiresAt = fsGetString(sFields, 'expiresAt', '');
    const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN;
    const isPaidActive =
      (rawTier === 'pro' || rawTier === 'institution') &&
      rawStatus === 'active' &&
      (!Number.isFinite(expiresMs) || expiresMs >= Date.now());

    const effectiveTier: 'free' | 'pro' | 'institution' = isPaidActive
      ? (rawTier as 'pro' | 'institution')
      : isAdmin
      ? 'institution'
      : 'free';

    const dailyLimit =
      effectiveTier === 'institution'
        ? instDailyLimit
        : effectiveTier === 'pro'
        ? proDailyLimit
        : 0;
    const monthlyLimit =
      effectiveTier === 'institution'
        ? instMonthlyLimit
        : effectiveTier === 'pro'
        ? proMonthlyLimit
        : 0;

    const { dateKey, periodKey } = getServerWibDateAndPeriod();
    const existingDailyDate = fsGetString(sFields, 'bgDailyUsedDate', '');
    const existingMonthlyPeriod = fsGetString(sFields, 'bgMonthlyUsedPeriod', '');
    const dailyUsed =
      existingDailyDate === dateKey
        ? Math.max(0, Math.floor(fsGetNumber(sFields, 'bgDailyUsedCount', 0)))
        : 0;
    const monthlyUsed =
      existingMonthlyPeriod === periodKey
        ? Math.max(0, Math.floor(fsGetNumber(sFields, 'bgMonthlyUsedCount', 0)))
        : 0;
    const addonBalance = Math.max(
      0,
      Math.min(addonMaxCap, Math.floor(fsGetNumber(sFields, 'bgAddonQuotaRemaining', 0)))
    );

    const buildQuotaPayload = (dUsed: number, mUsed: number, aBal: number) => {
      const dRem = Math.max(0, dailyLimit - dUsed);
      const mRem = Math.max(0, monthlyLimit - mUsed);
      const canInc = (isPaidActive || isAdmin) && dRem > 0 && mRem > 0;
      const canAdd = (isPaidActive || isAdmin) && aBal > 0;
      return {
        tier: effectiveTier,
        isEligible: isPaidActive || isAdmin,
        dateKey,
        periodKey,
        dailyLimit,
        dailyUsed: dUsed,
        dailyRemaining: dRem,
        monthlyLimit,
        monthlyUsed: mUsed,
        monthlyRemaining: mRem,
        addonBalance: aBal,
        addonMaxCap,
        maxPurchasableAddon: Math.max(0, addonMaxCap - aBal),
        canUseIncluded: canInc,
        canUseAddon: canAdd,
        canUseNow: isAdmin || canInc || canAdd,
        nextSource: canInc ? 'included' : canAdd ? 'addon' : isAdmin ? 'included' : 'none',
      };
    };

    const currentQuota = buildQuotaPayload(dailyUsed, monthlyUsed, addonBalance);

    if (!isPaidActive && !isAdmin) {
      sendJson(res, 403, {
        ok: false,
        code: 'tier_locked',
        error:
          'Fitur Hapus Background AI & Ganti Warna Latar hanya tersedia untuk pelanggan aktif paket Pro dan Instansi/Percetakan.',
        quota: currentQuota,
      });
      return;
    }

    const canUseIncluded = dailyUsed < dailyLimit && monthlyUsed < monthlyLimit;
    const canUseAddon = addonBalance > 0;

    if (!isAdmin && !canUseIncluded && !canUseAddon) {
      sendJson(res, 403, {
        ok: false,
        code: 'quota_exhausted',
        error:
          'Kuota Hapus Background paket harian/bulanan Anda sudah habis dan saldo Add-On kosong. Beli Add-On kuota permanen di halaman Paket.',
        quota: currentQuota,
      });
      return;
    }

    if (action === 'check') {
      sendJson(res, 200, {
        ok: true,
        action: 'check',
        source: canUseIncluded ? 'included' : canUseAddon ? 'addon' : 'admin',
        quota: currentQuota,
      });
      return;
    }

    // action === 'consume'
    if (isAdmin && !isPaidActive) {
      sendJson(res, 200, {
        ok: true,
        action: 'consume',
        source: 'admin',
        quota: currentQuota,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    if (canUseIncluded) {
      const nextDailyUsed = dailyUsed + 1;
      const nextMonthlyUsed = monthlyUsed + 1;
      const patch = await patchFirestoreDocWithToken(
        `subscriptions/${uidEncoded}`,
        bearerToken,
        {
          bgDailyUsedCount: { integerValue: String(nextDailyUsed) },
          bgDailyUsedDate: { stringValue: dateKey },
          bgMonthlyUsedCount: { integerValue: String(nextMonthlyUsed) },
          bgMonthlyUsedPeriod: { stringValue: periodKey },
          updatedAt: { stringValue: nowIso },
        },
        [
          'bgDailyUsedCount',
          'bgDailyUsedDate',
          'bgMonthlyUsedCount',
          'bgMonthlyUsedPeriod',
          'updatedAt',
        ]
      );
      if (!patch.ok) {
        sendJson(res, 409, {
          ok: false,
          code: 'quota_sync_failed',
          error: 'Gagal mencatat pemakaian kuota Hapus Background. Muat ulang lalu coba lagi.',
          quota: currentQuota,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        action: 'consume',
        source: 'included',
        quota: buildQuotaPayload(nextDailyUsed, nextMonthlyUsed, addonBalance),
      });
      return;
    }

    if (canUseAddon) {
      const nextAddon = Math.max(0, addonBalance - 1);
      const patch = await patchFirestoreDocWithToken(
        `subscriptions/${uidEncoded}`,
        bearerToken,
        {
          bgAddonQuotaRemaining: { integerValue: String(nextAddon) },
          updatedAt: { stringValue: nowIso },
        },
        ['bgAddonQuotaRemaining', 'updatedAt']
      );
      if (!patch.ok) {
        sendJson(res, 409, {
          ok: false,
          code: 'quota_sync_failed',
          error: 'Gagal memotong saldo Add-On Hapus Background. Muat ulang lalu coba lagi.',
          quota: currentQuota,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        action: 'consume',
        source: 'addon',
        quota: buildQuotaPayload(dailyUsed, monthlyUsed, nextAddon),
      });
      return;
    }

    // Fallback for Admin with exhausted counters on active paid plan
    sendJson(res, 200, {
      ok: true,
      action: 'consume',
      source: 'admin',
      quota: currentQuota,
    });
  } catch {
    sendJson(res, 500, {
      ok: false,
      code: 'server_error',
      error: 'Gagal memverifikasi kuota Hapus Background di server. Coba lagi sebentar lagi.',
    });
  }
}

// ============================================================================
// PRINT CALCULATOR AI DOCUMENT ANALYSIS (Vercel Serverless + Express Unified)
// ============================================================================

const PRINT_AI_MODEL = 'gemini-helium';
const PRINT_AI_ADDON_MAX_CAP = 300;
const PRINT_AI_MAX_SAMPLED_PAGES = 10;
const PRINT_AI_MAX_IMAGE_B64_CHARS = 180_000;
const PRINT_AI_MAX_TOTAL_B64_CHARS = 1_500_000;

let cachedGeminiClient: GoogleGenAI | null = null;

function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

interface ServerAiPrintQuotaState {
  isAdmin: boolean;
  isPaidActive: boolean;
  effectiveTier: 'free' | 'pro' | 'institution';
  dateKey: string;
  periodKey: string;
  dailyLimit: number;
  dailyUsed: number;
  monthlyLimit: number;
  monthlyUsed: number;
  addonBalance: number;
  addonMaxCap: number;
  canUseIncluded: boolean;
  canUseAddon: boolean;
  buildPayload: (dUsed: number, mUsed: number, aBal: number) => Record<string, unknown>;
}

async function resolveServerAiPrintQuotaState(
  user: { uid: string; email: string; emailVerified: boolean },
  bearerToken: string
): Promise<ServerAiPrintQuotaState> {
  const uidEncoded = encodeURIComponent(user.uid);
  const [pricingDoc, subDoc, adminDoc] = await Promise.all([
    fetchFirestoreDocWithToken('appConfig/pricing', bearerToken),
    fetchFirestoreDocWithToken(`subscriptions/${uidEncoded}`, bearerToken),
    fetchFirestoreDocWithToken(`admins/${uidEncoded}`, bearerToken),
  ]);

  const isAdmin =
    adminDoc.exists ||
    (user.emailVerified && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL_SERVER);

  const pFields = pricingDoc.fields;
  const proDailyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'proDailyAiPrintQuota', 10)));
  const proMonthlyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'proMonthlyAiPrintQuota', 150)));
  const instDailyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'instDailyAiPrintQuota', 30)));
  const instMonthlyLimit = Math.max(0, Math.round(fsGetNumber(pFields, 'instMonthlyAiPrintQuota', 500)));
  const addonMaxCap = Math.max(
    1,
    Math.min(
      PRINT_AI_ADDON_MAX_CAP,
      Math.floor(fsGetNumber(pFields, 'aiPrintAddonMaxPurchaseQuota', PRINT_AI_ADDON_MAX_CAP))
    )
  );

  const sFields = subDoc.fields;
  const rawTier = fsGetString(sFields, 'tier', 'free');
  const rawStatus = fsGetString(sFields, 'status', 'active');
  const expiresAt = fsGetString(sFields, 'expiresAt', '');
  const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN;
  const isPaidActive =
    (rawTier === 'pro' || rawTier === 'institution') &&
    rawStatus === 'active' &&
    (!Number.isFinite(expiresMs) || expiresMs >= Date.now());

  const effectiveTier: 'free' | 'pro' | 'institution' = isPaidActive
    ? (rawTier as 'pro' | 'institution')
    : isAdmin
      ? 'institution'
      : 'free';

  const dailyLimit =
    effectiveTier === 'institution'
      ? instDailyLimit
      : effectiveTier === 'pro'
        ? proDailyLimit
        : 0;
  const monthlyLimit =
    effectiveTier === 'institution'
      ? instMonthlyLimit
      : effectiveTier === 'pro'
        ? proMonthlyLimit
        : 0;

  const { dateKey, periodKey } = getServerWibDateAndPeriod();
  const existingDailyDate = fsGetString(sFields, 'aiPrintDailyUsedDate', '');
  const existingMonthlyPeriod = fsGetString(sFields, 'aiPrintMonthlyUsedPeriod', '');
  const dailyUsed =
    existingDailyDate === dateKey
      ? Math.max(0, Math.floor(fsGetNumber(sFields, 'aiPrintDailyUsedCount', 0)))
      : 0;
  const monthlyUsed =
    existingMonthlyPeriod === periodKey
      ? Math.max(0, Math.floor(fsGetNumber(sFields, 'aiPrintMonthlyUsedCount', 0)))
      : 0;
  const addonBalance = Math.max(
    0,
    Math.min(addonMaxCap, Math.floor(fsGetNumber(sFields, 'aiPrintAddonQuotaRemaining', 0)))
  );

  const buildPayload = (dUsed: number, mUsed: number, aBal: number) => {
    const dRem = Math.max(0, dailyLimit - dUsed);
    const mRem = Math.max(0, monthlyLimit - mUsed);
    const canInc = (isPaidActive || isAdmin) && dRem > 0 && mRem > 0;
    const canAdd = (isPaidActive || isAdmin) && aBal > 0;
    return {
      tier: effectiveTier,
      isEligible: isPaidActive || isAdmin,
      dateKey,
      periodKey,
      dailyLimit,
      dailyUsed: dUsed,
      dailyRemaining: dRem,
      monthlyLimit,
      monthlyUsed: mUsed,
      monthlyRemaining: mRem,
      addonBalance: aBal,
      addonMaxCap,
      maxPurchasableAddon: Math.max(0, addonMaxCap - aBal),
      canUseIncluded: canInc,
      canUseAddon: canAdd,
      canUseNow: isAdmin || canInc || canAdd,
      nextSource: canInc ? 'included' : canAdd ? 'addon' : isAdmin ? 'included' : 'none',
    };
  };

  return {
    isAdmin,
    isPaidActive,
    effectiveTier,
    dateKey,
    periodKey,
    dailyLimit,
    dailyUsed,
    monthlyLimit,
    monthlyUsed,
    addonBalance,
    addonMaxCap,
    canUseIncluded: dailyUsed < dailyLimit && monthlyUsed < monthlyLimit,
    canUseAddon: addonBalance > 0,
    buildPayload,
  };
}

export async function handlePrintAiQuota(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req, 40, 60_000)) {
    sendJson(res, 429, { error: 'Terlalu banyak permintaan pengecekan kuota AI.' });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  const authHeader = getHeaderString(req, 'authorization');
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = tokenMatch?.[1]?.trim() || '';
  if (!bearerToken) {
    sendJson(res, 401, { error: 'Token autentikasi tidak ditemukan.' });
    return;
  }

  try {
    const state = await resolveServerAiPrintQuotaState(user, bearerToken);
    const quota = state.buildPayload(state.dailyUsed, state.monthlyUsed, state.addonBalance);
    sendJson(res, 200, {
      ok: true,
      aiReady: getServerGeminiClient() !== null,
      quota,
    });
  } catch {
    sendJson(res, 500, {
      ok: false,
      code: 'server_error',
      error: 'Gagal memeriksa status kuota Analisis AI di server.',
    });
  }
}

interface IncomingSampledPage {
  pageNumber: number;
  detectedColorPct: number;
  inkDensityPct: number;
  detectedTier: 'bw' | 'color_low' | 'color_mid' | 'color_high';
  paperName: string;
  orientation: 'Portrait' | 'Landscape';
  imageBase64: string;
}

interface IncomingShopOption {
  id: string;
  name: string;
  sizeLabel?: string;
}

const VALID_COLOR_TIERS = new Set(['bw', 'color_low', 'color_mid', 'color_high']);
const VALID_SIDE_MODES = new Set(['simplex', 'duplex']);
const VALID_QUALITIES = new Set(['standard', 'photo', 'borderless']);
const VALID_NUPS = new Set(['1up', '2up', '4up', 'booklet']);
const VALID_PREFLIGHT_CATEGORIES = new Set([
  'blank_page',
  'low_resolution',
  'skew_orientation',
  'tight_margin',
  'scan_shadow',
  'other',
]);
const VALID_SEVERITIES = new Set(['info', 'warning', 'critical']);

const PRINT_AI_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    documentTypeLabel: {
      type: 'string',
      description: 'Short Indonesian label for document type, e.g. Skripsi / Makalah, Slide Presentasi, Brosur / Poster, Foto / Scan Dokumen, Modul / Buku.',
    },
    documentSummary: {
      type: 'string',
      description: 'Concise 1-2 sentence Indonesian summary of the document content and print characteristics.',
    },
    colorSuggestions: {
      type: 'array',
      description: 'Only include sampled pages where the local pixel color tier should be corrected (especially false positives from yellowed scans, camera shadows, faint watermarks, or tiny blue hyperlinks).',
      items: {
        type: 'object',
        properties: {
          pageNumber: { type: 'integer' },
          suggestedTier: { type: 'string', enum: ['bw', 'color_low', 'color_mid', 'color_high'] },
          reason: { type: 'string', description: 'Short Indonesian explanation (max 140 chars).' },
          isFalsePositive: { type: 'boolean' },
        },
        required: ['pageNumber', 'suggestedTier', 'reason', 'isFalsePositive'],
      },
    },
    blankPageNumbers: {
      type: 'array',
      description: 'Sampled page numbers that are visually blank or nearly blank (e.g. only stray page number or accidental empty page) and safe to exclude.',
      items: { type: 'integer' },
    },
    preflightIssues: {
      type: 'array',
      description: 'Print quality & preflight risks detected visually (low resolution/blur, crooked/upside-down scan, tight margins prone to binding cut, dark photo shadow, blank page). Max 8 items.',
      items: {
        type: 'object',
        properties: {
          pageNumber: { type: 'integer', description: 'Page number, or 0 if document-wide.' },
          category: {
            type: 'string',
            enum: ['blank_page', 'low_resolution', 'skew_orientation', 'tight_margin', 'scan_shadow', 'other'],
          },
          severity: { type: 'string', enum: ['info', 'warning', 'critical'] },
          title: { type: 'string', description: 'Short Indonesian title (max 70 chars).' },
          detail: { type: 'string', description: 'Actionable Indonesian detail (max 180 chars).' },
        },
        required: ['pageNumber', 'category', 'severity', 'title', 'detail'],
      },
    },
    printRecommendation: {
      type: 'object',
      properties: {
        paperTypeId: { type: 'string', description: 'Exact ID from available shop paperTypes, or empty string if current paper is already optimal.' },
        sideMode: { type: 'string', enum: ['simplex', 'duplex'] },
        printQualityId: { type: 'string', enum: ['standard', 'photo', 'borderless'] },
        nupLayoutId: { type: 'string', enum: ['1up', '2up', '4up', 'booklet'] },
        coverOptionId: { type: 'string', description: 'Exact ID from available shop coverOptions, or empty string if no cover needed.' },
        finishingIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exact IDs from available shop finishingOptions (max 3).',
        },
        rationale: { type: 'string', description: 'Concise Indonesian rationale explaining why this print spec fits the document (max 220 chars).' },
      },
      required: ['paperTypeId', 'sideMode', 'printQualityId', 'nupLayoutId', 'coverOptionId', 'finishingIds', 'rationale'],
    },
    spkOperatorNote: {
      type: 'string',
      description: 'Concise actionable Indonesian production instruction for the print operator SPK (no prices, max 260 chars).',
    },
  },
  required: [
    'documentTypeLabel',
    'documentSummary',
    'colorSuggestions',
    'blankPageNumbers',
    'preflightIssues',
    'printRecommendation',
    'spkOperatorNote',
  ],
};

function sanitizeShopOptionsList(raw: unknown, maxItems: number): IncomingShopOption[] {
  if (!Array.isArray(raw)) return [];
  const out: IncomingShopOption[] = [];
  for (const entry of raw.slice(0, maxItems)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 100) : '';
    const sizeLabel = typeof obj.sizeLabel === 'string' ? obj.sizeLabel.trim().slice(0, 40) : undefined;
    if (id && name) {
      out.push({ id, name, ...(sizeLabel ? { sizeLabel } : {}) });
    }
  }
  return out;
}

export async function handlePrintAiAnalyze(req: ApiRequest, res: ApiResponse): Promise<void> {
  setSecurityHeaders(res);
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
    return;
  }
  if (!checkRateLimit(req, 20, 60_000)) {
    sendJson(res, 429, {
      ok: false,
      code: 'rate_limited',
      error: 'Terlalu banyak permintaan analisis AI. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  const user = await authenticateRequest(req, res);
  if (!user) return;

  if (!checkUserRateLimit('print_ai_analyze', user.uid, 12, 60_000)) {
    sendJson(res, 429, {
      ok: false,
      code: 'rate_limited',
      error: 'Batas permintaan analisis AI per menit tercapai. Tunggu sebentar.',
    });
    return;
  }

  const authHeader = getHeaderString(req, 'authorization');
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const bearerToken = tokenMatch?.[1]?.trim() || '';
  if (!bearerToken) {
    sendJson(res, 401, { ok: false, error: 'Token autentikasi tidak ditemukan.' });
    return;
  }

  const aiClient = getServerGeminiClient();
  if (!aiClient) {
    sendJson(res, 503, {
      ok: false,
      code: 'ai_not_configured',
      error: 'Layanan AI server belum aktif (GEMINI_API_KEY belum dikonfigurasi di server/Vercel).',
    });
    return;
  }

  // 1. Validate tier & quota BEFORE invoking Gemini
  let quotaState: ServerAiPrintQuotaState;
  try {
    quotaState = await resolveServerAiPrintQuotaState(user, bearerToken);
  } catch {
    sendJson(res, 500, {
      ok: false,
      code: 'server_error',
      error: 'Gagal memverifikasi paket & kuota Analisis AI di server.',
    });
    return;
  }

  const currentQuota = quotaState.buildPayload(
    quotaState.dailyUsed,
    quotaState.monthlyUsed,
    quotaState.addonBalance
  );

  if (!quotaState.isPaidActive && !quotaState.isAdmin) {
    sendJson(res, 403, {
      ok: false,
      code: 'tier_locked',
      error:
        'Fitur Analisis & Optimasi Dokumen AI khusus untuk pelanggan aktif paket Pro dan Instansi/Percetakan.',
      quota: currentQuota,
    });
    return;
  }

  if (!quotaState.isAdmin && !quotaState.canUseIncluded && !quotaState.canUseAddon) {
    sendJson(res, 403, {
      ok: false,
      code: 'quota_exhausted',
      error:
        'Kuota Analisis AI harian/bulanan Anda sudah habis dan saldo Add-On kosong. Beli Add-On kuota permanen di halaman Paket.',
      quota: currentQuota,
    });
    return;
  }

  // 2. Validate & sanitize payload
  const body = parseJsonBody(req);
  const fileName =
    typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : 'Dokumen';
  const fileTypeRaw = typeof body.fileType === 'string' ? body.fileType.trim().toLowerCase() : 'pdf';
  const fileType = ['pdf', 'docx', 'pptx', 'image'].includes(fileTypeRaw) ? fileTypeRaw : 'pdf';
  const totalPages = Math.max(1, Math.min(5000, Math.floor(Number(body.totalPages) || 1)));
  const detectedPaperName =
    typeof body.detectedPaperName === 'string' ? body.detectedPaperName.trim().slice(0, 40) : 'A4';

  const rawPages = Array.isArray(body.pages) ? body.pages : [];
  if (rawPages.length === 0 || rawPages.length > PRINT_AI_MAX_SAMPLED_PAGES) {
    sendJson(res, 400, {
      ok: false,
      error: `Jumlah sampel halaman harus antara 1 hingga ${PRINT_AI_MAX_SAMPLED_PAGES} halaman.`,
    });
    return;
  }

  const sampledPages: IncomingSampledPage[] = [];
  let totalB64Chars = 0;

  for (const entry of rawPages) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const pageNumber = Math.floor(Number(obj.pageNumber));
    if (!Number.isFinite(pageNumber) || pageNumber < 1 || pageNumber > totalPages) continue;
    const rawB64 = typeof obj.imageBase64 === 'string' ? obj.imageBase64.trim() : '';
    const cleanedB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    if (
      !cleanedB64 ||
      cleanedB64.length > PRINT_AI_MAX_IMAGE_B64_CHARS ||
      !/^[A-Za-z0-9+/=]+$/.test(cleanedB64)
    ) {
      sendJson(res, 400, {
        ok: false,
        error: `Gambar sampel halaman ${pageNumber} terlalu besar atau format tidak valid.`,
      });
      return;
    }
    totalB64Chars += cleanedB64.length;
    if (totalB64Chars > PRINT_AI_MAX_TOTAL_B64_CHARS) {
      sendJson(res, 413, {
        ok: false,
        error: 'Total ukuran sampel gambar melebihi batas aman server. Coba lagi.',
      });
      return;
    }

    const tierRaw = typeof obj.detectedTier === 'string' ? obj.detectedTier : 'bw';
    const detectedTier = (
      VALID_COLOR_TIERS.has(tierRaw) ? tierRaw : 'bw'
    ) as IncomingSampledPage['detectedTier'];
    const detectedColorPct = Math.max(
      0,
      Math.min(100, Math.round((Number(obj.detectedColorPct) || 0) * 100) / 100)
    );
    const inkDensityPct = Math.max(
      0,
      Math.min(100, Math.round((Number(obj.inkDensityPct) || 0) * 100) / 100)
    );
    const paperName =
      typeof obj.paperName === 'string' ? obj.paperName.trim().slice(0, 40) : detectedPaperName;
    const orientation = obj.orientation === 'Landscape' ? 'Landscape' : 'Portrait';

    sampledPages.push({
      pageNumber,
      detectedColorPct,
      inkDensityPct,
      detectedTier,
      paperName,
      orientation,
      imageBase64: cleanedB64,
    });
  }

  if (sampledPages.length === 0) {
    sendJson(res, 400, { ok: false, error: 'Tidak ada halaman valid yang dapat dianalisis.' });
    return;
  }

  const rawShop =
    body.shopOptions && typeof body.shopOptions === 'object'
      ? (body.shopOptions as Record<string, unknown>)
      : {};
  const paperTypes = sanitizeShopOptionsList(rawShop.paperTypes, 25);
  const coverOptions = sanitizeShopOptionsList(rawShop.coverOptions, 20);
  const finishingOptions = sanitizeShopOptionsList(rawShop.finishingOptions, 30);

  const paperMap = new Map(paperTypes.map((p) => [p.id, p]));
  const coverMap = new Map(coverOptions.map((c) => [c.id, c]));
  const finishingMap = new Map(finishingOptions.map((f) => [f.id, f]));
  const sampledPageMap = new Map(sampledPages.map((p) => [p.pageNumber, p]));

  // 3. Build multimodal Gemini prompt
  const pageMetadataLines = sampledPages
    .map(
      (p) =>
        `- Halaman ${p.pageNumber}: tier lokal="${p.detectedTier}", colorPct=${p.detectedColorPct}%, inkDensity=${p.inkDensityPct}%, kertas=${p.paperName} (${p.orientation})`
    )
    .join('\n');

  const promptText = [
    `Analisis dokumen percetakan berikut untuk meja kasir di Indonesia.`,
    `Nama file: "${fileName}" (${fileType.toUpperCase()}), total halaman dokumen: ${totalPages}, kertas dominan terdeteksi: ${detectedPaperName}.`,
    `Berikut data hasil pindai piksel lokal untuk ${sampledPages.length} halaman sampel (gambar dilampirkan berurutan):`,
    pageMetadataLines,
    ``,
    `Daftar opsi layanan AKTIF di profil harga toko (HANYA gunakan ID persis dari daftar ini untuk printRecommendation):`,
    `paperTypes: ${JSON.stringify(paperTypes)}`,
    `coverOptions: ${JSON.stringify(coverOptions)}`,
    `finishingOptions: ${JSON.stringify(finishingOptions)}`,
    ``,
    `Tugas wajib:`,
    `1. Filter salah deteksi warna (colorSuggestions): Periksa tiap gambar sampel. Jika halaman sebenarnya dokumen hitam-putih (teks/tabel/scan), namun piksel lokal menandai warna karena kertas scan kekuningan, bayangan foto HP, watermark tipis, atau 1-2 tautan biru kecil, sarankan "bw" dengan isFalsePositive=true. Jika ada halaman warna yang tier lokalnya kurang tepat (misalnya foto penuh tapi masuk color_low), sarankan tier yang tepat. Jangan masukkan halaman yang tier lokalnya sudah benar.`,
    `2. Halaman kosong (blankPageNumbers): Tandai nomor halaman sampel yang tampak kosong/hampir kosong dan aman dikecualikan dari cetak.`,
    `3. Audit preflight cetak (preflightIssues): Laporkan masalah visual nyata seperti resolusi rendah/blur, miring/terbalik, margin terlalu mepet rawan terpotong jilid, atau bayangan gelap foto dokumen.`,
    `4. Rekomendasi paket cetak (printRecommendation): Pilih jenis kertas, sideMode (simplex/duplex), printQualityId (standard/photo/borderless), nupLayoutId (1up/2up/4up/booklet), coverOptionId (jika dokumen banyak halaman seperti skripsi/makalah/modul), dan finishingIds yang paling masuk akal sesuai jenis dokumen dan jumlah halaman (${totalPages} hal). Gunakan ID persis dari daftar toko di atas.`,
    `5. Catatan SPK Operator (spkOperatorNote): Buat 1 catatan produksi singkat bahasa Indonesia untuk operator printer (tanpa menyebut harga Rupiah).`,
  ].join('\n');

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: 'image/jpeg'; data: string }
  > = [{ type: 'text', text: promptText }];

  for (const pg of sampledPages) {
    inputBlocks.push({
      type: 'text',
      text: `[Gambar Halaman ${pg.pageNumber} — tier lokal: ${pg.detectedTier}, colorPct: ${pg.detectedColorPct}%, inkDensity: ${pg.inkDensityPct}%]`,
    });
    inputBlocks.push({
      type: 'image',
      mime_type: 'image/jpeg',
      data: pg.imageBase64,
    });
  }

  let rawOutputText = '';
  try {
    const runGeminiCall = async () => {
      const interaction = await aiClient.interactions.create({
        model: PRINT_AI_MODEL,
        system_instruction:
          'Anda adalah asisten preflight percetakan profesional di Indonesia. Berikan hasil analisis akurat, ringkas, objektif dalam bahasa Indonesia sesuai skema JSON yang diminta. Jangan mengarang nomor halaman di luar daftar sampel dan jangan mengarang ID opsi toko di luar daftar yang diberikan.',
        input: inputBlocks,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PRINT_AI_RESPONSE_SCHEMA,
        },
        store: false,
      });
      return interaction.output_text?.trim() || '';
    };

    try {
      rawOutputText = await withTimeout(runGeminiCall(), 24_000, '');
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : '';
      if (/429|503|unavailable|timeout/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 900));
        rawOutputText = await withTimeout(runGeminiCall(), 24_000, '');
      } else {
        throw firstErr;
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (/PERMISSION_DENIED|API_KEY_INVALID|403|401/i.test(errMsg)) {
      sendJson(res, 502, {
        ok: false,
        code: 'ai_key_error',
        error:
          'Kunci API Gemini di server tidak valid atau tidak memiliki izin. Periksa pengaturan GEMINI_API_KEY di Secrets / Vercel.',
      });
      return;
    }
    if (/RESOURCE_EXHAUSTED|429/i.test(errMsg)) {
      sendJson(res, 429, {
        ok: false,
        code: 'ai_rate_limited',
        error: 'Layanan AI sedang sibuk (batas permintaan tercapai). Kuota Anda tidak dipotong; silakan coba lagi sebentar.',
      });
      return;
    }
    sendJson(res, 502, {
      ok: false,
      code: 'ai_upstream_error',
      error: 'Gagal menganalisis dokumen dengan AI. Kuota Anda tidak dipotong; silakan coba lagi.',
    });
    return;
  }

  if (!rawOutputText) {
    sendJson(res, 504, {
      ok: false,
      code: 'ai_timeout',
      error: 'Respons AI melebihi batas waktu. Kuota Anda tidak dipotong; silakan coba lagi.',
    });
    return;
  }

  let parsed: Record<string, unknown>;
  try {
    const cleanedJson = rawOutputText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
  } catch {
    sendJson(res, 502, {
      ok: false,
      code: 'ai_parse_error',
      error: 'Format hasil AI tidak dapat dibaca. Kuota Anda tidak dipotong; silakan coba ulang.',
    });
    return;
  }

  // 4. Sanitize structured AI response strictly against sampled pages & active shop options
  const documentTypeLabel =
    typeof parsed.documentTypeLabel === 'string' && parsed.documentTypeLabel.trim()
      ? parsed.documentTypeLabel.trim().slice(0, 60)
      : 'Dokumen Cetak';
  const documentSummary =
    typeof parsed.documentSummary === 'string' && parsed.documentSummary.trim()
      ? parsed.documentSummary.trim().slice(0, 320)
      : 'Analisis visual selesai dilakukan pada sampel halaman dokumen.';

  const seenColorPages = new Set<number>();
  const colorSuggestions = Array.isArray(parsed.colorSuggestions)
    ? parsed.colorSuggestions
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const pageNumber = Math.floor(Number(obj.pageNumber));
          const sampled = sampledPageMap.get(pageNumber);
          if (!sampled || seenColorPages.has(pageNumber)) return null;
          const suggestedTier =
            typeof obj.suggestedTier === 'string' && VALID_COLOR_TIERS.has(obj.suggestedTier)
              ? (obj.suggestedTier as IncomingSampledPage['detectedTier'])
              : null;
          if (!suggestedTier || suggestedTier === sampled.detectedTier) return null;
          seenColorPages.add(pageNumber);
          return {
            pageNumber,
            currentTier: sampled.detectedTier,
            suggestedTier,
            reason:
              typeof obj.reason === 'string' && obj.reason.trim()
                ? obj.reason.trim().slice(0, 180)
                : 'Penyesuaian kategori warna berdasarkan inspeksi visual AI.',
            isFalsePositive: Boolean(obj.isFalsePositive),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  const blankPageNumbers = Array.isArray(parsed.blankPageNumbers)
    ? Array.from(
        new Set(
          parsed.blankPageNumbers
            .map((n) => Math.floor(Number(n)))
            .filter((n) => sampledPageMap.has(n))
        )
      ).sort((a, b) => a - b)
    : [];

  const preflightIssues = Array.isArray(parsed.preflightIssues)
    ? parsed.preflightIssues
        .slice(0, 8)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const rawPg = Math.floor(Number(obj.pageNumber));
          const pageNumber = rawPg > 0 && sampledPageMap.has(rawPg) ? rawPg : null;
          const category =
            typeof obj.category === 'string' && VALID_PREFLIGHT_CATEGORIES.has(obj.category)
              ? obj.category
              : 'other';
          const severity =
            typeof obj.severity === 'string' && VALID_SEVERITIES.has(obj.severity)
              ? obj.severity
              : 'info';
          const title =
            typeof obj.title === 'string' && obj.title.trim()
              ? obj.title.trim().slice(0, 90)
              : 'Catatan Preflight';
          const detail =
            typeof obj.detail === 'string' && obj.detail.trim()
              ? obj.detail.trim().slice(0, 220)
              : '';
          if (!detail) return null;
          return { pageNumber, category, severity, title, detail };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : [];

  const rawRec =
    parsed.printRecommendation && typeof parsed.printRecommendation === 'object'
      ? (parsed.printRecommendation as Record<string, unknown>)
      : {};
  const recPaperId =
    typeof rawRec.paperTypeId === 'string' && paperMap.has(rawRec.paperTypeId.trim())
      ? rawRec.paperTypeId.trim()
      : null;
  const recSideMode =
    typeof rawRec.sideMode === 'string' && VALID_SIDE_MODES.has(rawRec.sideMode)
      ? rawRec.sideMode
      : null;
  const recQualityId =
    typeof rawRec.printQualityId === 'string' && VALID_QUALITIES.has(rawRec.printQualityId)
      ? rawRec.printQualityId
      : null;
  const recNupId =
    typeof rawRec.nupLayoutId === 'string' && VALID_NUPS.has(rawRec.nupLayoutId)
      ? rawRec.nupLayoutId
      : null;
  const recCoverId =
    typeof rawRec.coverOptionId === 'string' && coverMap.has(rawRec.coverOptionId.trim())
      ? rawRec.coverOptionId.trim()
      : null;
  const recFinishingIds = Array.isArray(rawRec.finishingIds)
    ? Array.from(
        new Set(
          rawRec.finishingIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => finishingMap.has(id))
        )
      ).slice(0, 3)
    : [];
  const recRationale =
    typeof rawRec.rationale === 'string' && rawRec.rationale.trim()
      ? rawRec.rationale.trim().slice(0, 260)
      : 'Rekomendasi disesuaikan dengan jenis dokumen dan daftar layanan aktif toko Anda.';

  const spkOperatorNote =
    typeof parsed.spkOperatorNote === 'string' && parsed.spkOperatorNote.trim()
      ? parsed.spkOperatorNote.trim().slice(0, 280)
      : `Jenis: ${documentTypeLabel} (${totalPages} hal). Periksa hasil pratinjau sebelum cetak massal.`;

  const analysis = {
    analyzedAt: new Date().toISOString(),
    model: PRINT_AI_MODEL,
    sampledPageNumbers: sampledPages.map((p) => p.pageNumber),
    totalPages,
    documentTypeLabel,
    documentSummary,
    colorSuggestions,
    blankPageNumbers,
    preflightIssues,
    printRecommendation: {
      paperTypeId: recPaperId,
      paperLabel: recPaperId ? paperMap.get(recPaperId)?.name ?? null : null,
      sideMode: recSideMode,
      printQualityId: recQualityId,
      nupLayoutId: recNupId,
      coverOptionId: recCoverId,
      coverLabel: recCoverId ? coverMap.get(recCoverId)?.name ?? null : null,
      finishingIds: recFinishingIds,
      finishingLabels: recFinishingIds
        .map((id) => finishingMap.get(id)?.name)
        .filter((n): n is string => Boolean(n)),
      rationale: recRationale,
    },
    spkOperatorNote,
  };

  // 5. Deduct 1 quota ONLY AFTER Gemini succeeded
  const uidEncoded = encodeURIComponent(user.uid);
  const nowIso = new Date().toISOString();
  let updatedQuota = currentQuota;
  let quotaSource: 'included' | 'addon' | 'admin' = 'admin';

  if (quotaState.isPaidActive) {
    if (quotaState.canUseIncluded) {
      const nextDailyUsed = quotaState.dailyUsed + 1;
      const nextMonthlyUsed = quotaState.monthlyUsed + 1;
      const patch = await patchFirestoreDocWithToken(
        `subscriptions/${uidEncoded}`,
        bearerToken,
        {
          aiPrintDailyUsedCount: { integerValue: String(nextDailyUsed) },
          aiPrintDailyUsedDate: { stringValue: quotaState.dateKey },
          aiPrintMonthlyUsedCount: { integerValue: String(nextMonthlyUsed) },
          aiPrintMonthlyUsedPeriod: { stringValue: quotaState.periodKey },
          updatedAt: { stringValue: nowIso },
        },
        [
          'aiPrintDailyUsedCount',
          'aiPrintDailyUsedDate',
          'aiPrintMonthlyUsedCount',
          'aiPrintMonthlyUsedPeriod',
          'updatedAt',
        ]
      );
      if (patch.ok) {
        quotaSource = 'included';
        updatedQuota = quotaState.buildPayload(
          nextDailyUsed,
          nextMonthlyUsed,
          quotaState.addonBalance
        );
      } else if (!quotaState.isAdmin) {
        sendJson(res, 409, {
          ok: false,
          code: 'quota_sync_failed',
          error: 'Gagal mencatat pemakaian kuota Analisis AI. Muat ulang lalu coba lagi.',
          quota: currentQuota,
        });
        return;
      }
    } else if (quotaState.canUseAddon) {
      const nextAddon = Math.max(0, quotaState.addonBalance - 1);
      const patch = await patchFirestoreDocWithToken(
        `subscriptions/${uidEncoded}`,
        bearerToken,
        {
          aiPrintAddonQuotaRemaining: { integerValue: String(nextAddon) },
          updatedAt: { stringValue: nowIso },
        },
        ['aiPrintAddonQuotaRemaining', 'updatedAt']
      );
      if (patch.ok) {
        quotaSource = 'addon';
        updatedQuota = quotaState.buildPayload(
          quotaState.dailyUsed,
          quotaState.monthlyUsed,
          nextAddon
        );
      } else if (!quotaState.isAdmin) {
        sendJson(res, 409, {
          ok: false,
          code: 'quota_sync_failed',
          error: 'Gagal memotong saldo Add-On Analisis AI. Muat ulang lalu coba lagi.',
          quota: currentQuota,
        });
        return;
      }
    }
  }

  sendJson(res, 200, {
    ok: true,
    source: quotaSource,
    quota: updatedQuota,
    analysis,
  });
}


