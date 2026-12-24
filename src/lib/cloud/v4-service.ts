import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/firebase';
import { computePortalLookupHash } from '@/src/lib/cloud/crypto-hash';
import type {
  CertificateRevisionEntry,
  CustomDomainRecord,
  EmailGatewayProvider,
  EmailIntegrationRecord,
  EncryptedEmailProviderConfig,
  IssuedCertificateRecord,
  WhatsappIntegrationScope,
  WorkspaceAuditAction,
  WorkspaceAuditLogRecord,
  WorkspaceRecord,
} from '@/src/types/cloud';

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function safeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

// ============================================================================
// 1. WORKSPACE AUDIT LOG (APPEND-ONLY, INSTANSI ONLY)
// ============================================================================

export async function logWorkspaceAuditEvent(input: {
  workspaceId?: string;
  ownerUid?: string;
  actorUid: string;
  actorName: string;
  action: WorkspaceAuditAction;
  targetLabel: string;
  detail?: string;
}): Promise<void> {
  if (!input.workspaceId || !input.ownerUid) return;
  try {
    const id = safeId('aud');
    const record: WorkspaceAuditLogRecord = stripUndefined({
      id,
      workspaceId: input.workspaceId,
      ownerUid: input.ownerUid,
      actorUid: input.actorUid,
      actorName: (input.actorName || 'Anggota Tim').trim().slice(0, 100),
      action: input.action,
      targetLabel: (input.targetLabel || '-').trim().slice(0, 180),
      detail: input.detail ? input.detail.trim().slice(0, 400) : undefined,
      createdAt: new Date().toISOString(),
    });
    await setDoc(doc(db, 'workspaceAuditLogs', id), record);
  } catch {
    // Non-fatal best-effort audit trail so primary user action always completes
  }
}

export async function listWorkspaceAuditLogs(
  ownerUid: string,
  workspaceId?: string,
  maxItems = 80
): Promise<WorkspaceAuditLogRecord[]> {
  try {
    const constraints = [where('ownerUid', '==', ownerUid)];
    if (workspaceId) constraints.push(where('workspaceId', '==', workspaceId));
    const q = query(
      collection(db, 'workspaceAuditLogs'),
      ...constraints,
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WorkspaceAuditLogRecord);
  } catch {
    // Fallback without composite index requirement if index is still building
    try {
      const q = query(
        collection(db, 'workspaceAuditLogs'),
        where('ownerUid', '==', ownerUid),
        limit(maxItems)
      );
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => d.data() as WorkspaceAuditLogRecord);
      return rows
        .filter((r) => (!workspaceId ? true : r.workspaceId === workspaceId))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'workspaceAuditLogs');
      return [];
    }
  }
}

// ============================================================================
// 2. EMAIL GATEWAY BYOK (100% ENCRYPTED AES-256-GCM + AAD)
// ============================================================================

export interface EmailGatewayStatus {
  mode: 'byok';
  encryptionReady: boolean;
  providers: EmailGatewayProvider[];
}

export interface WorkspaceEmailIntegrationOption {
  workspace: WorkspaceRecord;
  integration: EmailIntegrationRecord;
}

export function getEmailIntegrationDocId(scope: WhatsappIntegrationScope, scopeId: string): string {
  return scope === 'workspace' ? `ws_${scopeId}` : `user_${scopeId}`;
}

export function getConfiguredEmailProviders(
  record: EmailIntegrationRecord | null | undefined
): EmailGatewayProvider[] {
  if (!record?.providers) return [];
  const order: EmailGatewayProvider[] = ['smtp', 'resend', 'brevo'];
  return order.filter((p) => Boolean(record.providers[p]?.ciphertext));
}

export async function fetchEmailGatewayStatus(): Promise<EmailGatewayStatus> {
  try {
    const res = await fetch('/api/email/status');
    if (!res.ok) throw new Error();
    const data = (await res.json()) as Partial<EmailGatewayStatus>;
    return {
      mode: 'byok',
      encryptionReady: Boolean(data.encryptionReady),
      providers: Array.isArray(data.providers) ? data.providers : ['smtp', 'resend', 'brevo'],
    };
  } catch {
    return { mode: 'byok', encryptionReady: false, providers: ['smtp', 'resend', 'brevo'] };
  }
}

export async function fetchEmailIntegration(
  scope: WhatsappIntegrationScope,
  scopeId: string
): Promise<EmailIntegrationRecord | null> {
  if (!scopeId) return null;
  const docId = getEmailIntegrationDocId(scope, scopeId);
  try {
    const snap = await getDoc(doc(db, 'emailIntegrations', docId));
    return snap.exists() ? (snap.data() as EmailIntegrationRecord) : null;
  } catch {
    return null;
  }
}

export async function listAccessibleWorkspaceEmailIntegrations(
  workspaces: WorkspaceRecord[]
): Promise<WorkspaceEmailIntegrationOption[]> {
  const results = await Promise.all(
    workspaces.map(async (ws) => {
      const integration = await fetchEmailIntegration('workspace', ws.id);
      if (!integration || getConfiguredEmailProviders(integration).length === 0) return null;
      return { workspace: ws, integration };
    })
  );
  return results.filter((item): item is WorkspaceEmailIntegrationOption => item !== null);
}

export function isValidEmailFormat(raw: string): boolean {
  const clean = raw.trim();
  if (!clean || clean.length > 180) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export async function saveEmailProviderConfig(input: {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  ownerUid: string;
  provider: EmailGatewayProvider;
  fromName: string;
  fromEmail: string;
  apiKey?: string;
  smtp?: { host: string; port: number; user: string; pass: string; secure: boolean };
  existing?: EmailIntegrationRecord | null;
}): Promise<EmailIntegrationRecord> {
  const headers = await getBearerHeaders();
  const body: Record<string, unknown> = {
    scope: input.scope,
    scopeId: input.scopeId,
    provider: input.provider,
    fromName: input.fromName.trim(),
    fromEmail: input.fromEmail.trim().toLowerCase(),
  };
  if (input.provider === 'smtp' && input.smtp) {
    body.host = input.smtp.host.trim().toLowerCase();
    body.port = input.smtp.port;
    body.user = input.smtp.user.trim();
    body.pass = input.smtp.pass;
    body.secure = input.smtp.secure;
  } else {
    body.apiKey = (input.apiKey || '').trim();
  }

  const res = await fetch('/api/email/encrypt', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ciphertext?: string;
    maskedHint?: string;
    fromName?: string;
    fromEmail?: string;
    smtpHost?: string;
    smtpPort?: number;
    error?: string;
  };
  if (!res.ok || !data.ciphertext) {
    throw new Error(data.error || 'Gagal mengenkripsi kredensial email di server.');
  }

  const now = new Date().toISOString();
  const docId = getEmailIntegrationDocId(input.scope, input.scopeId);
  const newEntry: EncryptedEmailProviderConfig = stripUndefined({
    ciphertext: data.ciphertext,
    maskedHint: data.maskedHint || '••••',
    fromName: data.fromName || input.fromName.trim(),
    fromEmail: data.fromEmail || input.fromEmail.trim().toLowerCase(),
    smtpHost: data.smtpHost,
    smtpPort: data.smtpPort,
    configuredAt: now,
  });

  const nextProviders: Partial<Record<EmailGatewayProvider, EncryptedEmailProviderConfig>> = {
    ...(input.existing?.providers || {}),
    [input.provider]: newEntry,
  };
  const nextDefault = input.existing?.defaultProvider ?? input.provider;

  const record: EmailIntegrationRecord = stripUndefined({
    id: docId,
    scope: input.scope,
    ownerUid: input.ownerUid,
    workspaceId: input.scope === 'workspace' ? input.scopeId : undefined,
    defaultProvider: nextDefault,
    providers: nextProviders,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'emailIntegrations', docId), record);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `emailIntegrations/${docId}`);
  }
  return record;
}

export async function setDefaultEmailProvider(input: {
  existing: EmailIntegrationRecord;
  provider: EmailGatewayProvider;
}): Promise<EmailIntegrationRecord> {
  const now = new Date().toISOString();
  const updated: EmailIntegrationRecord = {
    ...input.existing,
    defaultProvider: input.provider,
    updatedAt: now,
  };
  try {
    await updateDoc(doc(db, 'emailIntegrations', input.existing.id), {
      defaultProvider: input.provider,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `emailIntegrations/${input.existing.id}`);
  }
  return updated;
}

export async function deleteEmailProviderConfig(input: {
  existing: EmailIntegrationRecord;
  provider: EmailGatewayProvider;
}): Promise<EmailIntegrationRecord> {
  const nextProviders: Partial<Record<EmailGatewayProvider, EncryptedEmailProviderConfig>> = {
    ...input.existing.providers,
  };
  delete nextProviders[input.provider];
  const remaining = (['smtp', 'resend', 'brevo'] as EmailGatewayProvider[]).filter((p) =>
    Boolean(nextProviders[p]?.ciphertext)
  );
  const nextDefault =
    input.existing.defaultProvider && remaining.includes(input.existing.defaultProvider)
      ? input.existing.defaultProvider
      : remaining[0];
  const now = new Date().toISOString();
  const updated: EmailIntegrationRecord = stripUndefined({
    ...input.existing,
    defaultProvider: nextDefault,
    providers: nextProviders,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'emailIntegrations', input.existing.id), updated);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `emailIntegrations/${input.existing.id}`);
  }
  return updated;
}

export async function recordEmailTestResult(input: {
  existing: EmailIntegrationRecord;
  provider: EmailGatewayProvider;
  status: 'ok' | 'failed';
  message: string;
}): Promise<EmailIntegrationRecord> {
  const current = input.existing.providers[input.provider];
  if (!current) return input.existing;
  const now = new Date().toISOString();
  const nextEntry: EncryptedEmailProviderConfig = {
    ...current,
    lastTestedAt: now,
    lastTestStatus: input.status,
    lastTestMessage: input.message.slice(0, 240),
  };
  const updated: EmailIntegrationRecord = {
    ...input.existing,
    providers: { ...input.existing.providers, [input.provider]: nextEntry },
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'emailIntegrations', input.existing.id), stripUndefined(updated as unknown as Record<string, unknown>));
  } catch {
    // non-fatal
  }
  return updated;
}

export async function sendEmailViaServer(input: {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  provider: EmailGatewayProvider;
  ciphertext: string;
  to: string;
  subject: string;
  message: string;
  brandName?: string;
  brandColor?: string;
  recipientName?: string;
  eventTitle?: string;
  issuerName?: string;
  verifyUrl?: string;
  portalUrl?: string;
  accessCode?: string;
  certCode?: string;
  isTest?: boolean;
}): Promise<{ sent: boolean; provider: EmailGatewayProvider; detail?: string; error?: string }> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/email/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      sent?: boolean;
      detail?: string;
      error?: string;
    };
    if (!res.ok || !data.sent) {
      return {
        sent: false,
        provider: input.provider,
        error: data.error || 'Pengiriman email gagal.',
      };
    }
    return {
      sent: true,
      provider: input.provider,
      detail: data.detail || 'Terkirim',
    };
  } catch (err) {
    return {
      sent: false,
      provider: input.provider,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server email.',
    };
  }
}

// ============================================================================
// 3. GOOGLE SHEETS CSV PROXY
// ============================================================================

export async function fetchGoogleSheetCsv(url: string): Promise<{
  csv: string;
  sourceUrl: string;
  rowHint: number;
  fetchedAt: string;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Verifikasi email akun Google Anda terlebih dahulu untuk mengimpor Google Sheets.');
  }
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    throw new Error('Masukkan tautan Google Sheets yang valid terlebih dahulu.');
  }
  const headers = await getBearerHeaders();
  const res = await fetch('/api/sheets/fetch-csv', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url: cleanUrl }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    csv?: string;
    sourceUrl?: string;
    rowHint?: number;
    fetchedAt?: string;
    error?: string;
  };
  if (res.status === 401) {
    throw new Error(
      data.error || 'Sesi login telah berakhir atau tidak valid. Silakan masuk ulang lalu coba lagi.'
    );
  }
  if (res.status === 403) {
    throw new Error(
      data.error ||
        'Akses ditolak. Pastikan akun memiliki paket Pro/Instansi aktif dan tautan Google Sheets dapat dilihat siapa saja.'
    );
  }
  if (!res.ok || typeof data.csv !== 'string') {
    throw new Error(data.error || 'Gagal mengambil data CSV dari Google Sheets.');
  }
  return {
    csv: data.csv,
    sourceUrl: data.sourceUrl || cleanUrl,
    rowHint: data.rowHint ?? 0,
    fetchedAt: data.fetchedAt || new Date().toISOString(),
  };
}

// ============================================================================
// 4. CUSTOM DOMAIN CONFIG & HTTPS CHECK
// ============================================================================

export interface CustomDomainConfigInfo {
  expectedCname: string;
  isCustomConfigured: boolean;
  optionalNote: string;
}

export async function fetchCustomDomainConfig(): Promise<CustomDomainConfigInfo> {
  try {
    const res = await fetch('/api/domains/config');
    if (!res.ok) throw new Error();
    const data = (await res.json()) as Partial<CustomDomainConfigInfo>;
    return {
      expectedCname: data.expectedCname || 'cname.vercel-dns.com',
      isCustomConfigured: Boolean(data.isCustomConfigured),
      optionalNote:
        data.optionalNote ||
        'Fitur custom domain bersifat opsional. Peserta tetap dapat menggunakan tautan verifikasi default.',
    };
  } catch {
    return {
      expectedCname: 'cname.vercel-dns.com',
      isCustomConfigured: false,
      optionalNote:
        'Fitur custom domain bersifat opsional. Peserta tetap dapat menggunakan tautan verifikasi default.',
    };
  }
}

export async function verifyCustomDomainDnsAndHttps(domain: CustomDomainRecord): Promise<{
  verified: boolean;
  cnameMatches: boolean;
  txtMatches: boolean;
  expectedCname: string;
  httpsReachable: boolean;
  httpsStatus: number | null;
  message: string;
  domain: CustomDomainRecord;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/domains/verify-dns', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      hostname: domain.hostname,
      expectedTxtToken: domain.txtToken,
      checkHttps: true,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified?: boolean;
    cnameMatches?: boolean;
    txtMatches?: boolean;
    expectedCname?: string;
    httpsReachable?: boolean;
    httpsStatus?: number | null;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Gagal memeriksa DNS & HTTPS domain.');
  }
  const verified = Boolean(data.verified);
  const now = new Date().toISOString();
  const nextStatus = verified ? ('verified' as const) : ('failed' as const);
  const updated: CustomDomainRecord = stripUndefined({
    ...domain,
    dnsStatus: nextStatus,
    lastCheckMessage: data.message || (verified ? 'DNS terverifikasi.' : 'DNS belum cocok.'),
    verifiedAt: verified ? now : domain.verifiedAt,
    updatedAt: now,
  });
  try {
    await updateDoc(
      doc(db, 'customDomains', domain.id),
      stripUndefined({
        dnsStatus: nextStatus,
        lastCheckMessage: updated.lastCheckMessage,
        verifiedAt: updated.verifiedAt,
        updatedAt: now,
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customDomains/${domain.id}`);
  }
  return {
    verified,
    cnameMatches: Boolean(data.cnameMatches),
    txtMatches: Boolean(data.txtMatches),
    expectedCname: data.expectedCname || 'cname.vercel-dns.com',
    httpsReachable: Boolean(data.httpsReachable),
    httpsStatus: typeof data.httpsStatus === 'number' ? data.httpsStatus : null,
    message: updated.lastCheckMessage || '',
    domain: updated,
  };
}

// ============================================================================
// 5. PER-RECIPIENT RE-ISSUE / REVISION (KEEP QR & URL UNCHANGED)
// ============================================================================

export async function reviseIssuedCertificateWithHistory(input: {
  cert: IssuedCertificateRecord;
  actorName: string;
  note: string;
  patch: {
    recipientName: string;
    serialNumber?: string;
    recipientEmail?: string;
    recipientPhone?: string;
    validUntil?: string;
    publicValues?: Record<string, string>;
  };
}): Promise<{ updated: IssuedCertificateRecord; changes: string[] }> {
  const { cert, patch } = input;
  const changes: string[] = [];

  const nextName = patch.recipientName.trim() || cert.recipientName;
  if (nextName !== cert.recipientName) changes.push('Nama penerima');

  const nextSerial = (patch.serialNumber ?? '').trim() || undefined;
  if ((nextSerial || '') !== (cert.serialNumber || '')) changes.push('Nomor seri');

  const nextEmail = (patch.recipientEmail ?? '').trim().toLowerCase() || undefined;
  if ((nextEmail || '') !== (cert.recipientEmail || '').toLowerCase()) changes.push('Email');

  const nextPhone = (patch.recipientPhone ?? '').trim() || undefined;
  if ((nextPhone || '') !== (cert.recipientPhone || '')) changes.push('Nomor WA');

  const nextValidUntil = (patch.validUntil ?? '').trim() || undefined;
  if ((nextValidUntil || '') !== (cert.validUntil || '')) changes.push('Masa berlaku');

  const nextPublicValues = patch.publicValues ? { ...patch.publicValues } : cert.publicValues;
  if (patch.publicValues) {
    const prevKeys = Object.keys(cert.publicValues || {});
    const newKeys = Object.keys(patch.publicValues);
    const modifiedKeys = Array.from(new Set([...prevKeys, ...newKeys])).filter(
      (k) => (cert.publicValues?.[k] || '') !== (patch.publicValues?.[k] || '')
    );
    if (modifiedKeys.length > 0) {
      changes.push(`Data publik (${modifiedKeys.slice(0, 3).join(', ')})`);
    }
  }

  const now = new Date().toISOString();
  const entry: CertificateRevisionEntry = {
    at: now,
    byName: (input.actorName || 'Pengelola').trim().slice(0, 80),
    note: input.note.trim().slice(0, 220),
    changes: changes.length > 0 ? changes : ['Pembaruan catatan'],
  };
  const nextHistory = [entry, ...(cert.revisionHistory || [])].slice(0, 15);
  const nextCount = (cert.revisionCount || 0) + 1;

  const updatePayload = stripUndefined({
    recipientName: nextName,
    serialNumber: nextSerial,
    recipientEmail: nextEmail,
    recipientPhone: nextPhone,
    validUntil: nextValidUntil,
    publicValues: nextPublicValues,
    revisionCount: nextCount,
    lastRevisedAt: now,
    revisionHistory: nextHistory,
    updatedAt: now,
  });

  try {
    await updateDoc(doc(db, 'certificates', cert.code), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `certificates/${cert.code}`);
  }

  // Keep portalLookup in sync if email changed
  if (nextEmail && nextEmail !== (cert.recipientEmail || '').toLowerCase()) {
    try {
      const hash = await computePortalLookupHash(cert.portalSlug, nextEmail);
      await setDoc(doc(db, 'portalLookups', hash), {
        hash,
        portalSlug: cert.portalSlug,
        batchId: cert.batchId,
        ownerId: cert.ownerId,
        certCode: cert.code,
        createdAt: now,
      });
    } catch {
      // non-fatal lookup sync
    }
  }

  const updated: IssuedCertificateRecord = {
    ...cert,
    recipientName: nextName,
    serialNumber: nextSerial,
    recipientEmail: nextEmail,
    recipientPhone: nextPhone,
    validUntil: nextValidUntil,
    publicValues: nextPublicValues,
    revisionCount: nextCount,
    lastRevisedAt: now,
    revisionHistory: nextHistory,
    updatedAt: now,
  };

  return { updated, changes };
}
