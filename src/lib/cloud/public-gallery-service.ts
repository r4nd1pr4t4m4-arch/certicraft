import {
  collection,
  deleteDoc,
  doc,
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
  ManualPaymentChannelSelection,
  PaymentRequestRecord,
  PricingConfig,
  PublicTemplateCategory,
  PublicTemplateRecord,
  PublicTemplateStatus,
  SubscriptionRecord,
  TemplateIpLockRecord,
  TemplatePurchaseRecord,
  TemplateUsageClaimRecord,
  WalletRecord,
  WalletTransactionRecord,
} from '@/src/types/cloud';
import { getTemplateKind, type AssetRecord, type TemplateRecord } from '@/src/types/template';
import {
  calculateDirectExternalCheckout,
  getCurrentPeriodKey,
  getEffectiveTier,
  sanitizeUniquePaymentCode,
} from '@/src/lib/cloud/pricing-engine';
import {
  buildCloudTemplatePayload,
  dataUrlToBlob,
  startMidtransSnapPayment,
} from '@/src/lib/cloud/cloud-service';
import { StaticCanvas } from 'fabric';
import { renderPageToFabricCanvas } from '@/src/lib/canvas/fabric-compiler';
import { ensureFontsLoaded } from '@/src/lib/fonts/curated-fonts';
import { storageRepo } from '@/src/lib/storage';
import { createId } from '@/src/lib/utils/id';

export const PUBLIC_TEMPLATE_CATEGORIES: Array<{
  id: PublicTemplateCategory;
  label: string;
}> = [
  { id: 'seminar', label: 'Seminar & Webinar' },
  { id: 'pelatihan', label: 'Pelatihan & Kursus' },
  { id: 'lomba', label: 'Lomba & Piagam' },
  { id: 'akademik', label: 'Akademik & Sekolah' },
  { id: 'korporat', label: 'Korporat & HR' },
  { id: 'lainnya', label: 'Lainnya' },
];

function safeId(prefix: string): string {
  return `${prefix}_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 56);
}

function stripUndefined<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/**
 * Membangun thumbnail JPEG terkompresi (<= 180 KB) dari halaman 1 template.
 */
async function generateCompressedTemplateThumbnail(template: TemplateRecord): Promise<string> {
  const firstPage = template.pages[0];
  if (!firstPage) return '';

  const localObjectUrls: string[] = [];
  let staticCanvas: StaticCanvas | null = null;
  try {
    const families = Array.from(
      new Set(
        firstPage.elements
          .filter((el) => el.type === 'text' || el.type === 'table')
          .map((el) => el.fontFamily)
          .filter(Boolean)
      )
    );
    await ensureFontsLoaded(families);

    const templateAssets = await storageRepo.getAssetsByTemplate(template.id);
    const assetUrls: Record<string, string> = {};
    for (const a of templateAssets) {
      const objUrl = URL.createObjectURL(a.blob);
      assetUrls[a.id] = objUrl;
      localObjectUrls.push(objUrl);
    }

    const canvasEl = document.createElement('canvas');
    canvasEl.width = template.paper.logicalWidth;
    canvasEl.height = template.paper.logicalHeight;

    staticCanvas = new StaticCanvas(canvasEl, {
      width: template.paper.logicalWidth,
      height: template.paper.logicalHeight,
      renderOnAddRemove: false,
    });

    await renderPageToFabricCanvas(staticCanvas, firstPage, {
      values: {},
      preservePlaceholders: true,
      assetUrls,
      dynamicPhotoUrls: {},
      paper: template.paper,
      interactive: false,
    });
    staticCanvas.renderAll();

    const maxW = 560;
    const multiplier = Math.min(1, maxW / Math.max(1, template.paper.logicalWidth));
    let out = staticCanvas.toDataURL({
      format: 'jpeg',
      quality: 0.72,
      multiplier,
    });
    if (out.length > 180000) {
      out = staticCanvas.toDataURL({
        format: 'jpeg',
        quality: 0.5,
        multiplier,
      });
    }
    return out;
  } catch {
    return '';
  } finally {
    if (staticCanvas) {
      void staticCanvas.dispose();
    }
    for (const u of localObjectUrls) {
      URL.revokeObjectURL(u);
    }
  }
}

/**
 * Mengajukan template ke antrean kurasi Galeri Publik (khusus Pro & Instansi aktif).
 * Proteksi Remix: menolak template dengan `isRemixLocked: true`.
 */
export async function submitPublicTemplate(params: {
  uid: string;
  creatorName: string;
  template: TemplateRecord;
  subscription: SubscriptionRecord | null;
  pricing: PricingConfig;
  title: string;
  category: PublicTemplateCategory;
  description: string;
  accessType: 'free' | 'paid';
  priceIdr: number;
}): Promise<PublicTemplateRecord> {
  const {
    uid,
    creatorName,
    template,
    subscription,
    pricing,
    title,
    category,
    description,
    accessType,
    priceIdr,
  } = params;

  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sesi login tidak valid atau telah berakhir. Silakan masuk kembali dengan Google.');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error(
      'Email akun Google Anda belum terverifikasi. Verifikasi email diperlukan sebelum mengajukan template ke Galeri Publik.'
    );
  }
  if (getTemplateKind(template) !== 'certificate') {
    throw new Error('Hanya template Sertifikat/Piagam yang dapat diajukan ke Galeri Publik.');
  }

  if (template.isRemixLocked || template.sourcePublicTemplateId) {
    throw new Error(
      'Proteksi Remix Aktif: Template yang berasal dari Galeri Publik tidak dapat diajukan ulang sebagai karya publik Anda.'
    );
  }

  const tier = getEffectiveTier(subscription);
  if (tier === 'free') {
    throw new Error(
      'Publikasi template ke Galeri Publik khusus untuk pelanggan aktif paket Pro atau Instansi/Percetakan.'
    );
  }

  const cleanTitle = title.trim().slice(0, 140);
  if (cleanTitle.length < 2) {
    throw new Error('Judul template minimal 2 karakter.');
  }

  const minPrice = Math.max(1000, pricing.paidTemplateMinPriceIdr ?? 5000);
  const maxPrice = Math.max(minPrice, pricing.paidTemplateMaxPriceIdr ?? 100000);
  const finalPrice =
    accessType === 'paid' ? Math.round(priceIdr) : 0;

  if (accessType === 'paid' && (finalPrice < minPrice || finalPrice > maxPrice)) {
    throw new Error(
      `Harga template berbayar harus berada antara Rp ${minPrice.toLocaleString('id-ID')} dan Rp ${maxPrice.toLocaleString('id-ID')}.`
    );
  }

  const { payload, sizeBytes } = await buildCloudTemplatePayload(template);
  if (sizeBytes > 720000) {
    throw new Error(
      'Ukuran aset template terlalu besar untuk Galeri Publik (>700 KB setelah kompresi). Gunakan latar gambar yang lebih ringkas atau bingkai vektor bawaan.'
    );
  }

  const thumbnailDataUrl = await generateCompressedTemplateThumbnail(template);
  const now = new Date().toISOString();
  const publicId = safeId('pub');
  const paperLabel = `${template.paper.preset.toUpperCase()} ${template.paper.orientation === 'landscape' ? 'Lanskap' : 'Potret'}`;

  const record: PublicTemplateRecord = {
    id: publicId,
    creatorUid: uid,
    creatorName: (creatorName.trim() || 'Kreator myCertiCraft').slice(0, 120),
    title: cleanTitle,
    category,
    description: description.trim().slice(0, 600),
    thumbnailDataUrl,
    templatePayload: payload,
    accessType,
    priceIdr: finalPrice,
    status: 'pending_review',
    usageCount: 0,
    purchaseCount: 0,
    totalEarnedIdr: 0,
    monthlyEarnedMap: {},
    paperLabel,
    pageCount: template.pages.length,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'publicTemplates', publicId), record);
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `publicTemplates/${publicId}`);
  }
}

export async function listApprovedPublicTemplates(): Promise<PublicTemplateRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'publicTemplates'), where('status', '==', 'approved'))
    );
    return snap.docs
      .map((d) => d.data() as PublicTemplateRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicTemplates');
  }
}

/**
 * Bounded query for Home page spotlight so initial page loads stay within Firestore quota limits.
 */
export async function listFeaturedPublicTemplates(
  maxItems = 12
): Promise<PublicTemplateRecord[]> {
  const safeLimit = Math.max(1, Math.min(24, Math.floor(maxItems)));
  try {
    const snap = await getDocs(
      query(collection(db, 'publicTemplates'), where('status', '==', 'approved'), limit(safeLimit))
    );
    return snap.docs
      .map((d) => d.data() as PublicTemplateRecord)
      .sort((a, b) => {
        const scoreDiff =
          (Number(b.usageCount || 0) + Number(b.purchaseCount || 0)) -
          (Number(a.usageCount || 0) + Number(a.purchaseCount || 0));
        if (scoreDiff !== 0) return scoreDiff;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicTemplates');
  }
}

export async function listCreatorPublicTemplates(uid: string): Promise<PublicTemplateRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'publicTemplates'), where('creatorUid', '==', uid))
    );
    return snap.docs
      .map((d) => d.data() as PublicTemplateRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicTemplates');
  }
}

export async function adminListAllPublicTemplates(): Promise<PublicTemplateRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'publicTemplates'));
    return snap.docs
      .map((d) => d.data() as PublicTemplateRecord)
      .sort((a, b) => {
        if (a.status === 'pending_review' && b.status !== 'pending_review') return -1;
        if (b.status === 'pending_review' && a.status !== 'pending_review') return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicTemplates');
  }
}

export async function adminModeratePublicTemplate(
  publicId: string,
  status: PublicTemplateStatus,
  rejectionReason?: string
): Promise<void> {
  try {
    const patch: Record<string, unknown> = {
      status,
      updatedAt: new Date().toISOString(),
    };
    if (status === 'rejected' && rejectionReason?.trim()) {
      patch.rejectionReason = rejectionReason.trim().slice(0, 300);
    } else if (status === 'approved') {
      patch.rejectionReason = '';
    }
    await updateDoc(doc(db, 'publicTemplates', publicId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `publicTemplates/${publicId}`);
  }
}

export async function adminDeletePublicTemplate(publicId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'publicTemplates', publicId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `publicTemplates/${publicId}`);
  }
}

export async function listUserPurchasedTemplateIds(uid: string): Promise<Set<string>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'templatePurchases'), where('buyerUid', '==', uid))
    );
    const ids = new Set<string>();
    snap.docs.forEach((d) => {
      const rec = d.data() as TemplatePurchaseRecord;
      if (rec.publicTemplateId) ids.add(rec.publicTemplateId);
    });
    return ids;
  } catch {
    return new Set<string>();
  }
}

/**
 * Mengkloning template publik ke IndexedDB lokal pengguna dengan tanda Proteksi Remix (`isRemixLocked: true`).
 */
export async function clonePublicTemplateToLocalStudio(
  pubTpl: PublicTemplateRecord,
  currentUid: string
): Promise<TemplateRecord> {
  const payload = pubTpl.templatePayload as {
    template?: TemplateRecord;
    inlineAssets?: Record<
      string,
      { dataUrl: string; mimeType: string; width: number; height: number; kind: AssetRecord['kind'] }
    >;
  };

  if (!payload?.template) {
    throw new Error('Data desain template publik tidak lengkap.');
  }

  const now = new Date().toISOString();
  const newLocalId = createId();
  const isOwner = pubTpl.creatorUid === currentUid;

  // Remap asset IDs so cloning never collides with existing local assets
  const assetIdMap = new Map<string, string>();
  const inlineAssets = payload.inlineAssets ?? {};

  for (const [oldAssetId, meta] of Object.entries(inlineAssets)) {
    const newAssetId = createId();
    assetIdMap.set(oldAssetId, newAssetId);
    const blob = await dataUrlToBlob(meta.dataUrl);
    await storageRepo.saveAsset({
      id: newAssetId,
      templateId: newLocalId,
      kind: meta.kind || 'image',
      mimeType: meta.mimeType || blob.type || 'image/png',
      width: meta.width || 1200,
      height: meta.height || 850,
      blob,
      sizeBytes: blob.size,
      createdAt: now,
    });
  }

  const baseTpl = structuredClone(payload.template);
  const remappedPages = baseTpl.pages.map((page, idx) => {
    const nextBg =
      page.background.type === 'asset' && page.background.assetId
        ? {
            ...page.background,
            assetId: assetIdMap.get(page.background.assetId) ?? page.background.assetId,
          }
        : page.background;

    const nextElements = page.elements.map((el) => {
      if (el.type === 'image' && el.mode === 'static' && el.assetId) {
        return {
          ...el,
          id: createId(),
          assetId: assetIdMap.get(el.assetId) ?? el.assetId,
        };
      }
      return { ...el, id: createId() };
    });

    return {
      ...page,
      id: createId(),
      index: idx,
      background: nextBg,
      elements: nextElements,
    };
  });

  const cloned: TemplateRecord = {
    ...baseTpl,
    id: newLocalId,
    name: `${pubTpl.title} (Salinan Galeri)`,
    userId: currentUid,
    createdAt: now,
    updatedAt: now,
    pages: remappedPages,
    isRemixLocked: !isOwner,
    sourcePublicTemplateId: pubTpl.id,
    sourcePublicTemplateTitle: pubTpl.title,
  };

  await storageRepo.saveTemplate(cloned);
  return cloned;
}

/**
 * Membeli template publik Berbayar secara instan lunas menggunakan Saldo Akun.
 * Atomik: debit Saldo Pembeli, kredit Bagi Hasil (default 80%) ke Saldo Kreator, catat templatePurchases.
 */
export async function purchasePublicTemplateWithWallet(params: {
  buyerUid: string;
  pubTpl: PublicTemplateRecord;
  pricing: PricingConfig;
}): Promise<TemplatePurchaseRecord> {
  const { buyerUid, pubTpl, pricing } = params;

  if (pubTpl.accessType !== 'paid' || pubTpl.priceIdr <= 0) {
    throw new Error('Template ini gratis dan tidak memerlukan pembelian.');
  }
  if (pubTpl.creatorUid === buyerUid) {
    throw new Error('Anda adalah pemilik template ini.');
  }

  const sharePct = Math.max(10, Math.min(95, pricing.paidTemplateCreatorSharePct ?? 80));
  const creatorEarnedIdr = Math.round((pubTpl.priceIdr * sharePct) / 100);
  const platformFeeIdr = Math.max(0, pubTpl.priceIdr - creatorEarnedIdr);
  const purchaseId = `${pubTpl.id}_${buyerUid}`;
  const now = new Date().toISOString();

  try {
    return await runTransaction(db, async (tx) => {
      const purchaseRef = doc(db, 'templatePurchases', purchaseId);
      const buyerWalletRef = doc(db, 'wallets', buyerUid);
      const creatorWalletRef = doc(db, 'wallets', pubTpl.creatorUid);
      const pubRef = doc(db, 'publicTemplates', pubTpl.id);

      const [purchaseSnap, buyerWalletSnap, creatorWalletSnap, pubSnap] = await Promise.all([
        tx.get(purchaseRef),
        tx.get(buyerWalletRef),
        tx.get(creatorWalletRef),
        tx.get(pubRef),
      ]);

      if (purchaseSnap.exists()) {
        return purchaseSnap.data() as TemplatePurchaseRecord;
      }
      if (!pubSnap.exists()) {
        throw new Error('Template publik tidak ditemukan.');
      }
      const livePub = pubSnap.data() as PublicTemplateRecord;
      if (livePub.status !== 'approved') {
        throw new Error('Template ini sedang tidak tersedia di Galeri Publik.');
      }

      if (!buyerWalletSnap.exists()) {
        throw new Error('Saldo Akun Anda belum mencukupi. Silakan Top-Up Saldo terlebih dahulu.');
      }
      const buyerWallet = buyerWalletSnap.data() as WalletRecord;
      if (buyerWallet.balanceIdr < livePub.priceIdr) {
        throw new Error(
          `Saldo Akun Anda (${buyerWallet.balanceIdr.toLocaleString('id-ID')}) kurang dari harga template (Rp ${livePub.priceIdr.toLocaleString('id-ID')}).`
        );
      }

      const purchaseRec: TemplatePurchaseRecord = {
        id: purchaseId,
        publicTemplateId: livePub.id,
        buyerUid,
        creatorUid: livePub.creatorUid,
        priceIdr: livePub.priceIdr,
        creatorEarnedIdr,
        platformFeeIdr,
        method: 'wallet',
        createdAt: now,
      };

      // 1. Debit buyer wallet
      tx.update(buyerWalletRef, {
        balanceIdr: buyerWallet.balanceIdr - livePub.priceIdr,
        totalSpentIdr: buyerWallet.totalSpentIdr + livePub.priceIdr,
        updatedAt: now,
      });

      const buyerTxId = safeId('wtx');
      const buyerTx: WalletTransactionRecord = {
        id: buyerTxId,
        uid: buyerUid,
        type: 'template_purchase',
        amountIdr: -livePub.priceIdr,
        description: `Beli template publik: ${livePub.title}`,
        referenceId: purchaseId,
        createdAt: now,
      };
      tx.set(doc(db, 'wallets', buyerUid, 'transactions', buyerTxId), buyerTx);

      // 2. Credit creator wallet (if creator wallet exists)
      if (creatorWalletSnap.exists() && creatorEarnedIdr > 0) {
        const cw = creatorWalletSnap.data() as WalletRecord;
        tx.update(creatorWalletRef, {
          balanceIdr: cw.balanceIdr + creatorEarnedIdr,
          totalEarnedCreatorIdr: (cw.totalEarnedCreatorIdr ?? 0) + creatorEarnedIdr,
          lastCommissionTemplateId: livePub.id,
          updatedAt: now,
        });
        const creatorTxId = safeId('wtx');
        const creatorTx: WalletTransactionRecord = {
          id: creatorTxId,
          uid: livePub.creatorUid,
          type: 'creator_commission',
          amountIdr: creatorEarnedIdr,
          description: `Bagi hasil (${sharePct}%) penjualan template: ${livePub.title}`,
          referenceId: purchaseId,
          createdAt: now,
        };
        tx.set(doc(db, 'wallets', livePub.creatorUid, 'transactions', creatorTxId), creatorTx);
      }

      // 3. Create permanent purchase receipt
      tx.set(purchaseRef, purchaseRec);

      // 4. Update public template stats
      tx.update(pubRef, {
        purchaseCount: (livePub.purchaseCount ?? 0) + 1,
        totalEarnedIdr: (livePub.totalEarnedIdr ?? 0) + creatorEarnedIdr,
        updatedAt: now,
      });

      return purchaseRec;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `templatePurchases/${purchaseId}`);
  }
}

/**
 * Membuat pesanan pembelian template berbayar via Midtrans / Transfer Manual (bila Saldo belum mencukupi).
 */
export async function submitPaidTemplateExternalOrder(params: {
  buyerUid: string;
  buyerEmail: string;
  buyerName: string;
  pubTpl: PublicTemplateRecord;
  pricing: PricingConfig;
  preferredGateway: 'midtrans' | 'manual_transfer';
  manualChannel?: ManualPaymentChannelSelection | null;
  manualReference?: string;
  uniqueCodeIdr?: number;
  paymentProofDataUrl?: string;
  paymentProofFileName?: string;
}): Promise<{ order: PaymentRequestRecord; midtransNotice?: string }> {
  const {
    buyerUid,
    buyerEmail,
    buyerName,
    pubTpl,
    pricing,
    preferredGateway,
    manualChannel,
    manualReference,
    uniqueCodeIdr: requestedUniqueCode,
    paymentProofDataUrl,
    paymentProofFileName,
  } = params;

  const cleanProofUrl = paymentProofDataUrl?.trim() || undefined;
  if (preferredGateway === 'manual_transfer') {
    if (!manualChannel) {
      throw new Error('Pilih bank atau QRIS tujuan transfer manual terlebih dahulu.');
    }
    if (
      cleanProofUrl &&
      (!cleanProofUrl.startsWith('data:image/') ||
        cleanProofUrl.length < 24 ||
        cleanProofUrl.length > 550000)
    ) {
      throw new Error('Format gambar bukti transfer tidak valid atau ukurannya melebihi batas.');
    }
  }

  const calc = calculateDirectExternalCheckout({
    baseAmountIdr: pubTpl.priceIdr,
    pricing,
    paymentMethod: preferredGateway,
    manualChannel,
    uniqueCodeIdr: sanitizeUniquePaymentCode(requestedUniqueCode),
  });

  const now = new Date().toISOString();
  const orderId = safeId('ord');

  const order: PaymentRequestRecord = stripUndefined({
    id: orderId,
    uid: buyerUid,
    userEmail: buyerEmail,
    userName: buyerName,
    kind: 'template_purchase',
    publicTemplateId: pubTpl.id,
    publicTemplateTitle: pubTpl.title.slice(0, 160),
    creatorUid: pubTpl.creatorUid,
    baseAmountIdr: calc.baseAmountIdr,
    walletUsedIdr: 0,
    transactionFeeIdr: calc.transactionFeeIdr,
    uniqueCodeIdr: calc.uniqueCodeIdr,
    finalPayableIdr: calc.finalPayableIdr,
    method: preferredGateway,
    manualChannelType:
      preferredGateway === 'manual_transfer' ? calc.resolvedChannelType : undefined,
    manualBankId:
      preferredGateway === 'manual_transfer' ? calc.resolvedBankId : undefined,
    manualBankLabel:
      preferredGateway === 'manual_transfer'
        ? calc.channelSnapshotLabel?.slice(0, 200)
        : undefined,
    paymentProofDataUrl:
      preferredGateway === 'manual_transfer' ? cleanProofUrl : undefined,
    paymentProofFileName:
      preferredGateway === 'manual_transfer' && cleanProofUrl
        ? (paymentProofFileName?.trim().slice(0, 140) || 'bukti-transfer.jpg')
        : undefined,
    paymentProofUploadedAt:
      preferredGateway === 'manual_transfer' && cleanProofUrl ? now : undefined,
    status: 'pending',
    paymentReference: manualReference?.trim().slice(0, 200) || undefined,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(db, 'paymentRequests', orderId), order);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `paymentRequests/${orderId}`);
  }

  let midtransNotice: string | undefined;
  if (preferredGateway === 'midtrans') {
    const snap = await startMidtransSnapPayment({
      orderId,
      grossAmount: calc.finalPayableIdr,
      itemName: `Template: ${pubTpl.title}`.slice(0, 50),
      customerName: buyerName,
      customerEmail: buyerEmail,
    });
    if (snap.opened) {
      midtransNotice =
        'Jendela pembayaran Midtrans dibuka. Setelah pembayaran selesai, Admin atau webhook akan membuka akses template Anda.';
    } else if (snap.fallbackReason) {
      midtransNotice = snap.fallbackReason;
    }
  }

  return { order, midtransNotice };
}

/**
 * Pemicu Komisi Template Publik GRATIS saat pengguna lain menyelesaikan ekspor sertifikat.
 * Aturan Anti-Farming & Pengaman Anggaran Ganda:
 * 1. Pemakai wajib login dan memiliki paket aktif Pro / Instansi.
 * 2. Pemakai bukan pemilik template (`uid !== creatorUid`).
 * 3. 1× per akun unik (`templateUsageClaims/{publicId}_{uid}`).
 * 4. IP Lock Permanen berbasis hash SHA-256 server (`templateIpLocks/{publicId}_{ipHash}`).
 * 5. Plafon bulanan per template (`monthlyEarnedMap[YYYY-MM] + commission <= freeTemplateMonthlyCapIdr`).
 */
export async function claimFreeTemplateUsageAfterExport(params: {
  template: TemplateRecord;
  callerUid: string | null;
  subscription: SubscriptionRecord | null;
  pricing: PricingConfig;
}): Promise<{ claimed: boolean; reason?: string }> {
  const { template, callerUid, subscription, pricing } = params;
  const publicId = template.sourcePublicTemplateId;
  if (!publicId || !callerUid) return { claimed: false, reason: 'not_public_or_guest' };

  // Pengaman Anggaran 1: hanya pemakai Pro / Instansi aktif yang memicu komisi platform
  const tier = getEffectiveTier(subscription);
  if (tier === 'free') {
    return { claimed: false, reason: 'caller_not_paid' };
  }

  const commissionIdr = Math.max(0, Math.round(pricing.freeTemplateCommissionIdr ?? 500));
  const monthlyCapIdr = Math.max(0, Math.round(pricing.freeTemplateMonthlyCapIdr ?? 100000));
  if (commissionIdr <= 0 || monthlyCapIdr <= 0) {
    return { claimed: false, reason: 'commission_disabled' };
  }

  // Ambil IP hash privasi-aman dari server Express (terautentikasi, IP mentah tidak pernah disimpan)
  let ipHash = '';
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return { claimed: false, reason: 'unauthenticated' };
    const res = await fetch('/api/templates/ip-fingerprint', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ templateId: publicId }),
    });
    if (!res.ok) return { claimed: false, reason: 'ip_fingerprint_failed' };
    const data = (await res.json()) as { ipHash?: string };
    ipHash = data.ipHash || '';
  } catch {
    return { claimed: false, reason: 'offline' };
  }

  if (!ipHash || ipHash.length < 16) {
    return { claimed: false, reason: 'invalid_ip_hash' };
  }

  const claimId = `${publicId}_${callerUid}`;
  const ipLockId = `${publicId}_${ipHash}`;
  const periodKey = getCurrentPeriodKey();
  const now = new Date().toISOString();

  try {
    const didClaim = await runTransaction(db, async (tx) => {
      const pubRef = doc(db, 'publicTemplates', publicId);
      const claimRef = doc(db, 'templateUsageClaims', claimId);
      const ipLockRef = doc(db, 'templateIpLocks', ipLockId);

      const [pubSnap, claimSnap, ipLockSnap] = await Promise.all([
        tx.get(pubRef),
        tx.get(claimRef),
        tx.get(ipLockRef),
      ]);

      if (!pubSnap.exists()) return false;
      const pub = pubSnap.data() as PublicTemplateRecord;

      // Hanya untuk template Gratis yang sedang tayang & bukan milik sendiri
      if (pub.status !== 'approved' || pub.accessType !== 'free') return false;
      if (pub.creatorUid === callerUid) return false;

      // Anti-farming: sudah pernah klaim oleh akun ini ATAU IP ini secara permanen
      if (claimSnap.exists() || ipLockSnap.exists()) return false;

      // Pengaman Anggaran 2: Cek plafon komisi bulanan per template
      const monthlyMap = { ...(pub.monthlyEarnedMap ?? {}) };
      const currentMonthEarned = Number(monthlyMap[periodKey] ?? 0);
      if (currentMonthEarned + commissionIdr > monthlyCapIdr) {
        return false;
      }

      const creatorWalletRef = doc(db, 'wallets', pub.creatorUid);
      const creatorWalletSnap = await tx.get(creatorWalletRef);

      const ipLockRec: TemplateIpLockRecord = {
        id: ipLockId,
        publicTemplateId: publicId,
        ipHash,
        createdAt: now,
      };
      const claimRec: TemplateUsageClaimRecord = {
        id: claimId,
        publicTemplateId: publicId,
        userUid: callerUid,
        creatorUid: pub.creatorUid,
        commissionIdr,
        periodKey,
        ipHash,
        createdAt: now,
      };

      tx.set(ipLockRef, ipLockRec);
      tx.set(claimRef, claimRec);

      monthlyMap[periodKey] = currentMonthEarned + commissionIdr;
      tx.update(pubRef, {
        usageCount: (pub.usageCount ?? 0) + 1,
        totalEarnedIdr: (pub.totalEarnedIdr ?? 0) + commissionIdr,
        monthlyEarnedMap: monthlyMap,
        updatedAt: now,
      });

      if (creatorWalletSnap.exists()) {
        const cw = creatorWalletSnap.data() as WalletRecord;
        tx.update(creatorWalletRef, {
          balanceIdr: cw.balanceIdr + commissionIdr,
          totalEarnedCreatorIdr: (cw.totalEarnedCreatorIdr ?? 0) + commissionIdr,
          lastCommissionTemplateId: publicId,
          updatedAt: now,
        });
        const txId = safeId('wtx');
        const creatorTx: WalletTransactionRecord = {
          id: txId,
          uid: pub.creatorUid,
          type: 'creator_commission',
          amountIdr: commissionIdr,
          description: `Insentif pemakaian unik template gratis: ${pub.title}`,
          referenceId: claimId,
          createdAt: now,
        };
        tx.set(doc(db, 'wallets', pub.creatorUid, 'transactions', txId), creatorTx);
      }

      return true;
    });

    return { claimed: didClaim };
  } catch {
    // Non-blocking: ekspor sertifikat pengguna tetap sukses walau klaim komisi gagal/terkunci
    return { claimed: false, reason: 'locked_or_error' };
  }
}
