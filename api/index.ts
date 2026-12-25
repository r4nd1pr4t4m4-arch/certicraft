import type { ApiRequest, ApiResponse } from './_shared.js';
import {
  handleDomainConfig,
  handleDomainVerifyDns,
  handleEmailEncrypt,
  handleEmailSend,
  handleEmailStatus,
  handleIpFingerprint,
  handleMidtransCreateSnap,
  handleMidtransStatus,
  handleMidtransVerifyStatus,
  handleMidtransWebhook,
  handleOgVerifyCard,
  handlePhotoBgQuota,
  handlePrintAiAnalyze,
  handlePrintAiQuota,
  handleSheetsFetchCsv,
  handleWhatsappEncrypt,
  handleWhatsappSend,
  handleWhatsappStatus,
} from './_shared.js';

function resolveApiRoute(req: ApiRequest): string {
  // Support Vercel rewrite query param (?__path=email/status)
  const q = req.query as Record<string, string | string[] | undefined> | undefined;
  const rawRouteParam = q?.__path;
  if (rawRouteParam) {
    const joined = Array.isArray(rawRouteParam) ? rawRouteParam.join('/') : rawRouteParam;
    const cleaned = joined.replace(/^\/+|\/+$/g, '');
    if (cleaned) return cleaned;
  }

  // Fallback to parsing req.url directly
  const rawUrl = typeof req.url === 'string' ? req.url : '';
  const pathOnly = rawUrl.split('?')[0] || '';
  return pathOnly.replace(/^\/api\/?/, '').replace(/^\/+|\/+$/g, '');
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const route = resolveApiRoute(req);

  switch (route) {
    case 'templates/ip-fingerprint':
      await handleIpFingerprint(req, res);
      return;
    case 'midtrans/status':
      handleMidtransStatus(req, res);
      return;
    case 'midtrans/create-snap':
      await handleMidtransCreateSnap(req, res);
      return;
    case 'midtrans/verify-status':
      await handleMidtransVerifyStatus(req, res);
      return;
    case 'midtrans/webhook':
      handleMidtransWebhook(req, res);
      return;
    case 'whatsapp/status':
      handleWhatsappStatus(req, res);
      return;
    case 'whatsapp/encrypt':
      await handleWhatsappEncrypt(req, res);
      return;
    case 'whatsapp/send':
      await handleWhatsappSend(req, res);
      return;
    case 'email/status':
      handleEmailStatus(req, res);
      return;
    case 'email/encrypt':
      await handleEmailEncrypt(req, res);
      return;
    case 'email/send':
      await handleEmailSend(req, res);
      return;
    case 'sheets/fetch-csv':
      await handleSheetsFetchCsv(req, res);
      return;
    case 'domains/config':
      handleDomainConfig(req, res);
      return;
    case 'domains/verify-dns':
      await handleDomainVerifyDns(req, res);
      return;
    case 'og/verify-card':
      await handleOgVerifyCard(req, res);
      return;
    case 'photo/bg-quota':
      await handlePhotoBgQuota(req, res);
      return;
    case 'print-calculator/ai-quota':
      await handlePrintAiQuota(req, res);
      return;
    case 'print-calculator/ai-analyze':
      await handlePrintAiAnalyze(req, res);
      return;
    default: {
      const payload = { error: `Endpoint API tidak ditemukan: /api/${route}` };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (typeof res.status === 'function') {
        const next = res.status(404);
        if (typeof next.json === 'function') {
          next.json(payload);
          return;
        }
      }
      res.statusCode = 404;
      res.end?.(JSON.stringify(payload));
    }
  }
}
