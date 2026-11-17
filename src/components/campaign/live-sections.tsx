'use client';

// Client slot for the campaign page: evidence status against the (legacy) contract read, when one exists.
import type { EvidenceRecord, Milestone } from '@/types/domain';
import { useCampaignChain } from '@/components/chain/campaign-chain';
import { EvidenceTimeline } from './evidence-timeline';

export function EvidenceSlot({ evidence, milestones }: { evidence: EvidenceRecord[]; milestones: Milestone[] }) {
  const r = useCampaignChain();
  return <EvidenceTimeline evidence={evidence} milestones={milestones} state={r.status === 'ready' ? r.state : null} chainRead={r.status !== 'error'} />;
}
