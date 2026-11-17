// Row → API shapes. Lists follow MIP-0006 (offerId always, offerBech32
// omitted to keep pages small); single-offer responses include offerBech32.
// Amounts are decimal strings. Only offer-derived and chain-derived facts.
import type { Hex } from '@/lib/chain/types';
import type { OfferFile, OfferStatus } from '@/types/offers';
import type { OfferInputRow, OfferRow } from './store';

/** MIP-0006 OfferStatus (live | consumed | expired) from our richer status. */
export function mipStatus(s: OfferStatus): 'live' | 'consumed' | 'expired' | undefined {
  if (s === 'LIVE' || s === 'SETTLEMENT_PENDING') return 'live';
  if (s === 'CONSUMED' || s === 'SETTLED') return 'consumed';
  if (s === 'EXPIRED') return 'expired';
  return undefined;
}

export interface OfferJson {
  version: 1;
  offerId: Hex;
  offerBech32?: string;
  namespace: string;
  campaignId: string | null;
  status: OfferStatus;
  statusReason: string | null;
  computed: {
    gives: { token: Hex; amount: string; type: string }[];
    wants: { token: Hex; amount: string; type: string }[];
    inputNullifiers: Hex[];
    firstSeenAt: string;
    expiresAt?: string;
    status?: 'live' | 'consumed' | 'expired';
  };
  liveness: {
    status: OfferStatus;
    checkedAtBlock: number | null;
    checkedAt: string;
    spentNullifier?: Hex;
    spendingTxHash?: Hex;
    expiresAt: string | null;
    reason?: string;
  };
  proofPresent: boolean;
  sizeBytes: number;
  network: string;
  daRef: string | null;
  settledTxHash: Hex | null;
  overlappingOfferIds?: Hex[];
}

export function offerToJson(o: OfferRow, inputs: OfferInputRow[], opts: { includeBech32?: boolean; overlapping?: Hex[] } = {}): OfferJson {
  const spent = inputs.find((i) => i.liveness_status === 'spent');
  const checkedAtBlock = o.checked_at_block === null ? null : Number(o.checked_at_block);
  const ms = mipStatus(o.status);
  const out: OfferJson = {
    version: 1,
    offerId: o.offer_id,
    namespace: o.namespace,
    campaignId: o.campaign_id,
    status: o.status,
    statusReason: o.status_reason,
    computed: {
      gives: o.gives,
      wants: o.wants,
      inputNullifiers: inputs.map((i) => i.nullifier).sort(),
      firstSeenAt: o.first_seen_at,
      ...(o.expires_at ? { expiresAt: o.expires_at } : {}),
      ...(ms ? { status: ms } : {}),
    },
    liveness: {
      status: o.status,
      checkedAtBlock,
      checkedAt: o.last_verified_at,
      ...(spent ? { spentNullifier: spent.nullifier, spendingTxHash: spent.spent_tx_hash ?? undefined } : {}),
      expiresAt: o.expires_at,
      ...(o.status_reason ? { reason: o.status_reason } : {}),
    },
    proofPresent: o.proof_present,
    sizeBytes: o.size_bytes,
    network: o.network,
    daRef: o.da_ref,
    settledTxHash: o.settled_tx_hash,
  };
  if (opts.includeBech32) out.offerBech32 = o.offer_bech32;
  if (opts.overlapping) out.overlappingOfferIds = opts.overlapping;
  return out;
}

/** The frozen OfferFile domain shape (bigints) for in-process consumers. */
export function offerToDomain(o: OfferRow, inputs: OfferInputRow[], overlapping: Hex[]): OfferFile {
  const spent = inputs.find((i) => i.liveness_status === 'spent');
  return {
    offerId: o.offer_id,
    bech32: o.offer_bech32,
    campaignId: o.campaign_id,
    gives: o.gives.map((l) => ({ token: l.token, amount: BigInt(l.amount), type: l.type })),
    wants: o.wants.map((l) => ({ token: l.token, amount: BigInt(l.amount), type: l.type })),
    inputs: inputs.map((i) => ({ nullifier: i.nullifier, type: i.input_type, ...(i.root_hex ? { root: i.root_hex } : {}) })),
    firstSeenAt: o.first_seen_at,
    lastVerifiedAt: o.last_verified_at,
    liveness: {
      status: o.status,
      checkedAtBlock: o.checked_at_block === null ? null : Number(o.checked_at_block),
      checkedAt: o.last_verified_at,
      ...(spent ? { spentNullifier: spent.nullifier, spendingTxHash: spent.spent_tx_hash ?? undefined } : {}),
      expiresAt: o.expires_at,
      ...(o.status_reason ? { reason: o.status_reason } : {}),
    },
    overlappingOfferIds: overlapping,
  };
}
