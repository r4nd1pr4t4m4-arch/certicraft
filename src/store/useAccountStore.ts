import { create } from 'zustand';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '@/src/firebase';
import {
  DEFAULT_LEGAL_CONFIG,
  DEFAULT_PRICING_CONFIG,
  type CloudUsageRecord,
  type LegalConfig,
  type PricingConfig,
  type SubscriptionRecord,
  type SubscriptionTier,
  type UserProfileRecord,
  type WalletRecord,
  type WalletTransactionRecord,
} from '@/src/types/cloud';
import {
  FREE_DAILY_DOWNLOAD_LIMIT,
  getBgQuotaStatus,
  getCurrentPeriodKey,
  getEffectiveCloudQuotaMb,
  getEffectiveTier,
  isPaidSubscriptionActive,
  type BgQuotaStatus,
} from '@/src/lib/cloud/pricing-engine';
import {
  getLocalGuestDownloadCount,
  recordFreeSingleDownload,
  syncAndMergeDailyQuota,
} from '@/src/lib/cloud/quota-guard';
import { generateReferralCodeFromName } from '@/src/lib/cloud/crypto-hash';
import { clearWorkspaceAccessToken } from '@/src/lib/workspace/google-workspace-auth';

const PENDING_REF_SESSION_KEY = 'mycerticraft_pending_ref_code';
const PENDING_REF_STORAGE_KEY = 'mycerticraft_pending_ref_v1';
const PENDING_REF_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 hari

function normalizeReferralCode(raw: string | null | undefined): string | null {
  const clean = (raw || '').trim().toUpperCase();
  return /^[A-Z0-9_-]{4,32}$/.test(clean) ? clean : null;
}

function readStoredPendingReferral(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_REF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { code?: string; expiresAt?: number };
      const code = normalizeReferralCode(parsed.code);
      if (code && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
        return code;
      }
      localStorage.removeItem(PENDING_REF_STORAGE_KEY);
    }
  } catch {
    // ignore corrupt JSON or storage restriction
  }
  // Migrasi fallback dari sessionStorage versi sebelumnya
  try {
    const legacy = normalizeReferralCode(sessionStorage.getItem(PENDING_REF_SESSION_KEY));
    if (legacy) {
      localStorage.setItem(
        PENDING_REF_STORAGE_KEY,
        JSON.stringify({ code: legacy, expiresAt: Date.now() + PENDING_REF_TTL_MS })
      );
      return legacy;
    }
  } catch {
    // ignore
  }
  return null;
}

function savePendingReferral(code: string): void {
  try {
    localStorage.setItem(
      PENDING_REF_STORAGE_KEY,
      JSON.stringify({ code, expiresAt: Date.now() + PENDING_REF_TTL_MS })
    );
    sessionStorage.setItem(PENDING_REF_SESSION_KEY, code);
  } catch {
    // ignore storage quota errors
  }
}

export function capturePendingReferralFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const refParam = normalizeReferralCode(params.get('ref'));
    if (refParam) {
      savePendingReferral(refParam);
      return refParam;
    }
    return readStoredPendingReferral();
  } catch {
    return null;
  }
}

export function clearPendingReferral(): void {
  try {
    localStorage.removeItem(PENDING_REF_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(PENDING_REF_SESSION_KEY);
  } catch {
    // ignore
  }
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

export function formatGoogleAuthError(err: unknown): string {
  const code = getFirebaseErrorCode(err);
  const message = err instanceof Error ? err.message : String(err || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';

  if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
    return `Domain "${host}" belum diizinkan untuk login Google. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    message.includes('popup-closed')
  ) {
    return 'Login Google dibatalkan.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Gagal terhubung ke server Google. Periksa koneksi internet Anda lalu coba lagi.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Login dengan Google belum diaktifkan di Firebase Console.';
  }
  return 'Gagal masuk dengan Google. Coba lagi beberapa saat lagi.';
}

interface AccountState {
  authReady: boolean;
  loadingAccount: boolean;
  user: User | null;
  isAdmin: boolean;
  profile: UserProfileRecord | null;
  subscription: SubscriptionRecord | null;
  wallet: WalletRecord | null;
  walletTransactions: WalletTransactionRecord[];
  cloudUsage: CloudUsageRecord | null;
  dailyDownloadCount: number;
  pricing: PricingConfig;
  legal: LegalConfig;
  pendingReferralCode: string | null;

  initAuthAndConfig: () => () => void;
  refreshConfig: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  syncPendingReferralFromUrl: () => Promise<void>;
  applyReferralCodeManually: (rawCode: string) => Promise<{ ok: boolean; message: string }>;
  signInWithGoogle: () => Promise<User | null>;
  signOutAccount: () => Promise<void>;
  recordSingleDownloadIfFree: () => Promise<number>;

  // Derived helpers
  getEffectiveTier: () => SubscriptionTier;
  isPaidActive: () => boolean;
  canExportBulk: () => boolean;
  remainingFreeDownloadsToday: () => number;
  canDownloadSingleToday: () => boolean;
  getEffectiveCloudQuotaMb: () => number;
  getCloudUsageBytes: () => number;
  isGracefulCloudReadOnly: () => boolean;
  getBgQuotaStatus: () => BgQuotaStatus;
}

async function fetchPublicAppConfigs(): Promise<{ pricing: PricingConfig; legal: LegalConfig }> {
  let pricing = DEFAULT_PRICING_CONFIG;
  let legal = DEFAULT_LEGAL_CONFIG;

  try {
    const [pSnap, lSnap] = await Promise.all([
      getDoc(doc(db, 'appConfig', 'pricing')),
      getDoc(doc(db, 'appConfig', 'legal')),
    ]);
    if (pSnap.exists()) {
      pricing = { ...DEFAULT_PRICING_CONFIG, ...(pSnap.data() as Partial<PricingConfig>) };
    }
    if (lSnap.exists()) {
      legal = { ...DEFAULT_LEGAL_CONFIG, ...(lSnap.data() as Partial<LegalConfig>) };
    }
  } catch {
    // Keep defaults if config docs not created yet or offline
  }

  return { pricing, legal };
}

async function bootstrapOrLoadUserAccount(user: User, pendingRefCode: string | null) {
  const uid = user.uid;
  const now = new Date().toISOString();
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Pengguna').slice(0, 120);
  const email = (user.email || '').slice(0, 160);

  // 1. Check Admin status
  let isAdmin =
    Boolean(user.emailVerified) &&
    email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  if (!isAdmin) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) {
        isAdmin = true;
      }
    } catch {
      // Non-admin
    }
  }

  // 2. Profile + Referral Code + Optional ReferredBy attachment (immutable, anti-self-referral)
  let profile: UserProfileRecord;
  const profileRef = doc(db, 'userProfiles', uid);
  try {
    const profileSnap = await getDoc(profileRef);
    if (!profileSnap.exists()) {
      const referralCode = generateReferralCodeFromName(displayName, uid);
      let referredByUid: string | null = null;

      if (pendingRefCode && pendingRefCode !== referralCode) {
        try {
          const codeSnap = await getDoc(doc(db, 'referralCodes', pendingRefCode));
          if (codeSnap.exists()) {
            const ownerUid = String(codeSnap.data().ownerUid || '');
            if (ownerUid && ownerUid !== uid && codeSnap.data().active === true) {
              referredByUid = ownerUid;
            }
          }
        } catch {
          // ignore invalid referral code
        }
      }

      profile = {
        uid,
        displayName,
        email,
        photoURL: user.photoURL || '',
        referralCode,
        referredBy: referredByUid,
        referralBonusClaimed: false,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(profileRef, profile);

      // Register public referral lookup code (non-PII)
      try {
        await setDoc(doc(db, 'referralCodes', referralCode), {
          code: referralCode,
          ownerUid: uid,
          ownerName: displayName,
          active: true,
          createdAt: now,
        });
      } catch {
        // Code collision or already exists
      }

      // Record referral registration event if referred
      if (referredByUid && pendingRefCode) {
        try {
          const refRecordId = `ref_${uid}`;
          await setDoc(doc(db, 'referrals', refRecordId), {
            id: refRecordId,
            referrerUid: referredByUid,
            referredUid: uid,
            referredName: displayName,
            referralCode: pendingRefCode,
            status: 'registered',
            commissionIdr: 0,
            createdAt: now,
          });
        } catch {
          // Non-fatal: referredBy sudah tersimpan pada userProfiles
        }
        clearPendingReferral();
      }
    } else {
      profile = profileSnap.data() as UserProfileRecord;

      // Pemulihan: jika referrals/ref_{uid} sudah ada namun userProfiles.referredBy masih kosong
      if (!profile.referredBy) {
        try {
          const existingRefSnap = await getDoc(doc(db, 'referrals', `ref_${uid}`));
          if (existingRefSnap.exists()) {
            const refOwner = String(existingRefSnap.data().referrerUid || '');
            if (refOwner && refOwner !== uid) {
              await setDoc(
                profileRef,
                { referredBy: refOwner, updatedAt: now },
                { merge: true }
              );
              profile = { ...profile, referredBy: refOwner, updatedAt: now };
              clearPendingReferral();
            }
          }
        } catch {
          // Non-fatal
        }
      }

      // If existing user has no referredBy yet and arrived with a pending referral code
      const cleanPending = normalizeReferralCode(pendingRefCode);
      if (!profile.referredBy && cleanPending) {
        if (cleanPending === profile.referralCode) {
          clearPendingReferral();
        } else {
          try {
            const codeSnap = await getDoc(doc(db, 'referralCodes', cleanPending));
            if (codeSnap.exists()) {
              const ownerUid = String(codeSnap.data().ownerUid || '');
              if (ownerUid && ownerUid !== uid && codeSnap.data().active === true) {
                await setDoc(
                  profileRef,
                  { referredBy: ownerUid, updatedAt: now },
                  { merge: true }
                );
                profile = { ...profile, referredBy: ownerUid, updatedAt: now };
                try {
                  const refRecordId = `ref_${uid}`;
                  const existingRefSnap = await getDoc(doc(db, 'referrals', refRecordId));
                  if (!existingRefSnap.exists()) {
                    await setDoc(doc(db, 'referrals', refRecordId), {
                      id: refRecordId,
                      referrerUid: ownerUid,
                      referredUid: uid,
                      referredName: displayName,
                      referralCode: cleanPending,
                      status: 'registered',
                      commissionIdr: 0,
                      createdAt: now,
                    });
                  }
                } catch {
                  // Non-fatal: referredBy sudah tersimpan pada profil
                }
                clearPendingReferral();
              } else if (ownerUid === uid) {
                clearPendingReferral();
              }
            }
          } catch {
            // ignore
          }
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userProfiles/${uid}`);
  }

  // 3. Subscription record
  let subscription: SubscriptionRecord;
  const subRef = doc(db, 'subscriptions', uid);
  try {
    const subSnap = await getDoc(subRef);
    if (!subSnap.exists()) {
      subscription = {
        uid,
        tier: 'free',
        billingCycle: 'none',
        status: 'active',
        hasSubscribedBefore: false,
        permanentAddonMb: 0,
        adminBonusMb: 0,
        monthlyIssuedCount: 0,
        monthlyIssuedPeriod: getCurrentPeriodKey(),
        activatedVia: 'free',
        updatedAt: now,
      };
      await setDoc(subRef, subscription);
    } else {
      subscription = subSnap.data() as SubscriptionRecord;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subscriptions/${uid}`);
  }

  // 4. Wallet + recent transactions
  let wallet: WalletRecord;
  const walletRef = doc(db, 'wallets', uid);
  try {
    const walletSnap = await getDoc(walletRef);
    if (!walletSnap.exists()) {
      wallet = {
        uid,
        balanceIdr: 0,
        totalEarnedReferralIdr: 0,
        totalTopupIdr: 0,
        totalSpentIdr: 0,
        updatedAt: now,
      };
      await setDoc(walletRef, wallet);
    } else {
      wallet = walletSnap.data() as WalletRecord;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wallets/${uid}`);
  }

  let walletTransactions: WalletTransactionRecord[] = [];
  try {
    const txSnap = await getDocs(
      query(
        collection(db, 'wallets', uid, 'transactions'),
        orderBy('createdAt', 'desc'),
        limit(30)
      )
    );
    walletTransactions = txSnap.docs.map((d) => d.data() as WalletTransactionRecord);
  } catch {
    walletTransactions = [];
  }

  // 5. Cloud Usage record
  let cloudUsage: CloudUsageRecord;
  const usageRef = doc(db, 'cloudUsage', uid);
  try {
    const usageSnap = await getDoc(usageRef);
    if (!usageSnap.exists()) {
      cloudUsage = {
        uid,
        templatesBytes: 0,
        assetsBytes: 0,
        batchesBytes: 0,
        totalBytes: 0,
        updatedAt: now,
      };
      await setDoc(usageRef, cloudUsage);
    } else {
      cloudUsage = usageSnap.data() as CloudUsageRecord;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cloudUsage/${uid}`);
  }

  // 6. Merge Guest daily quota -> Firestore without resetting!
  const dailyDownloadCount = await syncAndMergeDailyQuota(uid);

  return {
    isAdmin,
    profile,
    subscription,
    wallet,
    walletTransactions,
    cloudUsage,
    dailyDownloadCount,
  };
}

export const useAccountStore = create<AccountState>((set, get) => ({
  authReady: false,
  loadingAccount: false,
  user: null,
  isAdmin: false,
  profile: null,
  subscription: null,
  wallet: null,
  walletTransactions: [],
  cloudUsage: null,
  dailyDownloadCount: getLocalGuestDownloadCount(),
  pricing: DEFAULT_PRICING_CONFIG,
  legal: DEFAULT_LEGAL_CONFIG,
  pendingReferralCode: null,

  initAuthAndConfig: () => {
    const refCode = capturePendingReferralFromUrl();
    set({
      pendingReferralCode: refCode,
      dailyDownloadCount: getLocalGuestDownloadCount(),
    });

    void fetchPublicAppConfigs().then(({ pricing, legal }) => {
      set({ pricing, legal });
    });

    // Selesaikan sesi redirect jika login sebelumnya memakai fallback signInWithRedirect
    void getRedirectResult(auth).catch((err) => {
      console.warn('Google redirect sign-in error:', formatGoogleAuthError(err));
    });

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        clearWorkspaceAccessToken();
        set({
          authReady: true,
          loadingAccount: false,
          user: null,
          isAdmin: false,
          profile: null,
          subscription: null,
          wallet: null,
          walletTransactions: [],
          cloudUsage: null,
          dailyDownloadCount: getLocalGuestDownloadCount(),
        });
        return;
      }

      set({ user: firebaseUser, loadingAccount: true, authReady: true });
      try {
        const data = await bootstrapOrLoadUserAccount(firebaseUser, get().pendingReferralCode);
        set({
          ...data,
          loadingAccount: false,
          pendingReferralCode: capturePendingReferralFromUrl(),
        });
      } catch (err) {
        console.error('Failed to load account state:', err);
        set({ loadingAccount: false });
      }
    });

    return unsub;
  },

  refreshConfig: async () => {
    const { pricing, legal } = await fetchPublicAppConfigs();
    set({ pricing, legal });
  },

  refreshAccount: async () => {
    const user = get().user;
    if (!user) {
      set({ dailyDownloadCount: getLocalGuestDownloadCount() });
      return;
    }
    set({ loadingAccount: true });
    try {
      const pending = capturePendingReferralFromUrl() ?? get().pendingReferralCode;
      const [configs, data] = await Promise.all([
        fetchPublicAppConfigs(),
        bootstrapOrLoadUserAccount(user, pending),
      ]);
      set({
        ...configs,
        ...data,
        pendingReferralCode: capturePendingReferralFromUrl(),
        loadingAccount: false,
      });
    } catch (err) {
      console.error('Refresh account error:', err);
      set({ loadingAccount: false });
    }
  },

  syncPendingReferralFromUrl: async () => {
    const code = capturePendingReferralFromUrl();
    set({ pendingReferralCode: code });
    const { user, profile, subscription } = get();
    if (!code || !user || !profile || profile.referredBy || subscription?.hasSubscribedBefore) {
      return;
    }
    await get().applyReferralCodeManually(code);
  },

  applyReferralCodeManually: async (rawCode: string) => {
    const clean = normalizeReferralCode(rawCode);
    if (!clean) {
      return { ok: false, message: 'Format kode referral tidak valid.' };
    }
    const { user, profile, subscription } = get();
    if (!user || !profile) {
      savePendingReferral(clean);
      set({ pendingReferralCode: clean });
      return { ok: true, message: 'Kode referral disimpan dan akan diterapkan saat Anda masuk.' };
    }
    if (subscription?.hasSubscribedBefore) {
      return { ok: false, message: 'Diskon referral hanya berlaku untuk pembelian langganan pertama.' };
    }
    if (profile.referredBy) {
      return { ok: true, message: 'Akun Anda sudah terhubung dengan kode referral.' };
    }
    if (clean === profile.referralCode) {
      clearPendingReferral();
      set({ pendingReferralCode: null });
      return { ok: false, message: 'Anda tidak dapat menggunakan kode referral milik sendiri.' };
    }

    try {
      const codeSnap = await getDoc(doc(db, 'referralCodes', clean));
      if (!codeSnap.exists() || codeSnap.data().active !== true) {
        return { ok: false, message: 'Kode referral tidak ditemukan atau sudah tidak aktif.' };
      }
      const ownerUid = String(codeSnap.data().ownerUid || '');
      if (!ownerUid || ownerUid === user.uid) {
        clearPendingReferral();
        set({ pendingReferralCode: null });
        return { ok: false, message: 'Anda tidak dapat menggunakan kode referral milik sendiri.' };
      }

      const now = new Date().toISOString();
      await setDoc(
        doc(db, 'userProfiles', user.uid),
        { referredBy: ownerUid, updatedAt: now },
        { merge: true }
      );
      try {
        const refRecordId = `ref_${user.uid}`;
        const existingRefSnap = await getDoc(doc(db, 'referrals', refRecordId));
        if (!existingRefSnap.exists()) {
          await setDoc(doc(db, 'referrals', refRecordId), {
            id: refRecordId,
            referrerUid: ownerUid,
            referredUid: user.uid,
            referredName: profile.displayName || user.displayName || 'Pengguna',
            referralCode: clean,
            status: 'registered',
            commissionIdr: 0,
            createdAt: now,
          });
        }
      } catch {
        // Non-fatal: referredBy sudah tersimpan pada profil
      }
      clearPendingReferral();
      set({
        profile: { ...profile, referredBy: ownerUid, updatedAt: now },
        pendingReferralCode: null,
      });
      return { ok: true, message: `Kode referral ${clean} berhasil diterapkan!` };
    } catch {
      return { ok: false, message: 'Gagal memverifikasi kode referral. Coba lagi.' };
    }
  },

  signInWithGoogle: async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw new Error(formatGoogleAuthError(err));
    }
  },

  signOutAccount: async () => {
    clearWorkspaceAccessToken();
    await signOut(auth);
  },

  recordSingleDownloadIfFree: async () => {
    if (get().isPaidActive()) {
      return get().dailyDownloadCount;
    }
    const next = await recordFreeSingleDownload(get().user?.uid ?? null);
    set({ dailyDownloadCount: next });
    return next;
  },

  getEffectiveTier: () => getEffectiveTier(get().subscription),

  isPaidActive: () => isPaidSubscriptionActive(get().subscription),

  canExportBulk: () => isPaidSubscriptionActive(get().subscription),

  remainingFreeDownloadsToday: () => {
    if (get().isPaidActive()) return Number.POSITIVE_INFINITY;
    return Math.max(0, FREE_DAILY_DOWNLOAD_LIMIT - get().dailyDownloadCount);
  },

  canDownloadSingleToday: () => {
    if (get().isPaidActive()) return true;
    return get().dailyDownloadCount < FREE_DAILY_DOWNLOAD_LIMIT;
  },

  getEffectiveCloudQuotaMb: () => getEffectiveCloudQuotaMb(get().subscription, get().pricing),

  getCloudUsageBytes: () => get().cloudUsage?.totalBytes ?? 0,

  isGracefulCloudReadOnly: () => {
    const { subscription, pricing, cloudUsage } = get();
    if (!subscription) return false;
    const isExpiredPaid =
      subscription.tier !== 'free' && !isPaidSubscriptionActive(subscription);
    if (isExpiredPaid) return true;
    const quotaBytes = getEffectiveCloudQuotaMb(subscription, pricing) * 1024 * 1024;
    return (cloudUsage?.totalBytes ?? 0) >= quotaBytes;
  },

  getBgQuotaStatus: () => getBgQuotaStatus(get().subscription, get().pricing, get().isAdmin),
}));
