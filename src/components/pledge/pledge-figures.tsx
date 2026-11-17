'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { fetchPledgeSummary, type PledgeSummaryView } from '@/lib/ui/offers';
import { PLEDGE_FIGURES } from '@/lib/ui/labels';
import { formatAmount, percent, TUSD_SYMBOL } from '@/lib/ui/format';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Status } from '@/components/ui/status';
import { cn } from '@/lib/ui/cn';
import { useLoaded } from './use-loaded';

/** Campaign progress as four separate figures from CampaignPledgeSummary. Never a single blended "raised" number. */
export function PledgeFigures({ campaignId, verifyHref, boardHref }: { campaignId: string; verifyHref: string; boardHref: string }) {
  const r = useLoaded(() => fetchPledgeSummary(campaignId), campaignId);
  if (r.status === 'loading')
    return (
      <div role="status" aria-label="Loading pledge figures" className="space-y-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-2 w-full" />
        <div className="grid grid-cols-2 gap-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      </div>
    );
  if (r.status === 'failed')
    return (
      <div className="space-y-3">
        <p className="text-md font-semibold text-heading">Pledge figures are not available yet</p>
        <p className="text-sm text-ink-2">{r.reason.message} Nothing is shown until real figures can be read.</p>
        <Button size="sm" variant="ghost" onClick={r.reload}>
          <RefreshCw aria-hidden /> Retry
        </Button>
      </div>
    );
  return <PledgeFiguresView summary={r.value} verifyHref={verifyHref} boardHref={boardHref} />;
}

export function PledgeFiguresView({ summary: s, verifyHref, boardHref }: { summary: PledgeSummaryView; verifyHref?: string; boardHref?: string }) {
  const settledKnown = s.settledSource === 'registry';
  const settledPct = settledKnown ? percent(s.settled, s.targetFunding) : 0;
  const openPct = Math.min(100 - settledPct, percent(s.uniqueBacking, s.targetFunding));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="label">Settled on chain</p>
        {s.lockedOnChain ? <Status tone="verified">Target met, locked</Status> : null}
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
        {settledKnown ? <span className="figure text-[2.5rem] leading-none font-semibold text-heading">{formatAmount(s.settled)}</span> : <span className="text-lg font-semibold text-ink-3">Not readable right now</span>}
        {settledKnown ? <span className="text-base text-ink-2">{TUSD_SYMBOL}</span> : null}
      </p>
      <p className="mt-2 text-sm text-ink-2">
        of <span className="figure font-semibold text-ink">{formatAmount(s.targetFunding)}</span> {TUSD_SYMBOL} target
      </p>
      <div
        className="mt-5 flex h-2 w-full overflow-hidden rounded-full bg-accent-soft"
        role="img"
        aria-label={`${Math.floor(settledPct)}% of the target settled${openPct > 0 ? `, ${Math.floor(openPct)}% more backed by open pledges` : ''}`}
      >
        <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${settledPct}%` }} />
        <div className="h-full bg-sage transition-[width] duration-200" style={{ width: `${openPct}%` }} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-accent" />Settled</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-full bg-sage" />Backed by open pledges</span>
      </p>

      <FigureList summary={s} className="mt-6" />

      <p className="mt-5 text-sm text-ink-3">
        <span className="figure">{s.liveOfferCount}</span> live · <span className="figure">{s.settledOfferCount}</span> settled · <span className="figure">{s.consumedOfferCount}</span> ended
        {s.settledObservedAtBlock !== null ? <> · chain block <span className="figure">{s.settledObservedAtBlock.toLocaleString('en-US')}</span></> : null}
      </p>
      {verifyHref || boardHref ? (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold">
          {verifyHref ? <Link href={verifyHref} className="rounded-sm text-accent-ink underline-offset-4 hover:underline">Check it yourself</Link> : null}
          {boardHref ? <Link href={boardHref} className="rounded-sm text-accent-ink underline-offset-4 hover:underline">See every pledge</Link> : null}
        </p>
      ) : null}
    </div>
  );
}

/** The four figures with their one-line definitions. */
export function FigureList({ summary: s, className, dense }: { summary: PledgeSummaryView; className?: string; dense?: boolean }) {
  const settledKnown = s.settledSource === 'registry';
  return (
    <dl className={cn('divide-y divide-line border-y border-line', className)}>
      {PLEDGE_FIGURES.map((f) => {
        const v = s[f.key];
        const value = f.key === 'settled' && !settledKnown ? 'Unavailable' : formatAmount(v);
        return (
          <div key={f.key} className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4', dense ? 'py-2.5' : 'py-3')}>
            <dt className="text-sm font-semibold text-ink">{f.label}</dt>
            <dd className="figure text-right text-base font-semibold text-heading">
              {value}
              {value !== 'Unavailable' ? <span className="ml-1 text-xs font-medium text-ink-3">{TUSD_SYMBOL}</span> : null}
            </dd>
            <dd className="col-span-2 mt-0.5 text-xs leading-5 text-ink-3">{f.key === 'settled' && !settledKnown ? 'The chain could not be read just now, so no settled figure is shown.' : f.def}</dd>
          </div>
        );
      })}
    </dl>
  );
}
