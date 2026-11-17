// PURE mapping from the compiled OpenPalmRegistry `ledger()` output to
// campaign terms and per-campaign chain state. No I/O; unit-tested against
// simulator ledgers (tests/contract/read-registry.test.ts).
import type { Hex, NetworkId } from '@/lib/chain/types';
import type { CampaignTerms } from '@/types/offers';
import { toHex } from '../encoding';
import {
  PUBLICATION_SUBJECT,
  allocationColorFor,
  registryPure,
  subjectKeyOf,
  type RegistryLedger,
} from './registry-contract';
import { fromHex, normalizeHex } from '../encoding';

export type RegistryCampaignStatus = 'OPEN' | 'LOCKED' | 'EXPIRED';
export type AttestationStatusName = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type AttestationSubject = 'publication' | 0 | 1 | 2;

const CAMPAIGN_STATUS: readonly RegistryCampaignStatus[] = ['OPEN', 'LOCKED', 'EXPIRED'];
const ATTEST_STATUS: readonly AttestationStatusName[] = ['NONE', 'PENDING', 'APPROVED', 'REJECTED'];

/** Terms as stored on chain, plus the on-chain-only fields CampaignTerms lacks. */
export interface RegistryCampaignTerms extends CampaignTerms {
  feeBps: bigint;
  requirePublicationApproval: boolean;
  maxAllocation: bigint;
  organizerKey: Hex;
  adminKey: Hex;
  reviewerKeys: [Hex, Hex, Hex];
}

/** One reviewer vote as the ledger records it. No tx reference exists in public state. */
export interface RegistryVote {
  subject: AttestationSubject;
  round: number;
  slot: 0 | 1 | 2;
  approve: boolean;
}

export interface SubjectAttestation {
  subject: AttestationSubject;
  status: AttestationStatusName;
  round: number;
  approvals: number;
  rejections: number;
  evidenceHash: Hex | null;
}

export interface RegistryCampaignChainState {
  campaignId: Hex;
  registryAddress: Hex;
  network: NetworkId;
  status: RegistryCampaignStatus;
  locked: boolean;
  expired: boolean;
  suspended: boolean;
  /** Allocation units issued, net of cancels. */
  sold: bigint;
  /** Funding units received, net of refunds. Not reduced by withdraw. */
  received: bigint;
  /** Aliases for the offer-indexer seam (src/lib/offer-indexer/seams.ts CampaignChainState). */
  settledFunding: bigint;
  settledAllocation: bigint;
  vaultValue: bigint;
  settleCount: number;
  cancelCount: number;
  feeBps: bigint;
  feeTaken: bigint;
  withdrawn: bigint;
  subjects: SubjectAttestation[]; // publication first, then milestones 0..2
  votes: RegistryVote[];
  evidenceHashes: { publication: Hex | null; milestones: [Hex | null, Hex | null, Hex | null] };
  /**
   * Seam field (ReviewerAttestation[]). ReviewerAttestation requires a TxRef,
   * which public state does not carry, so this stays EMPTY rather than holding
   * fabricated tx references; use `votes`. See report: Requests for lead.
   */
  attestations: [];
  observedAtBlock: number | null;
}

export interface RegistryMeta {
  registryAddress: Hex;
  network: NetworkId;
  observedAtBlock: number | null;
}

export class CampaignNotRegistered extends Error {
  constructor(id: Hex) {
    super(`Campaign ${id} is not registered on this registry.`);
    this.name = 'CampaignNotRegistered';
  }
}

function enumName<T>(names: readonly T[], v: number, what: string): T {
  const n = names[v];
  if (n === undefined) throw new Error(`Unknown ${what} value ${v}`);
  return n;
}

const lookupOr = <K, V>(m: { member(k: K): boolean; lookup(k: K): V }, k: K, d: V): V => (m.member(k) ? m.lookup(k) : d);

const subjectName = (s: bigint): AttestationSubject =>
  s === BigInt(PUBLICATION_SUBJECT) ? 'publication' : (Number(s) as 0 | 1 | 2);

/** Default display symbol when the app has none: OP-<first 6 hex of the id>. */
export const defaultAllocationSymbol = (campaignId: Hex): string => `OP-${normalizeHex(campaignId).slice(0, 6).toUpperCase()}`;

export function mapRegistryTerms(
  l: RegistryLedger,
  campaignId: Hex,
  meta: Omit<RegistryMeta, 'observedAtBlock'>,
  opts: { symbol?: string } = {},
): RegistryCampaignTerms {
  const cid = normalizeHex(campaignId);
  const id = fromHex(cid);
  if (!l.registered.member(id)) throw new CampaignNotRegistered(cid);
  const registry = normalizeHex(meta.registryAddress);
  const maxAllocation = l.maxAllocation.lookup(id);
  const reviewers = l.reviewerKeys.lookup(id).map(toHex);
  return {
    campaignId: cid,
    registryAddress: registry,
    network: meta.network,
    fundingColor: toHex(l.fundingColor.lookup(id)),
    allocation: {
      campaignId: cid,
      color: allocationColorFor(registry, cid),
      symbol: opts.symbol ?? defaultAllocationSymbol(cid),
      decimals: 0,
      maxSupply: maxAllocation,
    },
    priceNumerator: l.priceNum.lookup(id),
    priceDenominator: l.priceDen.lookup(id),
    targetFunding: l.targetFunding.lookup(id),
    minPledge: l.minPledge.lookup(id),
    maxPledge: l.maxPledge.lookup(id),
    selfServeThreshold: l.selfServeThreshold.lookup(id),
    deadline: Number(l.deadline.lookup(id)),
    metadataCommitment: toHex(l.metadataCommitment.lookup(id)),
    feeBps: lookupOr(l.feeBps, id, 0n),
    requirePublicationApproval: l.requirePublicationApproval.lookup(id),
    maxAllocation,
    organizerKey: toHex(l.organizerKey.lookup(id)),
    adminKey: toHex(l.campaignAdminKey.lookup(id)),
    reviewerKeys: [reviewers[0]!, reviewers[1]!, reviewers[2]!],
  };
}

export function mapRegistryChainState(l: RegistryLedger, campaignId: Hex, meta: RegistryMeta): RegistryCampaignChainState {
  const cid = normalizeHex(campaignId);
  const id = fromHex(cid);
  if (!l.registered.member(id)) throw new CampaignNotRegistered(cid);

  const subjects: SubjectAttestation[] = [PUBLICATION_SUBJECT, 0, 1, 2].map((s) => {
    const k = subjectKeyOf(cid, s);
    return {
      subject: subjectName(BigInt(s)),
      status: enumName(ATTEST_STATUS, Number(lookupOr(l.attestStatus, k, 0)), 'attestation status'),
      round: Number(lookupOr(l.evidenceRound, k, 0n)),
      approvals: Number(lookupOr(l.approvalCount, k, 0n)),
      rejections: Number(lookupOr(l.rejectionCount, k, 0n)),
      evidenceHash: l.evidenceHash.member(k) ? toHex(l.evidenceHash.lookup(k)) : null,
    };
  });

  // Votes are keyed by voteKey(id, subject, round, slot); the Vote struct does
  // not carry the campaign, so re-derive the key to keep only this campaign's.
  const votes: RegistryVote[] = [];
  for (const [key, v] of l.votes) {
    const expect = registryPure.voteKey(id, v.subject, v.round, v.slot);
    if (toHex(expect) !== toHex(key)) continue;
    votes.push({ subject: subjectName(v.subject), round: Number(v.round), slot: Number(v.slot) as 0 | 1 | 2, approve: v.approve });
  }
  const order = (s: AttestationSubject) => (s === 'publication' ? -1 : s);
  votes.sort((a, b) => order(a.subject) - order(b.subject) || a.round - b.round || a.slot - b.slot);

  const status = enumName(CAMPAIGN_STATUS, Number(l.status.lookup(id)), 'campaign status');
  const sold = l.sold.lookup(id);
  const received = l.received.lookup(id);
  const byName = (n: AttestationSubject) => subjects.find((s) => s.subject === n)!.evidenceHash;
  return {
    campaignId: cid,
    registryAddress: normalizeHex(meta.registryAddress),
    network: meta.network,
    status,
    locked: status === 'LOCKED',
    expired: status === 'EXPIRED',
    suspended: l.suspended.member(id),
    sold,
    received,
    settledFunding: received,
    settledAllocation: sold,
    vaultValue: l.vault.member(id) ? l.vault.lookup(id).value : 0n,
    settleCount: Number(l.settleCount.lookup(id)),
    cancelCount: Number(l.cancelCount.lookup(id)),
    feeBps: lookupOr(l.feeBps, id, 0n),
    feeTaken: lookupOr(l.feeTaken, id, 0n),
    withdrawn: lookupOr(l.withdrawn, id, 0n),
    subjects,
    votes,
    evidenceHashes: { publication: byName('publication'), milestones: [byName(0), byName(1), byName(2)] },
    attestations: [],
    observedAtBlock: meta.observedAtBlock,
  };
}

/** Platform fee vault per funding colour (registry-wide). */
export function mapFeeVaults(l: RegistryLedger): { color: Hex; vaultValue: bigint; collected: bigint }[] {
  const out: { color: Hex; vaultValue: bigint; collected: bigint }[] = [];
  for (const [color, collected] of l.feesCollected) {
    out.push({ color: toHex(color), collected, vaultValue: l.feeVault.member(color) ? l.feeVault.lookup(color).value : 0n });
  }
  return out;
}
