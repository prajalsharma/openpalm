// FROZEN SHARED TYPES — owned by the lead (Agent 0). Offer File domain model.
// Amounts are bigint in memory and decimal strings over JSON. Hex = lowercase, no 0x.
import type { Hex, NetworkId, TxRef } from '@/lib/chain/types';

export type AssetKind = 'SHIELDED' | 'UNSHIELDED';

/** A token the registry can mint for a campaign. Colour is known before mint. */
export interface AllocationAsset {
  campaignId: Hex;
  /** rawTokenType(campaignDomain(campaignId), registryAddress) */
  color: Hex;
  symbol: string; // e.g. "OP-CLINIC"
  decimals: 0;
  maxSupply: bigint;
}

export interface CampaignTerms {
  campaignId: Hex;
  registryAddress: Hex;
  network: NetworkId;
  fundingColor: Hex; // tUSD
  allocation: AllocationAsset;
  /** price: fundingBaseUnits per 1 allocation unit */
  priceNumerator: bigint;
  priceDenominator: bigint;
  targetFunding: bigint; // lock point
  minPledge: bigint;
  maxPledge: bigint;
  /** below this (in funding units) only the operator may settle */
  selfServeThreshold: bigint;
  deadline: number; // unix seconds
  metadataCommitment: Hex;
  /** platform fee in basis points (max 500), taken at withdraw, never at settle */
  feeBps?: bigint;
  /** settle refused until 2-of-3 reviewers approve publication */
  requirePublicationApproval?: boolean;
}

export interface OfferLeg {
  token: Hex; // raw token type
  amount: bigint;
  type: AssetKind;
}

export interface OfferBackingInput {
  nullifier: Hex;
  type: AssetKind;
  /** Merkle root the proof cites (shielded) */
  root?: Hex;
}

export type OfferStatus =
  | 'RECEIVED'
  | 'DECODING'
  | 'VERIFYING'
  | 'ROOT_PENDING'
  | 'LIVE'
  | 'SETTLEMENT_PENDING'
  | 'SETTLED'
  | 'CONSUMED' // backing input spent by some other transaction
  | 'EXPIRED'
  | 'INVALID'
  | 'REJECTED';

export interface OfferLiveness {
  status: OfferStatus;
  checkedAtBlock: number | null;
  checkedAt: string;
  spentNullifier?: Hex;
  spendingTxHash?: Hex;
  /** computed from root recency / global_ttl; null if unknown */
  expiresAt: string | null;
  reason?: string;
}

/** What the indexer derives from the transaction itself. Maker metadata never overrides it. */
export interface DecodedOffer {
  offerId: Hex; // sha256(raw tx bytes)
  rawBytes: Uint8Array;
  bech32: string; // swapoffer1…
  network: NetworkId;
  gives: OfferLeg[];
  wants: OfferLeg[];
  inputs: OfferBackingInput[];
  outputCommitments: Hex[];
  segment: 0;
  sizeBytes: number;
}

export interface OfferFile {
  offerId: Hex;
  bech32: string;
  campaignId: Hex | null; // derived: wants[].token == campaign allocation colour
  gives: OfferLeg[];
  wants: OfferLeg[];
  inputs: OfferBackingInput[];
  firstSeenAt: string;
  lastVerifiedAt: string;
  liveness: OfferLiveness;
  /** other LIVE offers sharing any input nullifier (same backing coin) */
  overlappingOfferIds: Hex[];
}

export interface CampaignPledgeSummary {
  campaignId: Hex;
  grossPledged: bigint; // Σ gives of all non-dead offers targeting this campaign
  uniqueBacking: bigint; // Σ over distinct nullifier sets within this campaign
  overlapping: bigint; // part of uniqueBacking whose nullifiers also appear in other campaigns' live offers
  settled: bigint; // from chain (registry state)
  liveOfferCount: number;
  settledOfferCount: number;
  consumedOfferCount: number;
  expiredOfferCount: number;
  targetFunding: bigint;
  lockedOnChain: boolean;
}

export interface SettlementRequest {
  campaignId: Hex;
  requestedBy: string; // profile id
  offerIds: Hex[]; // candidate set; engine re-validates each
  maxOffersPerTx: number;
}

export type SettlementBatchStatus = 'PLANNED' | 'PROVING' | 'SUBMITTED' | 'CONFIRMED' | 'FAILED' | 'ABANDONED';

export interface SettlementBatch {
  id: string;
  campaignId: Hex;
  batchNumber: number;
  offerIds: Hex[];
  totalFunding: bigint;
  totalAllocation: bigint;
  status: SettlementBatchStatus;
  tx: TxRef | null;
  error?: string;
  createdAt: string;
}

export interface ReviewerAttestation {
  campaignId: Hex;
  subject: 'publication' | 0 | 1 | 2; // milestone index
  round: number;
  slot: 0 | 1 | 2;
  approve: boolean;
  /** The chain records votes, not which tx cast them; null unless the indexer matched it. */
  tx: TxRef | null;
}

/** Device-local pledge receipt. Contains nothing that lets anyone else spend. */
export interface PledgeReceipt {
  offerId: Hex;
  campaignId: Hex;
  campaignSlug: string;
  network: NetworkId;
  give: OfferLeg;
  want: OfferLeg;
  inputNullifiers: Hex[];
  bech32: string;
  createdAt: string;
  publishedAt: string | null;
}
