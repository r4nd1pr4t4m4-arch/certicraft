import type { User } from 'firebase/auth';
import type { SubscriptionTier } from '@/src/types/cloud';

export type AccessRequirement =
  | 'public'
  | 'authenticated'
  | 'pro_or_above'
  | 'institution'
  | 'admin';

export interface RouteAccessPolicy {
  prefix: string;
  requirement: AccessRequirement;
  label: string;
  description: string;
}

export interface AccessContext {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
  tier: SubscriptionTier;
}

export type AccessDenialReason =
  | 'ok'
  | 'loading'
  | 'unauthenticated'
  | 'email_unverified'
  | 'tier_required'
  | 'admin_required';

export interface RouteAccessResult {
  allowed: boolean;
  reason: AccessDenialReason;
  policy: RouteAccessPolicy;
  requiredTier?: 'pro' | 'institution';
  message?: string;
}

const ROUTE_POLICIES: RouteAccessPolicy[] = [
  {
    prefix: '/admin',
    requirement: 'admin',
    label: 'Panel Admin',
    description: 'Khusus administrator terverifikasi myCertiCraft.',
  },
  {
    prefix: '/tim',
    requirement: 'institution',
    label: 'Ruang Kerja Tim & Custom Domain',
    description:
      'Memerlukan akun Google aktif dengan paket Instansi & Percetakan untuk kolaborasi multi-peran dan domain verifikasi khusus.',
  },
  {
    prefix: '/brand-kit',
    requirement: 'pro_or_above',
    label: 'Brand Kit Instansi',
    description:
      'Memerlukan akun Google aktif dengan paket Pro atau Instansi untuk menyimpan palet warna, tipografi, logo, stempel, dan tanda tangan.',
  },
  {
    prefix: '/integrasi',
    requirement: 'pro_or_above',
    label: 'Pengaturan Gateway WA & Email',
    description:
      'Memerlukan akun Google aktif dengan paket Pro atau Instansi untuk menghubungkan gateway pengiriman massal terenkripsi.',
  },
  {
    prefix: '/kalkulator-cetak',
    requirement: 'authenticated',
    label: 'Kalkulator Harga Cetak & Meja Kasir',
    description:
      'Masuk dengan akun Google agar profil daftar harga percetakan, pelanggan, dan riwayat nota tersinkronisasi aman di Cloud.',
  },
  {
    prefix: '/riwayat',
    requirement: 'authenticated',
    label: 'Riwayat Terbit & Portal Klaim',
    description:
      'Masuk dengan akun Google untuk melihat batch sertifikat yang pernah Anda terbitkan dan mengelola status verifikasi QR.',
  },
  {
    prefix: '/dompet',
    requirement: 'authenticated',
    label: 'Saldo Akun & Referral',
    description:
      'Masuk dengan akun Google untuk mengelola Saldo Akun, riwayat transaksi, dan kode referral Anda.',
  },
  {
    prefix: '/kreator',
    requirement: 'authenticated',
    label: 'Studio Kreator & Pencairan',
    description:
      'Masuk dengan akun Google untuk memantau analitik template publik dan pengajuan pencairan komisi kreator.',
  },
];

const PUBLIC_FALLBACK_POLICY: RouteAccessPolicy = {
  prefix: '/',
  requirement: 'public',
  label: 'Halaman Publik',
  description: 'Dapat diakses langsung tanpa login.',
};

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0]?.split('#')[0] ?? '/';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed || '/';
}

export function getRouteAccessPolicy(path: string): RouteAccessPolicy {
  const clean = normalizePath(path);
  for (const policy of ROUTE_POLICIES) {
    if (clean === policy.prefix || clean.startsWith(`${policy.prefix}/`)) {
      return policy;
    }
  }
  return PUBLIC_FALLBACK_POLICY;
}

/**
 * Evaluates whether the current user session can access a target route.
 * Client-side checks mirror server-side Firestore security rules as defense-in-depth.
 */
export function evaluateRouteAccess(path: string, ctx: AccessContext): RouteAccessResult {
  const policy = getRouteAccessPolicy(path);

  if (policy.requirement === 'public') {
    return { allowed: true, reason: 'ok', policy };
  }

  if (!ctx.authReady) {
    return {
      allowed: false,
      reason: 'loading',
      policy,
      message: 'Sedang memeriksa sesi akun Anda. Mohon tunggu sebentar.',
    };
  }

  if (!ctx.user) {
    return {
      allowed: false,
      reason: 'unauthenticated',
      policy,
      requiredTier:
        policy.requirement === 'institution'
          ? 'institution'
          : policy.requirement === 'pro_or_above'
            ? 'pro'
            : undefined,
      message: `Masuk dengan akun Google untuk membuka ${policy.label}.`,
    };
  }

  if (policy.requirement === 'admin') {
    if (!ctx.user.emailVerified) {
      return {
        allowed: false,
        reason: 'email_unverified',
        policy,
        message: 'Email akun Anda belum terverifikasi untuk mengakses Panel Admin.',
      };
    }
    if (!ctx.isAdmin) {
      return {
        allowed: false,
        reason: 'admin_required',
        policy,
        message: 'Akses ditolak. Halaman ini hanya tersedia untuk Administrator.',
      };
    }
    return { allowed: true, reason: 'ok', policy };
  }

  if (policy.requirement === 'institution') {
    if (ctx.tier !== 'institution' && !ctx.isAdmin) {
      return {
        allowed: true, // Page renders an informative upgrade gate for signed-in users
        reason: 'tier_required',
        policy,
        requiredTier: 'institution',
        message: `${policy.label} memerlukan paket Instansi & Percetakan aktif.`,
      };
    }
    return { allowed: true, reason: 'ok', policy };
  }

  if (policy.requirement === 'pro_or_above') {
    if (ctx.tier === 'free' && !ctx.isAdmin) {
      return {
        allowed: true, // Page renders an informative upgrade gate for signed-in users
        reason: 'tier_required',
        policy,
        requiredTier: 'pro',
        message: `${policy.label} memerlukan paket Pro atau Instansi aktif.`,
      };
    }
    return { allowed: true, reason: 'ok', policy };
  }

  return { allowed: true, reason: 'ok', policy };
}

/**
 * Validates image URLs rendered inside <img> elements to block unsafe schemes
 * (e.g. javascript:, data:text/html, or inline SVG script payloads).
 */
export function isSafeImageSrc(rawUrl: string | null | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
