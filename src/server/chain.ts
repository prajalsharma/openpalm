// Server-side chain reads. The only source of on-chain truth for routes is
// readCampaignState() from Agent 1 (indexer → decoded CampaignEscrow state).
import { stateToJson } from '@/lib/midnight/state';
import type { CampaignOnChainState, ChainError, DeployCampaignParams, Result } from '@/lib/chain/types';
import { HttpError } from './http';

export async function readOnChainState(address: string): Promise<Result<CampaignOnChainState>> {
  try {
    const mod = await import('@/lib/midnight/server/read-state');
    return await mod.readCampaignState(address);
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 300) : 'unknown';
    return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'Could not read the chain right now.', detail } };
  }
}

export function chainErrorToHttp(err: ChainError): HttpError {
  switch (err.code) {
    case 'NOT_FOUND':
      return new HttpError(404, 'NOT_FOUND', err.message || 'No contract found at that address.');
    case 'INDEXER_UNAVAILABLE':
    case 'TIMEOUT':
      return new HttpError(503, 'CHAIN_UNAVAILABLE', err.message || 'The chain indexer is unavailable. Try again shortly.');
    default:
      return new HttpError(502, 'CHAIN_UNAVAILABLE', err.message || 'Could not read the contract state.');
  }
}

export async function readOnChainStateOrThrow(address: string): Promise<CampaignOnChainState> {
  const r = await readOnChainState(address);
  if (!r.ok) throw chainErrorToHttp(r.error);
  return r.value;
}

/** JSON-safe projection: bigints → decimal strings. */
/** Canonical "bigints as decimal strings" form; the browser adapter parses it with stateFromJson. */
export function serializeState(s: CampaignOnChainState) {
  return stateToJson(s);
}

export function serializeDeployParams(p: DeployCampaignParams) {
  return {
    ...p,
    fundingTarget: p.fundingTarget.toString(),
    allocations: p.allocations.map((a) => a.toString()) as [string, string, string],
  };
}

export interface DeploymentMismatch {
  field: string;
  expected: string;
  actual: string;
}

/**
 * Compare what the server expects (DB → DeployCampaignParams) with what the
 * contract at the address actually committed. Empty array = exact match.
 * Checks campaignId, metadataCommitment, tokenColor (= configured tUSD), fundingTarget,
 * deadline, reviewDeadline, the three
 * allocations and every role key (organizer, admin, 3 reviewers, 3 beneficiaries).
 */
export function compareDeployment(expected: DeployCampaignParams, state: CampaignOnChainState): DeploymentMismatch[] {
  const out: DeploymentMismatch[] = [];
  const eq = (field: string, e: string | number | bigint, a: string | number | bigint) => {
    const es = String(e).toLowerCase();
    const as = String(a).toLowerCase();
    if (es !== as) out.push({ field, expected: es, actual: as });
  };
  eq('campaignId', expected.campaignId, state.campaignId);
  eq('metadataCommitment', expected.metadataCommitment, state.metadataCommitment);
  eq('tokenColor', expected.tokenColor, state.tokenColor);
  eq('fundingTarget', expected.fundingTarget, state.fundingTarget);
  eq('deadline', expected.deadline, state.deadline);
  eq('reviewDeadline', expected.reviewDeadline, state.reviewDeadline);
  eq('organizerKey', expected.organizerKey, state.organizerKey);
  eq('adminKey', expected.adminKey, state.adminKey);
  for (let i = 0; i < 3; i++) {
    eq(`reviewerKeys[${i}]`, expected.reviewerKeys[i]!, state.reviewerKeys[i] ?? '');
    const m = state.milestones[i];
    eq(`allocations[${i}]`, expected.allocations[i]!, m ? m.allocation : '');
    eq(`beneficiaryKeys[${i}]`, expected.beneficiaryKeys[i]!, m ? m.beneficiaryKey : '');
  }
  return out;
}
