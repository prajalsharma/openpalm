'use client';

import { fetchPledgeSummary } from '@/lib/ui/offers';
import { formatAmount, percent, TUSD_SYMBOL } from '@/lib/ui/format';
import { Skeleton } from '@/components/ui/skeleton';
import { useLoaded } from './use-loaded';

/** Compact progress for lists: settled (chain) and open backing, against the target. Falls back to the published target only. */
export function CardProgress({ campaignId, target }: { campaignId: string; target: string }) {
  const r = useLoaded(() => fetchPledgeSummary(campaignId), campaignId);
  if (r.status === 'loading')
    return (
      <div className="space-y-2" role="status" aria-label="Loading pledge figures">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-2 w-full" />
      </div>
    );
  if (r.status === 'failed')
    return (
      <p className="text-sm text-ink-3">
        Target <span className="figure font-semibold text-ink">{formatAmount(target)}</span> {TUSD_SYMBOL} · figures not available yet
      </p>
    );
  const s = r.value;
  const known = s.settledSource === 'registry';
  const settledPct = known ? percent(s.settled, s.targetFunding) : 0;
  const openPct = Math.min(100 - settledPct, percent(s.uniqueBacking, s.targetFunding));
  return (
    <div className="space-y-2">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-ink-2">
          <span className="figure font-semibold text-heading">{known ? formatAmount(s.settled) : 'Unavailable'}</span>
          {known ? <> settled of <span className="figure">{formatAmount(s.targetFunding)}</span> {TUSD_SYMBOL}</> : null}
        </span>
        <span className="figure text-xs text-ink-3">{formatAmount(s.uniqueBacking)} backed</span>
      </p>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-accent-soft" role="img" aria-label={`${Math.floor(settledPct)}% settled, ${Math.floor(openPct)}% more backed by open pledges`}>
        <div className="h-full bg-accent" style={{ width: `${settledPct}%` }} />
        <div className="h-full bg-sage" style={{ width: `${openPct}%` }} />
      </div>
    </div>
  );
}
