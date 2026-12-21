import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {
  handleDomainVerifyDns,
  handleIpFingerprint,
  handleMidtransCreateSnap,
  handleMidtransStatus,
  handleMidtransVerifyStatus,
  handleMidtransWebhook,
  handleWhatsappEncrypt,
  handleWhatsappSend,
  handleWhatsappStatus,
} from './api/_shared.js';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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

  // Shared API routes (identical logic to Vercel Serverless Functions in /api/*)
  app.post('/api/templates/ip-fingerprint', (req, res) => {
    void handleIpFingerprint(req, res);
  });
  app.get('/api/midtrans/status', (req, res) => {
    handleMidtransStatus(req, res);
  });
  app.post('/api/midtrans/create-snap', (req, res) => {
    void handleMidtransCreateSnap(req, res);
  });
  app.post('/api/midtrans/verify-status', (req, res) => {
    void handleMidtransVerifyStatus(req, res);
  });
  app.post('/api/midtrans/webhook', (req, res) => {
    handleMidtransWebhook(req, res);
  });
  app.get('/api/whatsapp/status', (req, res) => {
    handleWhatsappStatus(req, res);
  });
  app.post('/api/whatsapp/encrypt', (req, res) => {
    void handleWhatsappEncrypt(req, res);
  });
  app.post('/api/whatsapp/send', (req, res) => {
    void handleWhatsappSend(req, res);
  });
  app.post('/api/domains/verify-dns', (req, res) => {
    void handleDomainVerifyDns(req, res);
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
