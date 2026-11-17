// Campaign workflow helpers used by the /api/campaigns/** routes.
// All functions take the service-role client; callers authorize first.
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeployCampaignParams } from '@/lib/chain/types';
import { CAMPAIGN_COLUMNS, MILESTONE_COLUMNS } from '@/lib/database/columns';
import { computeMetadataCommitment, deadlineToUnixSeconds, type MetadataSource } from '@/lib/database/metadata-hash';
import type { CampaignRow, MilestoneRow } from '@/lib/database/rows';
import type { CampaignAppStatus } from '@/types/domain';
import { HttpError, dbError } from './http';

export function randomHex32(): string {
  return randomBytes(32).toString('hex');
}

export function randomSlugSuffix(): string {
  return randomBytes(3).toString('hex');
}

export async function loadCampaignRow(admin: SupabaseClient, id: string): Promise<CampaignRow> {
  const { data, error } = await admin.from('campaigns').select(CAMPAIGN_COLUMNS).eq('id', id).maybeSingle();
  if (error) dbError('campaign read', error);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  return data as unknown as CampaignRow;
}

export async function loadMilestoneRows(admin: SupabaseClient, campaignId: string): Promise<MilestoneRow[]> {
  const { data, error } = await admin.from('milestones').select(MILESTONE_COLUMNS).eq('campaign_id', campaignId).order('position');
  if (error) dbError('milestones read', error);
  return (data ?? []) as unknown as MilestoneRow[];
}

export interface ReviewerKeyRow {
  slot: number;
  reviewer_profile_id: string;
  reviewer_commitment: string | null;
  status: string;
}

export async function loadActiveReviewers(admin: SupabaseClient, campaignId: string): Promise<ReviewerKeyRow[]> {
  const { data, error } = await admin
    .from('reviewers')
    .select('slot,reviewer_profile_id,reviewer_commitment,status')
    .eq('campaign_id', campaignId)
    .neq('status', 'removed')
    .order('slot');
  if (error) dbError('reviewers read', error);
  return (data ?? []) as ReviewerKeyRow[];
}

export function requireStatus(row: CampaignRow, allowed: readonly CampaignAppStatus[], action: string): void {
  if (!allowed.includes(row.app_status)) {
    throw new HttpError(409, 'INVALID_STATE', `Cannot ${action} while the campaign is ${row.app_status.replace(/_/g, ' ')}.`);
  }
}

export function metadataSourceFromRows(c: CampaignRow, ms: MilestoneRow[]): MetadataSource {
  return {
    chainCampaignId: c.chain_campaign_id,
    network: c.network,
    title: c.title,
    category: c.category,
    summary: c.summary,
    description: c.description,
    problemStatement: c.problem_statement,
    coverImageUrl: c.cover_image_url,
    organizerName: c.organizer_name,
    targetAmount: c.target_amount,
    deadline: c.deadline,
    budget: Array.isArray(c.budget) ? c.budget : [],
    faq: Array.isArray(c.faq) ? c.faq : [],
    milestones: ms.map((m) => ({
      position: m.position,
      title: m.title,
      description: m.description,
      allocatedAmount: m.allocated_amount,
      beneficiaryLabel: m.beneficiary_label,
      evidenceRequirements: m.evidence_requirements ?? [],
    })),
  };
}

export interface KeyStatus {
  organizer: boolean;
  admin: boolean;
  reviewers: [boolean, boolean, boolean];
  beneficiaries: [boolean, boolean, boolean];
  missing: string[];
}

/** 'registry' (OpenPalm 2.0, default) or 'escrow' (escrow-v1 tag). */
export function campaignModel(env: NodeJS.ProcessEnv = process.env): 'registry' | 'escrow' {
  return (env.CAMPAIGN_MODEL ?? '').trim().toLowerCase() === 'escrow' ? 'escrow' : 'registry';
}

/**
 * Which role keys are registered. Registry (2.0) needs organizer, admin and 3
 * reviewers; escrow-v1 additionally needs the 3 milestone beneficiaries.
 */
export function keyStatus(
  c: CampaignRow,
  ms: MilestoneRow[],
  rv: ReviewerKeyRow[],
  opts: { requireBeneficiaries?: boolean } = {},
): KeyStatus {
  const requireBeneficiaries = opts.requireBeneficiaries ?? campaignModel() === 'escrow';
  const reviewers = [0, 1, 2].map((s) => Boolean(rv.find((r) => r.slot === s)?.reviewer_commitment)) as [boolean, boolean, boolean];
  const beneficiaries = [0, 1, 2].map((p) => Boolean(ms.find((m) => m.position === p)?.beneficiary_key)) as [boolean, boolean, boolean];
  const missing: string[] = [];
  if (!c.organizer_key) missing.push('organizer');
  if (!c.admin_key) missing.push('admin');
  reviewers.forEach((ok, i) => ok || missing.push(`reviewer[${i}]`));
  if (requireBeneficiaries) beneficiaries.forEach((ok, i) => ok || missing.push(`beneficiary[${i}]`));
  return { organizer: Boolean(c.organizer_key), admin: Boolean(c.admin_key), reviewers, beneficiaries, missing };
}

/** Build the exact constructor arguments from stored rows, or throw 409 listing what is missing. */
export function buildDeployParams(
  c: CampaignRow,
  ms: MilestoneRow[],
  rv: ReviewerKeyRow[],
  chain: { tokenColor: string; reviewDeadline: string },
): DeployCampaignParams {
  const ks = keyStatus(c, ms, rv, { requireBeneficiaries: true });
  if (ks.missing.length) {
    throw new HttpError(409, 'INVALID_STATE', 'Not every role key is registered yet.', { missing: ks.missing });
  }
  if (ms.length !== 3) throw new HttpError(409, 'INVALID_STATE', 'Campaign must have exactly three milestones.');
  const byPos = [0, 1, 2].map((p) => ms.find((m) => m.position === p)!);
  const allocations = byPos.map((m) => BigInt(m.allocated_amount)) as [bigint, bigint, bigint];
  const fundingTarget = BigInt(c.target_amount);
  if (allocations[0] + allocations[1] + allocations[2] !== fundingTarget) {
    throw new HttpError(409, 'INVALID_STATE', 'Milestone allocations do not add up to the target.');
  }
  const reviewerKeys = [0, 1, 2].map((s) => rv.find((r) => r.slot === s)!.reviewer_commitment!) as [string, string, string];
  if (new Set(reviewerKeys).size !== 3) throw new HttpError(409, 'INVALID_STATE', 'Reviewer keys must be distinct.');
  const deadline = deadlineToUnixSeconds(c.deadline);
  const reviewDeadline = deadlineToUnixSeconds(chain.reviewDeadline);
  if (!(reviewDeadline > deadline)) throw new HttpError(409, 'INVALID_STATE', 'The review deadline must be after the funding deadline.');
  return {
    campaignId: c.chain_campaign_id,
    metadataCommitment: computeMetadataCommitment(metadataSourceFromRows(c, ms)),
    tokenColor: chain.tokenColor,
    fundingTarget,
    reviewDeadline,
    deadline,
    allocations,
    organizerKey: c.organizer_key!,
    adminKey: c.admin_key!,
    reviewerKeys,
    beneficiaryKeys: byPos.map((m) => m.beneficiary_key!) as [string, string, string],
  };
}

/**
 * Approval rule: exactly three distinct reviewer profiles, none equal to the
 * organizer, none a beneficiary of this campaign, each with role 'reviewer'.
 * Returns an error message or null.
 */
export function validateReviewerSelection(
  ids: readonly string[],
  organizerId: string,
  profiles: { id: string; role: string }[],
  beneficiaryIds: readonly (string | null)[] = [],
): string | null {
  if (ids.length !== 3) return 'Exactly three reviewers are required.';
  if (new Set(ids).size !== 3) return 'Reviewers must be three different people.';
  if (ids.includes(organizerId)) return 'The organizer cannot review their own campaign.';
  for (const id of ids) {
    const p = profiles.find((x) => x.id === id);
    if (!p) return 'A selected reviewer does not exist.';
    if (p.role !== 'reviewer') return 'Every selected person must have the reviewer role.';
    if (beneficiaryIds.includes(id)) return 'A milestone beneficiary cannot review the same campaign.';
  }
  return null;
}

export async function audit(
  admin: SupabaseClient,
  ev: { campaignId: string | null; type: string; actorId?: string | null; txHash?: string | null; metadata?: Record<string, unknown> },
): Promise<void> {
  const row = {
    campaign_id: ev.campaignId,
    event_type: ev.type,
    tx_hash: ev.txHash ?? null,
    metadata: ev.metadata ?? {},
    actor_id: ev.actorId ?? null,
  };
  const q = ev.txHash
    ? admin.from('audit_events').upsert(row, { onConflict: 'campaign_id,event_type,tx_hash', ignoreDuplicates: true })
    : admin.from('audit_events').insert(row);
  const { error } = await q;
  // Audit failures are logged, not fatal: the primary action already succeeded.
  if (error) console.error('[audit] insert failed', ev.type, error.code ?? '');
}

/** Move approved → ready_to_deploy when all 8 keys exist (and back if one disappears). */
export async function refreshKeyReadiness(admin: SupabaseClient, campaignId: string): Promise<CampaignAppStatus> {
  const c = await loadCampaignRow(admin, campaignId);
  if (c.app_status !== 'approved' && c.app_status !== 'ready_to_deploy') return c.app_status;
  const [ms, rv] = await Promise.all([loadMilestoneRows(admin, campaignId), loadActiveReviewers(admin, campaignId)]);
  const ready = keyStatus(c, ms, rv).missing.length === 0;
  const next: CampaignAppStatus = ready ? 'ready_to_deploy' : 'approved';
  if (next !== c.app_status) {
    const { error } = await admin.from('campaigns').update({ app_status: next }).eq('id', campaignId).eq('app_status', c.app_status);
    if (error) dbError('status update', error);
  }
  return next;
}
