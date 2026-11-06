import { Lock } from 'lucide-react';
import type { Milestone, ReviewerAssignment } from '@/types/domain';
import type { CampaignOnChainState, MilestoneOnChain } from '@/lib/chain/types';
import { Status } from '@/components/ui/status';
import { MILESTONE_STATUS } from '@/lib/ui/labels';
import { formatAmount, percent, shortHex, TUSD_SYMBOL } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';

/** Three milestones: off-chain description merged with on-chain status, funding and votes. */
export function MilestoneList({
  milestones,
  reviewers,
  state,
}: {
  milestones: Milestone[];
  reviewers: ReviewerAssignment[];
  state: CampaignOnChainState;
}) {
  const sorted = [...milestones].sort((a, b) => a.position - b.position);
  return (
    <ol className="divide-y divide-line border-y border-line">
      {sorted.map((m) => {
        const chain = state.milestones[m.position];
        return chain ? <MilestoneRow key={m.id} milestone={m} chain={chain} state={state} reviewers={reviewers} /> : null;
      })}
    </ol>
  );
}

function MilestoneRow({
  milestone,
  chain,
  state,
  reviewers,
}: {
  milestone: Milestone;
  chain: MilestoneOnChain;
  state: CampaignOnChainState;
  reviewers: ReviewerAssignment[];
}) {
  const s = MILESTONE_STATUS[chain.status];
  const prev = milestone.position > 0 ? state.milestones[milestone.position - 1] : null;
  const waitingOnPrevious = chain.status === 'LOCKED' && prev && prev.status !== 'APPROVED' && prev.status !== 'RELEASED';
  const roundVotes = state.votes.filter((v) => v.milestone === milestone.position && v.round === chain.evidenceRound);
  const showVotes = chain.evidenceRound > 0 && chain.status !== 'LOCKED';

  return (
    <li className="grid grid-cols-[2rem_1fr] gap-3 py-6 sm:grid-cols-[2.5rem_1fr] sm:gap-4">
      <span
        aria-hidden
        className={cn(
          'flex size-8 items-center justify-center rounded-full border text-sm font-semibold tabular-nums',
          chain.status === 'RELEASED' || chain.status === 'APPROVED'
            ? 'border-accent bg-accent text-on-accent'
            : 'border-line-strong text-ink-2',
        )}
      >
        {milestone.position + 1}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-md font-semibold text-ink">
            <span className="sr-only">Milestone {milestone.position + 1}: </span>
            {milestone.title}
          </h3>
          <Status tone={s.tone}>{s.label}</Status>
        </div>
        <p className="mt-1.5 max-w-prose text-base text-ink-2">{milestone.description}</p>

        <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-2">Funded</dt>
            <dd className="mt-0.5 tabular-nums text-ink">
              <span className="text-base font-medium">{formatAmount(chain.raised)}</span> / {formatAmount(chain.allocation)} {TUSD_SYMBOL}
            </dd>
            <div className="mt-1.5 h-1 w-full max-w-40 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <div className="h-full bg-accent" style={{ width: `${percent(chain.raised, chain.allocation)}%` }} />
            </div>
          </div>
          <div>
            <dt className="text-ink-2">Paid to</dt>
            <dd className="mt-0.5 text-base text-ink">{milestone.beneficiaryLabel}</dd>
          </div>
          <div>
            <dt className="text-ink-2">Reviewer approvals</dt>
            <dd className="mt-0.5 text-base tabular-nums text-ink">
              {showVotes ? (
                <>
                  {chain.approvals} of 2 needed
                  {chain.rejections > 0 ? <span className="text-ink-2"> · {chain.rejections} against</span> : null}
                </>
              ) : (
                <span className="text-ink-2">No evidence yet</span>
              )}
            </dd>
          </div>
        </dl>

        {showVotes ? (
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label="Reviewer votes this round">
            {[0, 1, 2].map((slot) => {
              const v = roundVotes.find((x) => x.slot === slot);
              const name = reviewers.find((r) => r.slot === slot)?.reviewerName ?? `Reviewer ${slot + 1}`;
              return (
                <li key={slot} className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className={cn('size-2 rounded-full', v ? (v.approve ? 'bg-accent' : 'bg-danger') : 'border border-line-strong')}
                  />
                  <span className="text-ink">{name}</span>
                  <span className="text-ink-2">{v ? (v.approve ? 'approved' : 'rejected') : 'not voted'}</span>
                </li>
              );
            })}
          </ul>
        ) : null}

        {chain.evidenceHash ? (
          <p className="mt-3 text-sm text-ink-2">
            Evidence hash on chain <code className="font-mono text-ink">{shortHex(chain.evidenceHash, 10, 6)}</code>
            {chain.evidenceRound > 1 ? ` · round ${chain.evidenceRound}` : ''}
          </p>
        ) : null}

        {waitingOnPrevious ? (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-2">
            <Lock className="size-3.5" aria-hidden /> Opens after milestone {milestone.position} is approved.
          </p>
        ) : null}

        {milestone.evidenceRequirements.length ? (
          <details className="group mt-4 text-sm">
            <summary className="cursor-pointer list-none text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span className="underline decoration-line-strong underline-offset-4">Evidence required to release</span>
              <span className="ml-1 text-ink-3">({milestone.evidenceRequirements.length})</span>
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-base text-ink-2">
              {milestone.evidenceRequirements.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}
