import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';

export interface ApiRequest {
  method?: string;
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

  let message = 'DNS terverifikasi penuh (CNAME & TXT cocok).';
  if (!cnameMatches && !txtMatches) {
    message = `Record CNAME (${expectedCname}) dan TXT verifikasi belum terdeteksi di DNS publik. Tunggu propagasi DNS 5–30 menit.`;
  } else if (!cnameMatches) {
    message = `TXT sudah terdeteksi, namun CNAME untuk ${hostname} belum mengarah ke ${expectedCname}.`;
  } else if (!txtMatches) {
    message = `CNAME sudah mengarah ke target, namun TXT _mycerticraft-verify.${hostname} belum cocok.`;
  }

  sendJson(res, 200, {
    verified,
    cnameMatches,
    txtMatches,
    expectedCname,
    observedCname,
    observedTxt,
    message,
    checkedAt: new Date().toISOString(),
  });
}
