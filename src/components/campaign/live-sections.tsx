'use client';

// Client "slots" for the campaign page. They share one chain read via CampaignChainProvider.
import type { EvidenceRecord, Milestone, ReviewerAssignment } from '@/types/domain';
import { useCampaignChain, WithChain, ChainLoading } from '@/components/chain/campaign-chain';
import { FundingSummary } from './funding-summary';
import { MilestoneList } from './milestone-list';
import { EvidenceTimeline } from './evidence-timeline';
import { ContributionPanel } from './contribution-panel';
import { Skeleton } from '@/components/ui/skeleton';
import { ExpireAction } from '@/components/chain/expire-action';
import { PrivacyPoints } from './privacy-explainer';
import { isAcceptingContributions } from '@/lib/ui/chain-state';

export function FundingSlot({ verifyHref, campaignId }: { verifyHref: string; campaignId?: string }) {
  return (
    <WithChain>
      {(state, refresh) => (
        <>
          <FundingSummary state={state} verifyHref={verifyHref} />
          <ExpireAction state={state} campaignId={campaignId} onDone={refresh} />
        </>
      )}
    </WithChain>
  );
}

export function MilestonesSlot({ milestones, reviewers }: { milestones: Milestone[]; reviewers: ReviewerAssignment[] }) {
  return (
    <WithChain fallback={<MilestonesSkeleton />}>
      {(state) => <MilestoneList milestones={milestones} reviewers={reviewers} state={state} />}
    </WithChain>
  );
}

export function EvidenceSlot({ evidence, milestones }: { evidence: EvidenceRecord[]; milestones: Milestone[] }) {
  const r = useCampaignChain();
  return <EvidenceTimeline evidence={evidence} milestones={milestones} state={r.status === 'ready' ? r.state : null} />;
}

export function ContributeSlot({
  campaignId,
  campaignSlug,
  address,
  milestones,
}: {
  campaignId: string;
  campaignSlug: string;
  address: string;
  milestones: Milestone[];
}) {
  return (
    <WithChain fallback={<ChainLoading lines={4} />}>
      {(state, refresh) => (
        <ContributionPanel campaignId={campaignId} campaignSlug={campaignSlug} address={address} milestones={milestones} state={state} onChanged={refresh} />
      )}
    </WithChain>
  );
}

function MilestonesSkeleton() {
  return (
    <div className="divide-y divide-line border-y border-line" role="status" aria-label="Reading the chain">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-4 py-6">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Privacy summary for the sidebar, only when the contribution form (which already shows it) is not open. */
export function SidebarPrivacy({ contributeShown }: { contributeShown: boolean }) {
  const r = useCampaignChain();
  if (contributeShown && r.status === 'ready' && isAcceptingContributions(r.state)) return null;
  return (
    <section aria-labelledby="privacy-side">
      <h2 id="privacy-side" className="mb-3 text-base font-semibold text-ink">What stays private</h2>
      <PrivacyPoints compact />
    </section>
  );
}
