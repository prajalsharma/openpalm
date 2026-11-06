// Pure mapping from the compiled CampaignEscrow `ledger()` output to the
// frozen CampaignOnChainState. Shared by the server reader and the browser
// adapter; no I/O here.
import type {
  CampaignOnChainState,
  CampaignStatusName,
  EscrowCoin,
  Hex,
  MilestoneOnChain,
  MilestoneStatusName,
  NetworkId,
  SpentCoin,
  VoteOnChain,
} from '@/lib/chain/types';
import type { Ledger } from '../../../contracts/managed/CampaignEscrow/contract/index.js';
import { toHex } from './encoding';

const CAMPAIGN_STATUS: readonly CampaignStatusName[] = [
  'FUNDING',
  'FUNDED',
  'FAILED_REFUNDABLE',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];
const MILESTONE_STATUS: readonly MilestoneStatusName[] = [
  'LOCKED',
  'EVIDENCE_SUBMITTED',
  'APPROVED',
  'REJECTED',
  'RELEASED',
];

export interface StateMeta {
  address: Hex;
  network: NetworkId;
  observedAtBlock: number | null;
}

function enumName<T>(names: readonly T[], v: number, what: string): T {
  const n = names[v];
  if (n === undefined) throw new Error(`Unknown ${what} value ${v}`);
  return n;
}

const lookupOr = <K, V>(m: { member(k: K): boolean; lookup(k: K): V }, k: K, d: V): V => (m.member(k) ? m.lookup(k) : d);

export function mapLedgerToState(l: Ledger, meta: StateMeta): CampaignOnChainState {
  const milestone = (i: 0 | 1 | 2): MilestoneOnChain => {
    const m = BigInt(i);
    return {
      index: i,
      allocation: l.milestoneAllocation.lookup(m),
      raised: lookupOr(l.milestoneRaised, m, 0n),
      status: enumName(MILESTONE_STATUS, Number(lookupOr(l.milestoneStatus, m, 0)), 'milestone status'),
      openCoins: Number(lookupOr(l.milestoneOpenCoins, m, 0n)),
      evidenceHash: l.evidenceHash.member(m) ? toHex(l.evidenceHash.lookup(m)) : null,
      evidenceRound: Number(lookupOr(l.evidenceRound, m, 0n)),
      approvals: Number(lookupOr(l.approvalCount, m, 0n)),
      rejections: Number(lookupOr(l.rejectionCount, m, 0n)),
      beneficiaryKey: toHex(l.milestoneBeneficiary.lookup(m)),
    };
  };

  const votes: VoteOnChain[] = [];
  for (const [, v] of l.votes) {
    votes.push({ milestone: Number(v.milestone), round: Number(v.round), slot: Number(v.slot) as 0 | 1 | 2, approve: v.approve });
  }
  votes.sort((a, b) => a.milestone - b.milestone || a.round - b.round || a.slot - b.slot);

  const pot: EscrowCoin[] = [];
  for (const [key, coin] of l.pot) {
    pot.push({
      nonce: toHex(key),
      value: coin.value,
      milestone: Number(lookupOr(l.coinMilestone, key, 0n)),
      mtIndex: coin.mt_index,
    });
  }
  pot.sort((a, b) => a.milestone - b.milestone || (a.mtIndex < b.mtIndex ? -1 : a.mtIndex > b.mtIndex ? 1 : 0));

  const spent: SpentCoin[] = [];
  for (const [key, released] of l.spentCoins) {
    spent.push({ nonce: toHex(key), outcome: released ? 'released' : 'refunded' });
  }

  const reviewers = l.reviewers.map(toHex);
  if (reviewers.length !== 3) throw new Error('Expected 3 reviewer keys');

  return {
    address: meta.address.toLowerCase().replace(/^0x/, ''),
    network: meta.network,
    campaignId: toHex(l.campaignId),
    metadataCommitment: toHex(l.metadataCommitment),
    tokenColor: toHex(l.tokenColor),
    fundingTarget: l.fundingTarget,
    deadline: Number(l.deadline),
    reviewDeadline: Number(l.reviewDeadline),
    organizerKey: toHex(l.organizer),
    adminKey: toHex(l.platformAdmin),
    reviewerKeys: reviewers as [Hex, Hex, Hex],
    status: enumName(CAMPAIGN_STATUS, Number(l.status), 'campaign status'),
    totalRaised: l.totalRaised,
    releasedTotal: l.releasedTotal,
    refundedTotal: l.refundedTotal,
    contributionCount: Number(l.contributionCount),
    milestones: [milestone(0), milestone(1), milestone(2)],
    votes,
    pot,
    spent,
    observedAtBlock: meta.observedAtBlock,
  };
}

// ───────── JSON transport (API: "bigints as strings") ─────────

/** JSON-safe copy of the state: every bigint becomes a decimal string. */
export function stateToJson(s: CampaignOnChainState): unknown {
  return JSON.parse(JSON.stringify(s, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

const big = (v: unknown, what: string): bigint => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return BigInt(v);
  if (typeof v === 'number' && Number.isSafeInteger(v)) return BigInt(v);
  throw new Error(`Bad ${what}`);
};

/** Inverse of stateToJson (for state fetched from /api/chain/state/[address]). */
export function stateFromJson(j: unknown): CampaignOnChainState {
  const s = j as Record<string, unknown> & {
    milestones: Record<string, unknown>[];
    pot: Record<string, unknown>[];
  };
  if (!s || typeof s !== 'object' || !Array.isArray(s.milestones) || !Array.isArray(s.pot)) {
    throw new Error('Not a campaign state');
  }
  return {
    ...(s as unknown as CampaignOnChainState),
    fundingTarget: big(s.fundingTarget, 'fundingTarget'),
    totalRaised: big(s.totalRaised, 'totalRaised'),
    releasedTotal: big(s.releasedTotal, 'releasedTotal'),
    refundedTotal: big(s.refundedTotal, 'refundedTotal'),
    milestones: s.milestones.map((m) => ({
      ...(m as unknown as MilestoneOnChain),
      allocation: big(m.allocation, 'allocation'),
      raised: big(m.raised, 'raised'),
    })) as CampaignOnChainState['milestones'],
    pot: s.pot.map((c) => ({
      ...(c as unknown as EscrowCoin),
      value: big(c.value, 'value'),
      mtIndex: big(c.mtIndex, 'mtIndex'),
    })),
  };
}
