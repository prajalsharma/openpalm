'use client';

import { useChainState } from '@/components/chain/use-chain-state';
import { ProgressBar } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { formatAmount, percent, TUSD_SYMBOL } from '@/lib/ui/format';
import type { CampaignOnChainState } from '@/lib/chain/types';

/** Compact raised / target line for lists. Figures always come from the chain. */
export function ChainProgress({ address }: { address: string | null }) {
  const r = useChainState(address);
  if (r.status === 'loading')
    return (
      <div className="space-y-2" role="status" aria-label="Reading the chain">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-1.5 w-full" />
      </div>
    );
  if (r.status === 'error') return <p className="text-sm text-ink-2">Funding figures unavailable right now.</p>;
  return <ProgressLine state={r.state} />;
}

export function ProgressLine({ state }: { state: CampaignOnChainState }) {
  const pct = percent(state.totalRaised, state.fundingTarget);
  return (
    <div className="space-y-2">
      <p className="flex items-baseline justify-between gap-3 text-base">
        <span className="tabular-nums text-ink">
          <span className="font-semibold">{formatAmount(state.totalRaised)}</span>
          <span className="text-ink-2"> of {formatAmount(state.fundingTarget)} {TUSD_SYMBOL}</span>
        </span>
        <span className="tabular-nums text-sm text-ink-2">{Math.floor(pct)}%</span>
      </p>
      <ProgressBar value={pct} label="Share of target raised" />
    </div>
  );
}
