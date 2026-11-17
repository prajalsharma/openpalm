// Explicit permission checks used together with the service-role client.
// They mirror the SQL helpers in supabase/migrations/0001_init.sql
// (is_campaign_organizer / is_campaign_reviewer / can_access_evidence).
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError, dbError } from './http';

export interface CampaignAccess {
  isAdmin: boolean;
  isOrganizer: boolean;
  isReviewer: boolean;
  reviewerSlot: 0 | 1 | 2 | null;
  isBeneficiary: boolean;
  /** campaigns.sensitive_beneficiary (0007). */
  isSensitive: boolean;
}

export async function getCampaignAccess(
  admin: SupabaseClient,
  campaign: { id: string; organizer_id: string },
  userId: string,
  role: string,
): Promise<CampaignAccess> {
  const [rev, ben, cam] = await Promise.all([
    admin
      .from('reviewers')
      .select('slot')
      .eq('campaign_id', campaign.id)
      .eq('reviewer_profile_id', userId)
      .neq('status', 'removed')
      .maybeSingle(),
    admin.from('milestones').select('id').eq('campaign_id', campaign.id).eq('beneficiary_profile_id', userId).limit(1),
    admin.from('campaigns').select('sensitive_beneficiary').eq('id', campaign.id).maybeSingle(),
  ]);
  if (cam.error) dbError('campaign flags', cam.error);
  if (rev.error) dbError('reviewer access', rev.error);
  if (ben.error) dbError('beneficiary access', ben.error);
  const s = rev.data?.slot as number | undefined;
  return {
    isAdmin: role === 'admin',
    isOrganizer: campaign.organizer_id === userId,
    isReviewer: s !== undefined,
    reviewerSlot: s === 0 || s === 1 || s === 2 ? s : null,
    isBeneficiary: (ben.data?.length ?? 0) > 0,
    isSensitive: Boolean((cam.data as { sensitive_beneficiary?: boolean } | null)?.sensitive_beneficiary),
  };
}

/**
 * Organizer, assigned (non-removed) reviewer or admin — on sensitive-beneficiary
 * campaigns too (mirrors SQL can_access_evidence, 0009). Everyone else: never.
 */
export function canAccessEvidence(a: CampaignAccess): boolean {
  return a.isAdmin || a.isReviewer || a.isOrganizer;
}

export async function getUserRole(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (error) dbError('role read', error);
  return (data?.role as string | undefined) ?? null;
}

export function assertFound<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new HttpError(404, 'NOT_FOUND', `${what} not found.`);
  return v;
}
