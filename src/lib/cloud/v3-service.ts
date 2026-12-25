import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/firebase';
import type {
  BatchApprovalRequestRecord,
  BrandKitRecord,
  CreatorPayoutRecord,
  CreatorPayoutStatus,
  CustomDomainRecord,
  DeliveryChannel,
  EncryptedWhatsappProviderConfig,
  IssuedCertificateRecord,
  PublicTemplateRecord,
  ReferralRecord,
  TemplateVersionRecord,
  WalletRecord,
  WhatsappGatewayProvider,
  WhatsappIntegrationRecord,
  WhatsappIntegrationScope,
  WorkspaceMemberRecord,
  WorkspaceRecord,
  WorkspaceRole,
} from '@/src/types/cloud';
import type { TemplateRecord } from '@/src/types/template';
import { evaluateCreatorPayoutEligibility } from './payout-eligibility';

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
// 1. MIDTRANS REAL-TIME STATUS VERIFICATION
// ============================================================================

export interface MidtransVerifyStatusResult {
  configured: boolean;
  found: boolean;
  orderId: string;
  transactionStatus: string;
  fraudStatus?: string | null;
  paymentType?: string | null;
  grossAmount?: number | null;
  transactionTime?: string | null;
  settled: boolean;
  verifiedAt?: string;
  message?: string;
  error?: string;
}

export async function verifyMidtransOrderStatus(
  orderId: string
): Promise<MidtransVerifyStatusResult> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/midtrans/verify-status', {
    method: 'POST',
    headers,
    body: JSON.stringify({ orderId }),
  });
  const text = await res.text();
  let data: Partial<MidtransVerifyStatusResult> & { error?: string } = {};
  try {
    data = JSON.parse(text) as Partial<MidtransVerifyStatusResult> & { error?: string };
  } catch {
    throw new Error('Server verifikasi Midtrans mengembalikan respons tidak valid.');
  }
  if (!res.ok && !data.transactionStatus) {
    throw new Error(data.error || 'Gagal memeriksa status Midtrans.');
  }
  return {
    configured: Boolean(data.configured),
    found: Boolean(data.found),
    orderId: data.orderId || orderId,
    transactionStatus: data.transactionStatus || 'unknown',
    fraudStatus: data.fraudStatus ?? null,
    paymentType: data.paymentType ?? null,
    grossAmount: data.grossAmount ?? null,
    transactionTime: data.transactionTime ?? null,
    settled: Boolean(data.settled),
    verifiedAt: data.verifiedAt || new Date().toISOString(),
    message: data.message,
    error: data.error,
  };
}

export async function syncMidtransStatusToOrder(
  orderId: string
): Promise<MidtransVerifyStatusResult> {
  const result = await verifyMidtransOrderStatus(orderId);
  if (result.configured && result.found && result.transactionStatus) {
    try {
      const now = new Date().toISOString();
      await updateDoc(
        doc(db, 'paymentRequests', orderId),
        stripUndefined({
          midtransTransactionStatus: result.transactionStatus.slice(0, 40),
          midtransPaymentType: result.paymentType ? result.paymentType.slice(0, 60) : undefined,
          midtransVerifiedAt: result.verifiedAt || now,
          updatedAt: now,
        })
      );
    } catch {
      // Non-fatal if already approved or read-only
    }
  }
  return result;
}

// ============================================================================
// 2. WHATSAPP MULTI-PROVIDER DELIVERY & PHONE NORMALIZER
// ============================================================================

export type WhatsappProvider = WhatsappGatewayProvider | 'wa_me';

export interface WhatsappGatewayStatus {
  mode: 'byok';
  encryptionReady: boolean;
  waMeFallback: boolean;
}

export interface WorkspaceWhatsappIntegrationOption {
  workspace: WorkspaceRecord;
  integration: WhatsappIntegrationRecord;
}

export function normalizeIndonesianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function isValidWhatsappPhone(raw: string): boolean {
  const normalized = normalizeIndonesianPhone(raw);
  return /^[1-9][0-9]{8,14}$/.test(normalized);
}

export function buildWaMeUrl(phone: string, message: string): string {
  const normalized = normalizeIndonesianPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function getWhatsappIntegrationDocId(
  scope: WhatsappIntegrationScope,
  scopeId: string
): string {
  const cleanId = scopeId.replace(/[^a-zA-Z0-9_-]/g, '');
  return scope === 'user' ? `user_${cleanId}` : `ws_${cleanId}`;
}

export function getConfiguredProviders(
  integration: WhatsappIntegrationRecord | null | undefined
): WhatsappGatewayProvider[] {
  if (!integration?.providers) return [];
  return (['fonnte', 'wablas', 'meta_cloud'] as const).filter(
    (p) => Boolean(integration.providers[p]?.ciphertext)
  );
}

export async function fetchWhatsappGatewayStatus(): Promise<WhatsappGatewayStatus> {
  try {
    const res = await fetch('/api/whatsapp/status', { cache: 'no-store' });
    if (!res.ok) return { mode: 'byok', encryptionReady: false, waMeFallback: true };
    const data = (await res.json()) as Partial<WhatsappGatewayStatus>;
    return {
      mode: 'byok',
      encryptionReady: Boolean(data.encryptionReady),
      waMeFallback: true,
    };
  } catch {
    return { mode: 'byok', encryptionReady: false, waMeFallback: true };
  }
}

export async function fetchWhatsappIntegration(
  scope: WhatsappIntegrationScope,
  scopeId: string
): Promise<WhatsappIntegrationRecord | null> {
  const docId = getWhatsappIntegrationDocId(scope, scopeId);
  try {
    const snap = await getDoc(doc(db, 'whatsappIntegrations', docId));
    return snap.exists() ? (snap.data() as WhatsappIntegrationRecord) : null;
  } catch {
    return null;
  }
}

export async function listAccessibleWorkspaceIntegrations(
  workspaces: WorkspaceRecord[]
): Promise<WorkspaceWhatsappIntegrationOption[]> {
  if (workspaces.length === 0) return [];
  const results = await Promise.all(
    workspaces.map(async (workspace) => {
      const integration = await fetchWhatsappIntegration('workspace', workspace.id);
      if (!integration || getConfiguredProviders(integration).length === 0) return null;
      return { workspace, integration };
    })
  );
  return results.filter((item): item is WorkspaceWhatsappIntegrationOption => item !== null);
}

export async function encryptWhatsappCredentialOnServer(params: {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  provider: WhatsappGatewayProvider;
  token: string;
  domain?: string;
  phoneNumberId?: string;
}): Promise<{
  ciphertext: string;
  maskedHint: string;
  domain?: string;
  phoneNumberIdMasked?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/whatsapp/encrypt', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ciphertext?: string;
    maskedHint?: string;
    domain?: string;
    phoneNumberIdMasked?: string;
    error?: string;
  };
  if (!res.ok || !data.ciphertext || !data.maskedHint) {
    throw new Error(data.error || 'Gagal mengenkripsi kredensial gateway di server.');
  }
  return {
    ciphertext: data.ciphertext,
    maskedHint: data.maskedHint,
    domain: data.domain,
    phoneNumberIdMasked: data.phoneNumberIdMasked,
  };
}

export async function saveWhatsappProviderConfig(params: {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  ownerUid: string;
  provider: WhatsappGatewayProvider;
  token: string;
  domain?: string;
  phoneNumberId?: string;
  existing: WhatsappIntegrationRecord | null;
}): Promise<WhatsappIntegrationRecord> {
  const encrypted = await encryptWhatsappCredentialOnServer({
    scope: params.scope,
    scopeId: params.scopeId,
    provider: params.provider,
    token: params.token,
    domain: params.domain,
    phoneNumberId: params.phoneNumberId,
  });

  const now = new Date().toISOString();
  const docId = getWhatsappIntegrationDocId(params.scope, params.scopeId);
  const providerConfig: EncryptedWhatsappProviderConfig = stripUndefined({
    ciphertext: encrypted.ciphertext,
    maskedHint: encrypted.maskedHint,
    domain: encrypted.domain,
    phoneNumberIdMasked: encrypted.phoneNumberIdMasked,
    configuredAt: now,
  });

  const nextProviders: Partial<Record<WhatsappGatewayProvider, EncryptedWhatsappProviderConfig>> = {
    ...(params.existing?.providers ?? {}),
    [params.provider]: providerConfig,
  };

  const nextRecord: WhatsappIntegrationRecord = stripUndefined({
    id: docId,
    scope: params.scope,
    ownerUid: params.ownerUid,
    workspaceId: params.scope === 'workspace' ? params.scopeId : undefined,
    defaultProvider: params.existing?.defaultProvider ?? params.provider,
    providers: nextProviders,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'whatsappIntegrations', docId), nextRecord);
    return nextRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `whatsappIntegrations/${docId}`);
  }
}

export async function setDefaultWhatsappProvider(params: {
  existing: WhatsappIntegrationRecord;
  provider: WhatsappGatewayProvider;
}): Promise<WhatsappIntegrationRecord> {
  const nextRecord: WhatsappIntegrationRecord = {
    ...params.existing,
    defaultProvider: params.provider,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'whatsappIntegrations', params.existing.id), nextRecord);
    return nextRecord;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `whatsappIntegrations/${params.existing.id}`
    );
  }
}

export async function deleteWhatsappProviderConfig(params: {
  existing: WhatsappIntegrationRecord;
  provider: WhatsappGatewayProvider;
}): Promise<WhatsappIntegrationRecord | null> {
  const nextProviders = { ...params.existing.providers };
  delete nextProviders[params.provider];
  const remaining = (['fonnte', 'wablas', 'meta_cloud'] as const).filter(
    (p) => Boolean(nextProviders[p]?.ciphertext)
  );

  try {
    if (remaining.length === 0) {
      await deleteDoc(doc(db, 'whatsappIntegrations', params.existing.id));
      return null;
    }
    const nextDefault =
      params.existing.defaultProvider && remaining.includes(params.existing.defaultProvider)
        ? params.existing.defaultProvider
        : remaining[0];
    const nextRecord: WhatsappIntegrationRecord = stripUndefined({
      ...params.existing,
      defaultProvider: nextDefault,
      providers: nextProviders,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, 'whatsappIntegrations', params.existing.id), nextRecord);
    return nextRecord;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `whatsappIntegrations/${params.existing.id}`
    );
  }
}

export async function recordWhatsappTestResult(params: {
  existing: WhatsappIntegrationRecord;
  provider: WhatsappGatewayProvider;
  status: 'ok' | 'failed';
  message: string;
}): Promise<WhatsappIntegrationRecord> {
  const currentProv = params.existing.providers[params.provider];
  if (!currentProv) return params.existing;
  const now = new Date().toISOString();
  const nextRecord: WhatsappIntegrationRecord = {
    ...params.existing,
    providers: {
      ...params.existing.providers,
      [params.provider]: stripUndefined({
        ...currentProv,
        lastTestedAt: now,
        lastTestStatus: params.status,
        lastTestMessage: params.message.slice(0, 180),
      }),
    },
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'whatsappIntegrations', params.existing.id), nextRecord);
    return nextRecord;
  } catch {
    return nextRecord;
  }
}

export async function sendWhatsappViaServer(params: {
  scope: WhatsappIntegrationScope;
  scopeId: string;
  provider: WhatsappGatewayProvider;
  ciphertext: string;
  phone: string;
  message: string;
  isTest?: boolean;
}): Promise<{ sent: boolean; detail?: string; error?: string }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/whatsapp/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    detail?: string;
    error?: string;
  };
  if (!res.ok || !data.sent) {
    return { sent: false, error: data.error || 'Gagal mengirim pesan WhatsApp.' };
  }
  return { sent: true, detail: data.detail };
}

export async function markCertificateDelivered(
  certCode: string,
  channel: DeliveryChannel = 'whatsapp'
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'certificates', certCode), {
      deliveryStatus: 'sent',
      deliveryChannel: channel,
      lastDeliveredAt: now,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `certificates/${certCode}`);
  }
}

// ============================================================================
// 3. CERTIFICATE LIFECYCLE, LINKEDIN & PUBLIC TELEMETRY
// ============================================================================

export function isCertificateExpired(validUntil?: string): boolean {
  if (!validUntil || !validUntil.trim()) return false;
  const dateOnly = validUntil.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dateOnly < today;
}

export function buildLinkedInCertUrl(
  cert: IssuedCertificateRecord,
  verifyUrl: string
): string {
  const params = new URLSearchParams();
  params.set('startTask', 'CERTIFICATION_NAME');
  params.set('name', cert.eventTitle.slice(0, 120));
  params.set('organizationName', cert.issuerName.slice(0, 120));

  const issueMatch = /^(\d{4})-(\d{2})/.exec(cert.issueDate || '');
  if (issueMatch) {
    params.set('issueYear', issueMatch[1]);
    params.set('issueMonth', String(Number(issueMatch[2])));
  }

  const expMatch = /^(\d{4})-(\d{2})/.exec(cert.validUntil || '');
  if (expMatch) {
    params.set('expirationYear', expMatch[1]);
    params.set('expirationMonth', String(Number(expMatch[2])));
  }

  params.set('certUrl', verifyUrl);
  params.set('certId', cert.serialNumber || cert.code);
  return `https://www.linkedin.com/profile/add?${params.toString()}`;
}

export async function recordCertificateScan(certCode: string): Promise<void> {
  const sessionKey = `mcc_scanned_${certCode}`;
  if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(sessionKey)) {
    return;
  }
  try {
    const ref = doc(db, 'certificates', certCode);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as IssuedCertificateRecord;
    const now = new Date().toISOString();
    await updateDoc(ref, {
      scanCount: (data.scanCount ?? 0) + 1,
      lastScannedAt: now,
      deliveryStatus: data.deliveryStatus === 'downloaded' ? 'downloaded' : 'opened',
      updatedAt: now,
    });
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(sessionKey, '1');
    }
  } catch {
    // Non-fatal telemetry
  }
}

export async function recordCertificateDownload(certCode: string): Promise<void> {
  try {
    const ref = doc(db, 'certificates', certCode);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as IssuedCertificateRecord;
    const now = new Date().toISOString();
    await updateDoc(ref, {
      downloadCount: (data.downloadCount ?? 0) + 1,
      lastDownloadedAt: now,
      deliveryStatus: 'downloaded',
      updatedAt: now,
    });
  } catch {
    // Non-fatal telemetry
  }
}

// ============================================================================
// 4. BRAND KIT (PRO & INSTANSI)
// ============================================================================

const SAFE_BRAND_IMAGE_DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_CLOUD_TEMPLATE_VERSION_LIMIT = 50;
const MAX_CLOUD_VERSION_BYTES = 920_000;

export function isSafeBrandAssetDataUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return SAFE_BRAND_IMAGE_DATA_URL_RE.test(url.trim());
}

function assertVerifiedUid(uid: string, actionLabel: string): void {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) {
    throw new Error('Sesi akun tidak valid atau telah berakhir. Silakan masuk kembali.');
  }
  if (!current.emailVerified) {
    throw new Error(`Verifikasi email akun Anda terlebih dahulu sebelum ${actionLabel}.`);
  }
}

export async function fetchMyBrandKit(uid: string): Promise<BrandKitRecord | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  const kitId = `kit_${uid}`;
  try {
    const snap = await getDoc(doc(db, 'brandKits', kitId));
    if (!snap.exists()) return null;
    const raw = snap.data() as BrandKitRecord;
    return {
      ...raw,
      assets: Array.isArray(raw.assets)
        ? raw.assets.filter((a) => Boolean(a?.id) && isSafeBrandAssetDataUrl(a?.dataUrl))
        : [],
    };
  } catch {
    return null;
  }
}

export async function saveBrandKit(kit: BrandKitRecord): Promise<BrandKitRecord> {
  assertVerifiedUid(kit.ownerUid, 'menyimpan Brand Kit ke Cloud');
  const safeAssets = Array.isArray(kit.assets)
    ? kit.assets.filter((a) => Boolean(a?.id) && isSafeBrandAssetDataUrl(a?.dataUrl)).slice(0, 24)
    : [];
  const clean: BrandKitRecord = stripUndefined({
    ...kit,
    id: `kit_${kit.ownerUid}`,
    orgName: kit.orgName.trim().slice(0, 160) || 'Instansi Saya',
    assets: safeAssets,
    updatedAt: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'brandKits', clean.id), clean);
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `brandKits/${clean.id}`);
  }
}

// ============================================================================
// 5. INSTITUTIONAL TEAM WORKSPACE, MEMBERS & BATCH APPROVALS
// ============================================================================

export async function listMyWorkspaces(
  uid: string,
  email?: string | null
): Promise<WorkspaceRecord[]> {
  try {
    const ownedSnap = await getDocs(
      query(collection(db, 'workspaces'), where('ownerUid', '==', uid), limit(50))
    );
    const map = new Map<string, WorkspaceRecord>();
    ownedSnap.docs.forEach((d) => {
      const rec = d.data() as WorkspaceRecord;
      map.set(rec.id, rec);
    });
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail) {
      try {
        const memberSnap = await getDocs(
          query(
            collection(db, 'workspaces'),
            where('memberEmails', 'array-contains', cleanEmail),
            limit(50)
          )
        );
        memberSnap.docs.forEach((d) => {
          const rec = d.data() as WorkspaceRecord;
          map.set(rec.id, rec);
        });
      } catch {
        // Ignore if index/email mismatch
      }
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'workspaces');
  }
}

export async function createWorkspace(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  description?: string;
}): Promise<WorkspaceRecord> {
  const now = new Date().toISOString();
  const id = safeId('ws');
  const cleanEmail = params.ownerEmail.trim().toLowerCase();
  const ws: WorkspaceRecord = stripUndefined({
    id,
    ownerUid: params.ownerUid,
    name: params.name.trim().slice(0, 140),
    description: params.description?.trim().slice(0, 300) || undefined,
    memberEmails: cleanEmail ? [cleanEmail] : [],
    createdAt: now,
    updatedAt: now,
  });

  const ownerMemberId = safeId('mem');
  const ownerMember: WorkspaceMemberRecord = {
    id: ownerMemberId,
    workspaceId: id,
    ownerUid: params.ownerUid,
    uid: params.ownerUid,
    email: cleanEmail,
    displayName: params.ownerName.trim().slice(0, 120) || 'Pemilik Ruang Kerja',
    role: 'owner',
    status: 'active',
    invitedBy: params.ownerUid,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'workspaces', id), ws);
    await setDoc(doc(db, 'workspaceMembers', ownerMemberId), ownerMember);
    return ws;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspaces/${id}`);
  }
}

export async function listWorkspaceMembers(
  workspaceId: string,
  ownerUid: string
): Promise<WorkspaceMemberRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'workspaceMembers'),
        where('ownerUid', '==', ownerUid),
        where('workspaceId', '==', workspaceId)
      )
    );
    return snap.docs
      .map((d) => d.data() as WorkspaceMemberRecord)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'workspaceMembers');
  }
}

export async function inviteWorkspaceMember(params: {
  workspace: WorkspaceRecord;
  email: string;
  displayName?: string;
  role: WorkspaceRole;
  invitedBy: string;
}): Promise<WorkspaceMemberRecord> {
  const now = new Date().toISOString();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Format alamat email anggota tidak valid.');
  }
  const memberId = safeId('mem');
  const member: WorkspaceMemberRecord = stripUndefined({
    id: memberId,
    workspaceId: params.workspace.id,
    ownerUid: params.workspace.ownerUid,
    email: cleanEmail,
    displayName: params.displayName?.trim().slice(0, 120) || undefined,
    role: params.role,
    status: 'invited' as const,
    invitedBy: params.invitedBy,
    createdAt: now,
    updatedAt: now,
  });

  const nextEmails = Array.from(new Set([...(params.workspace.memberEmails || []), cleanEmail])).slice(
    0,
    50
  );

  try {
    await setDoc(doc(db, 'workspaceMembers', memberId), member);
    await setDoc(doc(db, 'workspaces', params.workspace.id), {
      ...params.workspace,
      memberEmails: nextEmails,
      updatedAt: now,
    });
    return member;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `workspaceMembers/${memberId}`);
  }
}

export async function updateWorkspaceMemberRole(
  member: WorkspaceMemberRecord,
  role: WorkspaceRole
): Promise<WorkspaceMemberRecord> {
  const next: WorkspaceMemberRecord = {
    ...member,
    role,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'workspaceMembers', member.id), next);
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `workspaceMembers/${member.id}`);
  }
}

export async function removeWorkspaceMember(
  workspace: WorkspaceRecord,
  member: WorkspaceMemberRecord
): Promise<void> {
  const now = new Date().toISOString();
  const nextEmails = (workspace.memberEmails || []).filter(
    (e) => e.toLowerCase() !== member.email.toLowerCase()
  );
  try {
    await deleteDoc(doc(db, 'workspaceMembers', member.id));
    await setDoc(doc(db, 'workspaces', workspace.id), {
      ...workspace,
      memberEmails: nextEmails,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `workspaceMembers/${member.id}`);
  }
}

export async function submitBatchApprovalRequest(params: {
  workspace: WorkspaceRecord;
  requesterUid: string;
  requesterName: string;
  templateId: string;
  templateName: string;
  eventTitle: string;
  issuerName: string;
  recipientCount: number;
  validUntil?: string;
  requireAccessCode?: boolean;
}): Promise<BatchApprovalRequestRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== params.requesterUid) {
    throw new Error('Sesi akun tidak cocok atau telah berakhir. Silakan masuk kembali.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Verifikasi email akun Google Anda terlebih dahulu sebelum mengajukan persetujuan tim.');
  }
  const cleanEventTitle = params.eventTitle.trim().slice(0, 200);
  const cleanIssuerName = params.issuerName.trim().slice(0, 160);
  if (!cleanEventTitle || !cleanIssuerName) {
    throw new Error('Judul Acara dan Nama Penyelenggara wajib diisi.');
  }

  const now = new Date().toISOString();
  const id = safeId('apr');
  const safeCount = Math.min(50000, Math.max(1, Math.floor(Number(params.recipientCount) || 1)));
  const record: BatchApprovalRequestRecord = stripUndefined({
    id,
    workspaceId: params.workspace.id,
    ownerUid: params.workspace.ownerUid,
    requesterUid: params.requesterUid,
    requesterName: params.requesterName.trim().slice(0, 120) || 'Operator',
    templateId: params.templateId.replace(/[^a-zA-Z0-9_-]/g, ''),
    templateName: params.templateName.trim().slice(0, 160),
    eventTitle: cleanEventTitle,
    issuerName: cleanIssuerName,
    recipientCount: safeCount,
    validUntil: params.validUntil?.trim().slice(0, 40) || undefined,
    requireAccessCode: Boolean(params.requireAccessCode),
    status: 'pending_approval' as const,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'batchApprovals', id), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `batchApprovals/${id}`);
  }
}

export async function listWorkspaceApprovals(uid: string): Promise<BatchApprovalRequestRecord[]> {
  try {
    const [ownedSnap, reqSnap] = await Promise.all([
      getDocs(query(collection(db, 'batchApprovals'), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, 'batchApprovals'), where('requesterUid', '==', uid))),
    ]);
    const map = new Map<string, BatchApprovalRequestRecord>();
    ownedSnap.docs.forEach((d) => {
      const rec = d.data() as BatchApprovalRequestRecord;
      map.set(rec.id, rec);
    });
    reqSnap.docs.forEach((d) => {
      const rec = d.data() as BatchApprovalRequestRecord;
      map.set(rec.id, rec);
    });
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'batchApprovals');
  }
}

export async function reviewBatchApproval(params: {
  approval: BatchApprovalRequestRecord;
  reviewerUid: string;
  reviewerName: string;
  decision: 'approved' | 'revision_requested';
  reviewNote?: string;
}): Promise<BatchApprovalRequestRecord> {
  const now = new Date().toISOString();
  const next: BatchApprovalRequestRecord = stripUndefined({
    ...params.approval,
    status: params.decision,
    reviewerUid: params.reviewerUid,
    reviewerName: params.reviewerName.trim().slice(0, 120) || 'Approver',
    reviewNote: params.reviewNote?.trim().slice(0, 300) || undefined,
    updatedAt: now,
  });
  try {
    await setDoc(doc(db, 'batchApprovals', params.approval.id), next);
    return next;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `batchApprovals/${params.approval.id}`);
  }
}

// ============================================================================
// 6. CUSTOM VERIFICATION DOMAINS (INSTANSI)
// ============================================================================

export async function listMyCustomDomains(uid: string): Promise<CustomDomainRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'customDomains'), where('ownerUid', '==', uid), limit(100))
    );
    return snap.docs
      .map((d) => d.data() as CustomDomainRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'customDomains');
  }
}

export async function createCustomDomain(params: {
  ownerUid: string;
  hostname: string;
  workspaceId?: string;
}): Promise<CustomDomainRecord> {
  const cleanHost = params.hostname
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(cleanHost)) {
    throw new Error('Format domain tidak valid. Contoh: sertifikat.instansi.ac.id');
  }
  const now = new Date().toISOString();
  const id = safeId('dom');
  const randBytes = Array.from({ length: 12 }, () =>
    Math.floor(Math.random() * 36).toString(36)
  ).join('');
  const txtToken = `mcc-verify-${randBytes}`;

  const record: CustomDomainRecord = stripUndefined({
    id,
    ownerUid: params.ownerUid,
    workspaceId: params.workspaceId,
    hostname: cleanHost,
    txtToken,
    dnsStatus: 'pending' as const,
    lastCheckMessage: 'Tambahkan record CNAME dan TXT di panel DNS Anda lalu klik Cek Verifikasi DNS.',
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'customDomains', id), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `customDomains/${id}`);
  }
}

export async function verifyCustomDomainDns(
  domain: CustomDomainRecord
): Promise<{
  domain: CustomDomainRecord;
  verified: boolean;
  cnameMatches: boolean;
  txtMatches: boolean;
  expectedCname: string;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/domains/verify-dns', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      hostname: domain.hostname,
      expectedTxtToken: domain.txtToken,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified?: boolean;
    cnameMatches?: boolean;
    txtMatches?: boolean;
    expectedCname?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Gagal memeriksa DNS domain.');
  }

  const now = new Date().toISOString();
  const verified = Boolean(data.verified);
  const updated: CustomDomainRecord = stripUndefined({
    ...domain,
    dnsStatus: (verified ? 'verified' : 'failed') as 'verified' | 'failed',
    lastCheckMessage: (data.message || '').slice(0, 260),
    verifiedAt: verified ? now : domain.verifiedAt,
    updatedAt: now,
  });

  await setDoc(doc(db, 'customDomains', domain.id), updated);

  return {
    domain: updated,
    verified,
    cnameMatches: Boolean(data.cnameMatches),
    txtMatches: Boolean(data.txtMatches),
    expectedCname: data.expectedCname || 'cname.vercel-dns.com',
    message: data.message || '',
  };
}

export async function deleteCustomDomain(domainId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customDomains', domainId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customDomains/${domainId}`);
  }
}

// ============================================================================
// 7. CLOUD TEMPLATE VERSION HISTORY
// ============================================================================

export async function listCloudTemplateVersions(
  uid: string,
  templateId: string
): Promise<TemplateVersionRecord[]> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sesi akun tidak valid. Silakan masuk kembali untuk memuat versi Cloud.');
  }
  const cleanTplId = templateId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanTplId) return [];
  const path = `users/${uid}/templateVersions`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'templateVersions'),
        where('templateId', '==', cleanTplId),
        limit(MAX_CLOUD_TEMPLATE_VERSION_LIMIT)
      )
    );
    return snap.docs
      .map((d) => d.data() as TemplateVersionRecord)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCloudTemplateVersion(params: {
  uid: string;
  template: TemplateRecord;
  label: string;
  note?: string;
}): Promise<TemplateVersionRecord> {
  assertVerifiedUid(params.uid, 'menyimpan snapshot versi ke Cloud');
  const now = new Date().toISOString();
  const id = safeId('ver');
  const cleanTplId = params.template.id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanTplId) {
    throw new Error('ID template tidak valid.');
  }
  const elementCount = params.template.pages.reduce((acc, p) => acc + p.elements.length, 0);

  const jsonStr = JSON.stringify(params.template);
  const estimatedBytes =
    typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(jsonStr).byteLength : jsonStr.length;
  if (estimatedBytes > MAX_CLOUD_VERSION_BYTES) {
    throw new Error(
      'Ukuran data template terlalu besar untuk snapshot Cloud (maks ~900 KB). Simpan sebagai snapshot lokal saja.'
    );
  }

  const serialized = JSON.parse(jsonStr) as Record<string, unknown>;
  const record: TemplateVersionRecord = stripUndefined({
    id,
    templateId: cleanTplId,
    ownerUid: params.uid,
    label: params.label.trim().slice(0, 100) || `Versi ${now.slice(0, 16)}`,
    note: params.note?.trim().slice(0, 240) || undefined,
    pageCount: params.template.pages.length,
    elementCount,
    templateData: serialized,
    createdAt: now,
  });

  try {
    await setDoc(doc(db, 'users', params.uid, 'templateVersions', id), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${params.uid}/templateVersions/${id}`);
  }
}

export async function deleteCloudTemplateVersion(uid: string, versionId: string): Promise<void> {
  assertVerifiedUid(uid, 'menghapus snapshot versi Cloud');
  const cleanVersionId = versionId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanVersionId) {
    throw new Error('ID snapshot versi tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'users', uid, 'templateVersions', cleanVersionId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `users/${uid}/templateVersions/${cleanVersionId}`
    );
  }
}

// ============================================================================
// 8. CREATOR ANALYTICS TELEMETRY & COMMISSION PAYOUTS
// ============================================================================

export async function recordPublicTemplateView(publicTemplateId: string): Promise<void> {
  const sessionKey = `mcc_tpl_view_${publicTemplateId}`;
  if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(sessionKey)) {
    return;
  }
  try {
    const ref = doc(db, 'publicTemplates', publicTemplateId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as PublicTemplateRecord;
    if (data.status !== 'approved') return;
    const now = new Date().toISOString();
    const periodKey = now.slice(0, 7);
    const monthlyViewsMap = { ...(data.monthlyViewsMap ?? {}) };
    monthlyViewsMap[periodKey] = (monthlyViewsMap[periodKey] ?? 0) + 1;
    await updateDoc(ref, {
      viewCount: (data.viewCount ?? 0) + 1,
      monthlyViewsMap,
      updatedAt: now,
    });
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(sessionKey, '1');
    }
  } catch {
    // Non-fatal analytics telemetry
  }
}

export async function requestCreatorPayout(params: {
  creatorUid: string;
  creatorName: string;
  creatorEmail: string;
  amountIdr: number;
  minPayoutIdr: number;
  channel: 'bank' | 'ewallet';
  providerName: string;
  accountNumber: string;
  accountHolder: string;
}): Promise<CreatorPayoutRecord> {
  const amount = Math.round(params.amountIdr);
  if (amount < params.minPayoutIdr) {
    throw new Error(`Nominal pencairan minimal Rp ${params.minPayoutIdr.toLocaleString('id-ID')}.`);
  }

  // Validasi 3 syarat wajib pencairan komisi & hitung plafon komisi kreator yang bisa dicairkan
  const [tplSnap, refSnap, existingPayoutSnap] = await Promise.all([
    getDocs(query(collection(db, 'publicTemplates'), where('creatorUid', '==', params.creatorUid))),
    getDocs(query(collection(db, 'referrals'), where('referrerUid', '==', params.creatorUid))),
    getDocs(query(collection(db, 'creatorPayouts'), where('creatorUid', '==', params.creatorUid))),
  ]);
  const creatorTemplates = tplSnap.docs.map((d) => d.data() as PublicTemplateRecord);
  const creatorReferrals = refSnap.docs.map((d) => d.data() as ReferralRecord);
  const committedPayoutsIdr = existingPayoutSnap.docs
    .map((d) => d.data() as CreatorPayoutRecord)
    .filter((p) => p.status !== 'rejected')
    .reduce((sum, p) => sum + Math.max(0, Math.round(p.amountIdr || 0)), 0);
  const eligibility = evaluateCreatorPayoutEligibility({
    templates: creatorTemplates,
    referrals: creatorReferrals,
    creatorUid: params.creatorUid,
  });
  if (!eligibility.eligible) {
    throw new Error(eligibility.unmetSummary);
  }

  const now = new Date().toISOString();
  const payoutId = safeId('pay');
  const txId = safeId('tx');

  const payout: CreatorPayoutRecord = {
    id: payoutId,
    creatorUid: params.creatorUid,
    creatorName: params.creatorName.trim().slice(0, 120) || 'Kreator',
    creatorEmail: params.creatorEmail.trim().slice(0, 160),
    amountIdr: amount,
    channel: params.channel,
    providerName: params.providerName.trim().slice(0, 60),
    accountNumber: params.accountNumber.trim().slice(0, 40),
    accountHolder: params.accountHolder.trim().slice(0, 120),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'wallets', params.creatorUid);
      const walletSnap = await tx.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error('Dompet akun belum aktif.');
      }
      const wallet = walletSnap.data() as WalletRecord;
      const remainingCreatorCommissionIdr = Math.max(
        0,
        Math.round(wallet.totalEarnedCreatorIdr ?? 0) - committedPayoutsIdr
      );
      const maxWithdrawableIdr = Math.min(wallet.balanceIdr, remainingCreatorCommissionIdr);
      if (amount > maxWithdrawableIdr) {
        throw new Error(
          `Saldo Komisi Kreator yang dapat dicairkan saat ini hanya Rp ${maxWithdrawableIdr.toLocaleString('id-ID')} (saldo Top-Up, Referral, dan Pengembalian Kode Unik bersifat non-tunai).`
        );
      }
      if (wallet.balanceIdr < amount) {
        throw new Error('Saldo dompet tidak mencukupi untuk nominal pencairan ini.');
      }

      tx.update(walletRef, {
        balanceIdr: wallet.balanceIdr - amount,
        totalSpentIdr: wallet.totalSpentIdr + amount,
        updatedAt: now,
      });

      tx.set(doc(db, 'wallets', params.creatorUid, 'transactions', txId), {
        id: txId,
        uid: params.creatorUid,
        type: 'creator_payout',
        amountIdr: -amount,
        description: `Pencairan komisi kreator ke ${payout.providerName} (${payout.accountNumber})`,
        referenceId: payoutId,
        createdAt: now,
      });

      tx.set(doc(db, 'creatorPayouts', payoutId), payout);
    });
    return payout;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `creatorPayouts/${payoutId}`);
  }
}

export async function listMyCreatorPayouts(uid: string): Promise<CreatorPayoutRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'creatorPayouts'), where('creatorUid', '==', uid))
    );
    return snap.docs
      .map((d) => d.data() as CreatorPayoutRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'creatorPayouts');
  }
}

export async function adminListCreatorPayouts(): Promise<CreatorPayoutRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'creatorPayouts'));
    return snap.docs
      .map((d) => d.data() as CreatorPayoutRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'creatorPayouts');
  }
}

export async function adminProcessCreatorPayout(params: {
  payout: CreatorPayoutRecord;
  nextStatus: CreatorPayoutStatus;
  adminNote?: string;
}): Promise<CreatorPayoutRecord> {
  const { payout, nextStatus, adminNote } = params;
  const now = new Date().toISOString();
  const updated: CreatorPayoutRecord = stripUndefined({
    ...payout,
    status: nextStatus,
    adminNote: adminNote?.trim().slice(0, 300) || undefined,
    updatedAt: now,
  });

  try {
    await runTransaction(db, async (tx) => {
      const payoutRef = doc(db, 'creatorPayouts', payout.id);
      const currentSnap = await tx.get(payoutRef);
      if (!currentSnap.exists()) throw new Error('Tiket pencairan tidak ditemukan.');
      const current = currentSnap.data() as CreatorPayoutRecord;

      // Refund atomically if transitioning to rejected from non-rejected
      if (nextStatus === 'rejected' && current.status !== 'rejected') {
        const walletRef = doc(db, 'wallets', current.creatorUid);
        const walletSnap = await tx.get(walletRef);
        if (walletSnap.exists()) {
          const wallet = walletSnap.data() as WalletRecord;
          tx.update(walletRef, {
            balanceIdr: wallet.balanceIdr + current.amountIdr,
            totalSpentIdr: Math.max(0, wallet.totalSpentIdr - current.amountIdr),
            updatedAt: now,
          });
          const refundTxId = safeId('tx');
          tx.set(doc(db, 'wallets', current.creatorUid, 'transactions', refundTxId), {
            id: refundTxId,
            uid: current.creatorUid,
            type: 'creator_payout_refund',
            amountIdr: current.amountIdr,
            description: `Pengembalian saldo pencairan ditolak (${adminNote || current.id})`,
            referenceId: current.id,
            createdAt: now,
          });
        }
      }

      tx.set(payoutRef, updated);
    });
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `creatorPayouts/${payout.id}`);
  }
}
