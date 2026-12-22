import type { PublicTemplateRecord, ReferralRecord } from '@/src/types/cloud';

export const PAYOUT_MIN_PUBLISHED_TEMPLATES = 5;
export const PAYOUT_MIN_INVITED_USERS = 5;
export const PAYOUT_MIN_SUBSCRIBED_REFERRALS = 3;

export interface PayoutRequirementItem {
  id: 'templates' | 'invited' | 'subscribed';
  label: string;
  current: number;
  target: number;
  met: boolean;
}

export interface CreatorPayoutEligibility {
  publishedTemplatesCount: number;
  invitedUsersCount: number;
  subscribedReferralsCount: number;
  meetsTemplates: boolean;
  meetsInvited: boolean;
  meetsSubscribed: boolean;
  metCount: number;
  eligible: boolean;
  requirements: PayoutRequirementItem[];
  unmetSummary: string;
}

/**
 * Mengevaluasi 3 syarat wajib pencairan saldo komisi kreator:
 * 1. Minimal 5 template berstatus published/approved di Galeri Publik
 * 2. Minimal 5 pengguna baru unik yang mendaftar lewat kode referral
 * 3. Minimal 3 dari pengguna yang diundang tersebut telah berlangganan Pro / Instansi
 */
export function evaluateCreatorPayoutEligibility(params: {
  templates: PublicTemplateRecord[];
  referrals: ReferralRecord[];
  creatorUid?: string;
}): CreatorPayoutEligibility {
  const { templates, referrals, creatorUid } = params;

  const publishedTemplatesCount = templates.filter(
    (t) => t.status === 'approved' && (!creatorUid || t.creatorUid === creatorUid)
  ).length;

  // Deduplikasi berdasarkan referredUid agar 1 pengguna yang diundang hanya dihitung 1 kali
  const uniqueInvited = new Map<string, ReferralRecord>();
  for (const r of referrals) {
    if (creatorUid && r.referrerUid !== creatorUid) continue;
    if (!r.referredUid || (creatorUid && r.referredUid === creatorUid)) continue;
    const prev = uniqueInvited.get(r.referredUid);
    if (!prev || (prev.status !== 'converted' && r.status === 'converted')) {
      uniqueInvited.set(r.referredUid, r);
    }
  }

  const invitedUsersCount = uniqueInvited.size;
  let subscribedReferralsCount = 0;
  uniqueInvited.forEach((r) => {
    if (r.status === 'converted') subscribedReferralsCount += 1;
  });

  const meetsTemplates = publishedTemplatesCount >= PAYOUT_MIN_PUBLISHED_TEMPLATES;
  const meetsInvited = invitedUsersCount >= PAYOUT_MIN_INVITED_USERS;
  const meetsSubscribed = subscribedReferralsCount >= PAYOUT_MIN_SUBSCRIBED_REFERRALS;

  const requirements: PayoutRequirementItem[] = [
    {
      id: 'templates',
      label: 'Publish template ke Galeri Publik',
      current: publishedTemplatesCount,
      target: PAYOUT_MIN_PUBLISHED_TEMPLATES,
      met: meetsTemplates,
    },
    {
      id: 'invited',
      label: 'Undang pengguna baru (referral)',
      current: invitedUsersCount,
      target: PAYOUT_MIN_INVITED_USERS,
      met: meetsInvited,
    },
    {
      id: 'subscribed',
      label: 'Undangan berlangganan Pro / Instansi',
      current: subscribedReferralsCount,
      target: PAYOUT_MIN_SUBSCRIBED_REFERRALS,
      met: meetsSubscribed,
    },
  ];

  const metCount = requirements.filter((r) => r.met).length;
  const eligible = meetsTemplates && meetsInvited && meetsSubscribed;

  const missingParts: string[] = [];
  if (!meetsTemplates) {
    missingParts.push(
      `publish template ${publishedTemplatesCount}/${PAYOUT_MIN_PUBLISHED_TEMPLATES}`
    );
  }
  if (!meetsInvited) {
    missingParts.push(`undang pengguna baru ${invitedUsersCount}/${PAYOUT_MIN_INVITED_USERS}`);
  }
  if (!meetsSubscribed) {
    missingParts.push(
      `undangan berlangganan Pro/Instansi ${subscribedReferralsCount}/${PAYOUT_MIN_SUBSCRIBED_REFERRALS}`
    );
  }

  const unmetSummary =
    missingParts.length > 0
      ? `Syarat pencairan belum terpenuhi: ${missingParts.join(', ')}.`
      : '';

  return {
    publishedTemplatesCount,
    invitedUsersCount,
    subscribedReferralsCount,
    meetsTemplates,
    meetsInvited,
    meetsSubscribed,
    metCount,
    eligible,
    requirements,
    unmetSummary,
  };
}
