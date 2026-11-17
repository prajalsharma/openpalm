// POST /v1/offers pipeline.
//
//   bech32 → bytes → offerId → dedupe (same id = idempotent 200)
//   → decode (codec) → campaign association ONLY via wants[].token == a
//   registered campaign's allocation_color → validate against the campaign's
//   terms → store row + inputs (RECEIVED) → first evaluation (liveness) →
//   status with reason.
//
// Every write is idempotent: a crash between insert and evaluation leaves a
// RECEIVED row that the monitor re-evaluates on its next pass.
import type { Hex } from '@/lib/chain/types';
import type { OfferPublisher } from '@/lib/da';
import { OFFER_NAMESPACE_ID } from '@/lib/da/namespace';
import { OfferDecodeError, expectedNetwork, getOfferCodec, proofVerificationEnabled, type DecodedOfferDetails, type OfferCodec } from './codec';
import type { LivenessSource } from './liveness';
import { evaluateOffer, type EvaluationContext } from './monitor';
import { decide, type OfferEvidence } from './state-machine';
import { type LegJson, type OfferInputRow, type OfferRow, type OfferStore } from './store';
import { matchCampaign, termsFromRow, validateOfferAgainstTerms, type CampaignTermsRow } from './terms';

export interface IngestDeps {
  store: OfferStore;
  live: LivenessSource;
  codec?: OfferCodec;
  publisher?: OfferPublisher;
  now?: () => number;
}

export interface IngestResult {
  offerId: Hex;
  created: boolean;
  status: OfferRow['status'];
  statusReason: string | null;
  campaignId: string | null;
}

export class IngestError extends Error {
  constructor(
    readonly code: 'INVALID_OFFER' | 'PAYLOAD_TOO_LARGE',
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'IngestError';
  }
}

export const legsToJson = (legs: { token: string; amount: bigint; type: 'SHIELDED' | 'UNSHIELDED' }[]): LegJson[] =>
  legs.map((l) => ({ token: l.token, amount: l.amount.toString(), type: l.type }));

/**
 * Association + terms. Pure. Returns the campaign (or null) and the evidence
 * bits that depend only on the decoded bytes and the registered campaigns.
 */
export function classifyOffer(
  decoded: DecodedOfferDetails,
  campaigns: readonly CampaignTermsRow[],
  now: number,
): { campaign: CampaignTermsRow | null; campaignMatched: boolean; termsValid: boolean; reason: string | null; twoSided: boolean } {
  const twoSided = decoded.gives.length > 0 && decoded.wants.length > 0;
  const campaign = matchCampaign(decoded.wants, campaigns);
  if (!campaign) return { campaign: null, campaignMatched: false, termsValid: false, reason: 'no_registered_campaign_for_wanted_token', twoSided };
  const terms = termsFromRow(campaign);
  if (!terms) return { campaign, campaignMatched: false, termsValid: false, reason: 'campaign_not_registered', twoSided };
  const check = validateOfferAgainstTerms(decoded, terms, { campaignAppStatus: campaign.app_status, now });
  if (!check.ok) return { campaign, campaignMatched: true, termsValid: false, reason: `${check.reason}: ${check.detail}`, twoSided };
  return { campaign, campaignMatched: true, termsValid: true, reason: null, twoSided };
}

export async function ingestOffer(input: string, deps: IngestDeps): Promise<IngestResult> {
  const codec = deps.codec ?? getOfferCodec();
  const now = deps.now ?? Date.now;
  const text = input.trim();
  if (!/^swapoffer1[02-9ac-hj-np-z]+$/i.test(text)) {
    throw new IngestError('INVALID_OFFER', 'offer must be a bech32m swapoffer1… string');
  }
  const bech32 = text.toLowerCase();

  // Decode first: an undecodable blob is rejected with 422 and never stored.
  let decoded: DecodedOfferDetails;
  try {
    decoded = await codec.decodeOffer(bech32);
  } catch (e) {
    if (e instanceof OfferDecodeError) {
      if (e.code === 'TOO_LARGE') throw new IngestError('PAYLOAD_TOO_LARGE', 'offer is larger than the 64 KB limit');
      throw new IngestError('INVALID_OFFER', 'That is not a valid Midnight offer file.', `${e.code}: ${e.message}`);
    }
    throw e;
  }

  const existing = await deps.store.getOffer(decoded.offerId);
  if (existing) {
    return { offerId: existing.offer_id, created: false, status: existing.status, statusReason: existing.status_reason, campaignId: existing.campaign_id };
  }

  // Cryptographic check: a header that SAYS "proof" is not enough — forged or
  // mock proofs are rejected here, before the offer can ever be LIVE.
  let proofOk = decoded.proofPresent;
  let proofReason: string | null = decoded.proofPresent ? null : 'unproven';
  if (decoded.proofPresent && proofVerificationEnabled()) {
    const v = codec.verifyProofs ? await codec.verifyProofs(decoded.rawBytes, new Date(now())) : { ok: false as const, reason: 'codec cannot verify proofs' };
    if (!v.ok) {
      proofOk = false;
      proofReason = `proof_invalid: ${v.reason}`.slice(0, 300);
    }
  }
  const network = expectedNetwork();
  const campaigns = await deps.store.registeredCampaigns();
  const cls = classifyOffer(decoded, campaigns, now());
  const wrongNetwork = decoded.network !== network;

  const inputs: OfferInputRow[] = decoded.inputs.map((i) => ({
    offer_id: decoded.offerId,
    nullifier: i.nullifier,
    input_type: i.type,
    root_hex: i.root ?? null,
    liveness_status: 'unknown',
    spent_tx_hash: null,
    checked_at_block: null,
    checked_at: null,
  }));

  let daRef: string | null = null;
  if (deps.publisher && deps.publisher.name !== 'none') {
    try {
      daRef = (await deps.publisher.publish(decoded.rawBytes)).ref;
    } catch (e) {
      // DA is a mirror, never the source of truth: log and continue.
      console.error('[offers] DA publish failed', e instanceof Error ? e.message.slice(0, 200) : 'error');
    }
  }

  const nowIso = new Date(now()).toISOString();
  const row = {
    offer_id: decoded.offerId,
    campaign_id: cls.campaign?.id ?? null,
    canonical_tx_sha256: decoded.offerId,
    raw_bytes: decoded.rawBytes,
    offer_bech32: decoded.bech32.toLowerCase(),
    network: decoded.network,
    gives: legsToJson(decoded.gives),
    wants: legsToJson(decoded.wants),
    size_bytes: decoded.sizeBytes,
    namespace: OFFER_NAMESPACE_ID,
    da_ref: daRef,
    status: 'RECEIVED' as const,
    status_reason: null,
    proof_present: proofOk,
    root_hex: decoded.inputs.find((i) => i.root)?.root ?? null,
    intent_ttl: decoded.intentTtl,
    first_seen_at: nowIso,
    last_verified_at: nowIso,
    checked_at_block: null,
    expires_at: null,
    settled_tx_hash: null,
    settlement_batch_id: null,
  };
  const created = await deps.store.insertOffer(row, inputs);
  if (!created) {
    const again = await deps.store.getOffer(decoded.offerId);
    if (again) return { offerId: again.offer_id, created: false, status: again.status, statusReason: again.status_reason, campaignId: again.campaign_id };
  }

  // First evaluation. Structural rejections do not need the chain.
  const structural: Partial<OfferEvidence> = {
    decodeOk: true,
    twoSided: cls.twoSided && decoded.inputs.length > 0,
    proofPresent: proofOk && !decoded.hasContractActions,
    campaignMatched: cls.campaignMatched && !wrongNetwork,
    termsValid: cls.termsValid && !wrongNetwork,
  };
  const ctx: EvaluationContext = { store: deps.store, live: deps.live, now: now() };
  const stored: OfferRow = { ...row, raw_bytes: undefined, created_at: nowIso, updated_at: nowIso } as unknown as OfferRow;
  let reasonOverride: string | null = null;
  if (decoded.hasContractActions) reasonOverride = 'contract_actions_not_allowed';
  else if (!proofOk) reasonOverride = proofReason;
  else if (decoded.inputs.length === 0) reasonOverride = 'no_input';
  else if (wrongNetwork) reasonOverride = `wrong_network: offer is for ${decoded.network}, this service runs ${network}`;
  else if (cls.reason) reasonOverride = cls.reason;

  const result = await evaluateOffer(stored, inputs, ctx, structural, reasonOverride);
  return { offerId: decoded.offerId, created: true, status: result.status, statusReason: result.reason, campaignId: cls.campaign?.id ?? null };
}

/** Exposed for tests: decision for purely structural evidence (no chain). */
export function structuralDecision(ev: OfferEvidence) {
  return decide('RECEIVED', ev);
}
