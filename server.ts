import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load Firebase projectId from firebase-applet-config.json for cryptographic ID token verification
function loadFirebaseProjectId(): string {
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
  return (process.env.FIREBASE_PROJECT_ID || '').trim();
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

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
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
      // Force refresh once in case Google rotated keys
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

interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    res.status(401).json({ error: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }

  const verified = await verifyFirebaseIdToken(match[1].trim());
  if (!verified || !verified.emailVerified) {
    res.status(401).json({ error: 'Token sesi tidak valid atau email belum terverifikasi.' });
    return;
  }

  req.firebaseUser = verified;
  next();
}

// Lightweight per-IP sliding-window rate limiter for API routes
function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = (req.ip || 'unknown').replace(/^::ffff:/, '');
    const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs);

    if (timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Terlalu banyak permintaan dari jaringan Anda. Coba lagi sebentar lagi.',
      });
      return;
    }

    timestamps.push(now);
    buckets.set(key, timestamps);

    // Periodic cleanup to avoid unbounded memory growth
    if (buckets.size > 2000) {
      for (const [ip, list] of buckets.entries()) {
        const recent = list.filter((t) => now - t < windowMs);
        if (recent.length === 0) {
          buckets.delete(ip);
        } else {
          buckets.set(ip, recent);
        }
      }
    }

    next();
  };
}

function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const midtransProd = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Safe baseline security headers (iframe-compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const apiLimiter = createRateLimiter(45, 60_000);
  app.use('/api', apiLimiter);

  // --- Privacy-safe Server-Side IP Lock Fingerprint (authenticated, never stores raw IP) ---
  app.post('/api/templates/ip-fingerprint', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
    if (!templateId || !/^[a-zA-Z0-9_-]{4,64}$/.test(templateId)) {
      res.status(400).json({ error: 'Format templateId tidak valid.' });
      return;
    }

    // Rely strictly on req.ip (derived via Express trust proxy = 1) so clients cannot spoof X-Forwarded-For
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const normalizedIp = rawIp.replace(/^::ffff:/, '').trim() || 'unknown';

    const ipHash = crypto
      .createHmac('sha256', SERVER_IP_LOCK_SALT)
      .update(`${templateId}:${normalizedIp}`)
      .digest('hex')
      .slice(0, 32);

    res.json({ ipHash });
  });

  // --- Midtrans Payment Gateway Status (never leaks serverKey) ---
  app.get('/api/midtrans/status', (_req, res) => {
    const cfg = getMidtransConfig();
    res.json({
      configured: cfg.configured,
      isProduction: cfg.isProduction,
      clientKey: cfg.configured ? cfg.clientKey : null,
      snapJsUrl: cfg.snapJsUrl,
    });
  });

  // --- Create Midtrans Snap Transaction Token (authenticated) ---
  app.post('/api/midtrans/create-snap', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const cfg = getMidtransConfig();
    if (!cfg.configured) {
      res.status(503).json({
        configured: false,
        error:
          'Midtrans belum dikonfigurasi pada server (MIDTRANS_SERVER_KEY & MIDTRANS_CLIENT_KEY). Gunakan Konfirmasi Manual atau Saldo Akun.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const grossAmount = Number(body.grossAmount);
    const itemName = typeof body.itemName === 'string' ? body.itemName.trim().slice(0, 50) : 'Paket myCertiCraft';
    const customerName =
      typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 100) : 'Pelanggan myCertiCraft';
    const customerEmail =
      req.firebaseUser?.email ||
      (typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 160) : '');

    if (!orderId || !/^[a-zA-Z0-9_-]{4,64}$/.test(orderId)) {
      res.status(400).json({ error: 'Format orderId tidak valid.' });
      return;
    }
    if (!Number.isFinite(grossAmount) || grossAmount < 1000 || grossAmount > 100_000_000) {
      res.status(400).json({ error: 'Nominal pembayaran Midtrans minimal Rp 1.000.' });
      return;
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
        }),
      });

      const payload = (await midtransRes.json()) as {
        token?: string;
        redirect_url?: string;
        error_messages?: string[];
      };

      if (!midtransRes.ok || !payload.token) {
        res.status(502).json({
          error: payload.error_messages?.join('; ') || 'Midtrans menolak pembuatan transaksi.',
        });
        return;
      }

      res.json({
        token: payload.token,
        redirectUrl: payload.redirect_url || null,
        clientKey: cfg.clientKey,
        snapJsUrl: cfg.snapJsUrl,
      });
    } catch {
      res.status(502).json({ error: 'Gagal menghubungi server Midtrans.' });
    }
  });

  // --- Midtrans Webhook Endpoint (SHA-512 Signature Verification) ---
  app.post('/api/midtrans/webhook', (req, res) => {
    const cfg = getMidtransConfig();
    if (!cfg.configured) {
      res.status(503).json({ error: 'Midtrans webhook belum dikonfigurasi.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const orderId = typeof body.order_id === 'string' ? body.order_id : '';
    const statusCode = typeof body.status_code === 'string' ? body.status_code : '';
    const grossAmount = typeof body.gross_amount === 'string' ? body.gross_amount : '';
    const signatureKey = typeof body.signature_key === 'string' ? body.signature_key : '';

    if (!orderId || !statusCode || !grossAmount || !signatureKey) {
      res.status(400).json({ error: 'Payload webhook tidak lengkap.' });
      return;
    }

    const expectedSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${cfg.serverKey}`)
      .digest('hex');

    if (!timingSafeHexEqual(expectedSig, signatureKey)) {
      res.status(403).json({ error: 'Tanda tangan Midtrans tidak valid.' });
      return;
    }

    res.json({
      received: true,
      orderId,
      transactionStatus: typeof body.transaction_status === 'string' ? body.transaction_status : 'unknown',
    });
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      // Prevent @vite/client from opening a dead WebSocket when HMR is disabled in middlewareMode.
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(
          `export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  const style = document.querySelector('style[data-vite-dev-id="' + id + '"]');
  if (style) style.remove();
}
export function injectQuery(url) { return url; }
`
        );
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`myCertiCraft server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
