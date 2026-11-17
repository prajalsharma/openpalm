// Registry (OpenPalm 2.0) registration helpers: the exact registerCampaign
// arguments from stored rows, and the comparison against what the registry
// actually holds. A campaign goes `live` only on an empty mismatch list.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Hex } from '@/lib/chain/types';
import { computeMetadataCommitment } from '@/lib/database/metadata-hash';
import type { CampaignRow } from '@/lib/database/rows';
import { CAMPAIGN_TERMS_COLUMNS, maxAllocationFor, type CampaignTermsRow } from '@/lib/offer-indexer/terms';
import type { CampaignTerms } from '@/types/offers';
import { keyStatus, loadActiveReviewers, loadMilestoneRows, metadataSourceFromRows } from './campaigns';
import { deadlineToUnixSeconds } from '@/lib/database/metadata-hash';
import { HttpError, dbError } from './http';

export interface RegisterCampaignParams {
  id: Hex;
  metaCommitment: Hex;
  fundingTokenColor: Hex;
  pNum: bigint;
  pDen: bigint;
  target: bigint;
  maxAlloc: bigint;
  minPledgeUnits: bigint;
  maxPledgeUnits: bigint;
  selfServe: bigint;
  deadlineSecs: bigint;
  orgKey: Hex;
  adminKey: Hex;
  revKeys: [Hex, Hex, Hex];
  requirePublication: boolean;
  fee: number; // basis points, ≤ 500
}

export function configuredRegistryAddress(env: NodeJS.ProcessEnv = process.env): Hex | null {
  const a = (env.NEXT_PUBLIC_REGISTRY_ADDRESS ?? env.OPENPALM_REGISTRY_ADDRESS ?? '').trim().toLowerCase().replace(/^0x/, '');
  return /^[0-9a-f]{64}$/.test(a) ? a : null;
}

export function settlementFeeBps(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.SETTLEMENT_FEE_BPS ?? 0);
  return Number.isInteger(n) && n >= 0 && n <= 500 ? n : 0;
}

export function requirePublicationApproval(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.REQUIRE_PUBLICATION_APPROVAL ?? 'true').trim().toLowerCase() !== 'false';
}

export async function loadTermsRow(admin: SupabaseClient, id: string): Promise<CampaignTermsRow> {
  const { data, error } = await admin.from('campaigns').select(CAMPAIGN_TERMS_COLUMNS).eq('id', id).maybeSingle();
  if (error) dbError('terms read', error);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Campaign not found.');
  return data as unknown as CampaignTermsRow;
}

export async function buildRegisterParams(admin: SupabaseClient, c: CampaignRow, fundingColor: Hex): Promise<RegisterCampaignParams> {
  const [ms, rv, t] = await Promise.all([loadMilestoneRows(admin, c.id), loadActiveReviewers(admin, c.id), loadTermsRow(admin, c.id)]);
  const ks = keyStatus(c, ms, rv, { requireBeneficiaries: false });
  if (ks.missing.length) throw new HttpError(409, 'INVALID_STATE', 'Not every role key is registered yet.', { missing: ks.missing });
  const revKeys = [0, 1, 2].map((s) => rv.find((r) => r.slot === s)!.reviewer_commitment!) as [Hex, Hex, Hex];
  if (new Set(revKeys).size !== 3) throw new HttpError(409, 'INVALID_STATE', 'Reviewer keys must be distinct.');
  const target = BigInt(t.target_funding ?? t.target_amount);
  const pNum = BigInt(t.price_num);
  const pDen = BigInt(t.price_den);
  const minP = BigInt(t.min_pledge);
  const maxP = t.max_pledge ? BigInt(t.max_pledge) : target;
  if (minP > maxP) throw new HttpError(409, 'INVALID_STATE', 'minPledge exceeds maxPledge.');
  const maxAlloc = maxAllocationFor(target, pNum, pDen);
  if (maxAlloc >= 1n << 64n) throw new HttpError(409, 'INVALID_STATE', 'The allocation cap does not fit in 64 bits; raise the price.');
  return {
    id: c.chain_campaign_id,
    metaCommitment: computeMetadataCommitment(metadataSourceFromRows(c, ms)),
    fundingTokenColor: fundingColor,
    pNum,
    pDen,
    target,
    maxAlloc,
    minPledgeUnits: minP,
    maxPledgeUnits: maxP,
    selfServe: BigInt(t.self_serve_threshold),
    deadlineSecs: BigInt(deadlineToUnixSeconds(c.deadline)),
    orgKey: c.organizer_key!,
    adminKey: c.admin_key!,
    revKeys,
    requirePublication: requirePublicationApproval(),
    fee: settlementFeeBps(),
  };
}

export function serializeRegisterParams(p: RegisterCampaignParams) {
  return {
    ...p,
    pNum: p.pNum.toString(),
    pDen: p.pDen.toString(),
    target: p.target.toString(),
    maxAlloc: p.maxAlloc.toString(),
    minPledgeUnits: p.minPledgeUnits.toString(),
    maxPledgeUnits: p.maxPledgeUnits.toString(),
    selfServe: p.selfServe.toString(),
    deadlineSecs: p.deadlineSecs.toString(),
  };
}

export interface Mismatch {
  field: string;
  expected: string;
  actual: string;
}

/** Compare expected registerCampaign args with the terms read from the registry. */
export function compareRegistration(expected: RegisterCampaignParams, chain: CampaignTerms & Partial<{ organizerKey: Hex; adminKey: Hex; reviewerKeys: Hex[]; maxAllocation: bigint }>): Mismatch[] {
  const out: Mismatch[] = [];
  const eq = (field: string, e: unknown, a: unknown) => {
    const es = String(e).toLowerCase();
    const as = String(a).toLowerCase();
    if (es !== as) out.push({ field, expected: es, actual: as });
  };
  eq('campaignId', expected.id, chain.campaignId);
  eq('metadataCommitment', expected.metaCommitment, chain.metadataCommitment);
  eq('fundingColor', expected.fundingTokenColor, chain.fundingColor);
  eq('priceNumerator', expected.pNum, chain.priceNumerator);
  eq('priceDenominator', expected.pDen, chain.priceDenominator);
  eq('targetFunding', expected.target, chain.targetFunding);
  eq('minPledge', expected.minPledgeUnits, chain.minPledge);
  eq('maxPledge', expected.maxPledgeUnits, chain.maxPledge);
  eq('selfServeThreshold', expected.selfServe, chain.selfServeThreshold);
  eq('deadline', expected.deadlineSecs, chain.deadline);
  if (chain.maxAllocation !== undefined) eq('maxAllocation', expected.maxAlloc, chain.maxAllocation);
  // Keys are part of the registry reader's extended terms; refuse to go live if they are absent.
  eq('organizerKey', expected.orgKey, chain.organizerKey ?? '(not reported)');
  eq('adminKey', expected.adminKey, chain.adminKey ?? '(not reported)');
  for (let i = 0; i < 3; i++) eq(`reviewerKeys[${i}]`, expected.revKeys[i], chain.reviewerKeys?.[i] ?? '(not reported)');
  if (!/^[0-9a-f]{64}$/.test(chain.allocation?.color ?? '')) out.push({ field: 'allocation.color', expected: '32-byte hex', actual: String(chain.allocation?.color) });
  return out;
}
