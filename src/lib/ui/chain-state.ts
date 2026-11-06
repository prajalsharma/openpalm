import type { CampaignOnChainState, EscrowCoin, MilestoneOnChain } from '@/lib/chain/types';
import { toBigInt } from './format';

type Json = Record<string, unknown>;

/** GET /api/chain/state/[address] returns bigints as strings; turn them back into bigints. */
export function parseChainState(raw: unknown): CampaignOnChainState {
  const j = raw as Json;
  const ms = (j.milestones as Json[]).map(
    (m): MilestoneOnChain => ({
      index: Number(m.index) as 0 | 1 | 2,
      allocation: toBigInt(m.allocation as string),
      raised: toBigInt(m.raised as string),
      status: m.status as MilestoneOnChain['status'],
      openCoins: Number(m.openCoins ?? 0),
      evidenceHash: (m.evidenceHash as string | null) ?? null,
      evidenceRound: Number(m.evidenceRound ?? 0),
      approvals: Number(m.approvals ?? 0),
      rejections: Number(m.rejections ?? 0),
      beneficiaryKey: String(m.beneficiaryKey ?? ''),
    }),
  ) as [MilestoneOnChain, MilestoneOnChain, MilestoneOnChain];
  return {
    address: String(j.address),
    network: j.network as CampaignOnChainState['network'],
    campaignId: String(j.campaignId),
    metadataCommitment: String(j.metadataCommitment),
    tokenColor: String(j.tokenColor),
    fundingTarget: toBigInt(j.fundingTarget as string),
    deadline: Number(j.deadline),
    reviewDeadline: Number(j.reviewDeadline ?? 0),
    organizerKey: String(j.organizerKey),
    adminKey: String(j.adminKey),
    reviewerKeys: j.reviewerKeys as [string, string, string],
    status: j.status as CampaignOnChainState['status'],
    totalRaised: toBigInt(j.totalRaised as string),
    releasedTotal: toBigInt(j.releasedTotal as string),
    refundedTotal: toBigInt(j.refundedTotal as string),
    contributionCount: Number(j.contributionCount ?? 0),
    milestones: ms,
    votes: ((j.votes as Json[]) ?? []).map((v) => ({
      milestone: Number(v.milestone),
      round: Number(v.round),
      slot: Number(v.slot) as 0 | 1 | 2,
      approve: Boolean(v.approve),
    })),
    pot: ((j.pot as Json[]) ?? []).map(
      (c): EscrowCoin => ({
        nonce: String(c.nonce),
        value: toBigInt(c.value as string),
        milestone: Number(c.milestone),
        mtIndex: toBigInt(c.mtIndex as string),
      }),
    ),
    spent: ((j.spent as Json[]) ?? []).map((s) => ({
      nonce: String(s.nonce),
      outcome: s.outcome as 'released' | 'refunded',
    })),
    observedAtBlock: j.observedAtBlock === null || j.observedAtBlock === undefined ? null : Number(j.observedAtBlock),
  };
}

/** What a milestone can still accept. */
export function remainingFor(m: MilestoneOnChain): bigint {
  const r = m.allocation - m.raised;
  return r > 0n ? r : 0n;
}

export function isAcceptingContributions(s: CampaignOnChainState, now = Date.now()): boolean {
  return s.status === 'FUNDING' && now < s.deadline * 1000 && s.totalRaised < s.fundingTarget;
}

/** After reviewDeadline anyone can unlock a stalled campaign (approved coins claimable, the rest refundable). */
export function canExpire(s: CampaignOnChainState, now = Date.now()): boolean {
  return (s.status === 'FUNDED' || s.status === 'IN_PROGRESS') && s.reviewDeadline > 0 && now >= s.reviewDeadline * 1000;
}
