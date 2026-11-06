import Link from 'next/link';
import type { CampaignOnChainState } from '@/lib/chain/types';
import { ProgressBar } from '@/components/ui/progress';
import { Status } from '@/components/ui/status';
import { CAMPAIGN_STATUS } from '@/lib/ui/labels';
import { deadlineLabel, formatAmount, formatDate, percent, TUSD_SYMBOL } from '@/lib/ui/format';

/** Funding figures, all from chain state. */
export function FundingSummary({ state, verifyHref }: { state: CampaignOnChainState; verifyHref?: string }) {
  const pct = percent(state.totalRaised, state.fundingTarget);
  const s = CAMPAIGN_STATUS[state.status];
  return (
    <div>
      <Status tone={s.tone}>{s.label}</Status>
      <p className="mt-3 tabular-nums">
        <span className="text-2xl font-semibold text-ink">{formatAmount(state.totalRaised)}</span>
        <span className="ml-1.5 text-md text-ink-2">{TUSD_SYMBOL} raised</span>
      </p>
      <p className="mt-1 text-base tabular-nums text-ink-2">of {formatAmount(state.fundingTarget)} {TUSD_SYMBOL} target</p>
      <ProgressBar className="mt-4" value={pct} label="Share of target raised" />
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-ink-2">Contributions</dt>
          <dd className="mt-0.5 text-base font-medium tabular-nums text-ink">{state.contributionCount}</dd>
        </div>
        <div>
          <dt className="text-ink-2">Released</dt>
          <dd className="mt-0.5 text-base font-medium tabular-nums text-ink">{formatAmount(state.releasedTotal)}</dd>
        </div>
        <div>
          <dt className="text-ink-2">{state.status === 'FUNDING' ? 'Deadline' : 'Refunded'}</dt>
          <dd className="mt-0.5 text-base font-medium tabular-nums text-ink" title={formatDate(state.deadline * 1000)}>
            {state.status === 'FUNDING' ? deadlineLabel(state.deadline) : formatAmount(state.refundedTotal)}
          </dd>
        </div>
      </dl>
      {state.reviewDeadline > 0 && (state.status === 'FUNDING' || state.status === 'FUNDED' || state.status === 'IN_PROGRESS') ? (
        <p className="mt-4 text-sm text-ink-2">
          If milestones are not finished by {formatDate(state.reviewDeadline * 1000)}, anyone can unlock the escrow for refunds.
        </p>
      ) : null}
      <p className="mt-4 text-sm text-ink-2">
        Read from the Midnight ledger{state.observedAtBlock !== null ? ` at block ${state.observedAtBlock.toLocaleString('en-US')}` : ''}.
        {verifyHref ? (
          <>
            {' '}
            <Link href={verifyHref} className="font-medium text-accent-ink underline-offset-4 hover:underline">
              Check it yourself
            </Link>
          </>
        ) : null}
      </p>
    </div>
  );
}
