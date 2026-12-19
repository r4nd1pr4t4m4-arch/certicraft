import crypto from 'node:crypto';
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
