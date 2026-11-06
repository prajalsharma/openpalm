'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { useChainState, type ChainStateResult } from './use-chain-state';
import type { CampaignOnChainState } from '@/lib/chain/types';
import { Skeleton } from '@/components/ui/skeleton';
import { Notice } from '@/components/ui/notice';
import { Button } from '@/components/ui/button';

const Ctx = createContext<ChainStateResult | null>(null);

/** One chain read per page, shared by every chain-backed section. */
export function CampaignChainProvider({ address, children }: { address: string | null; children: ReactNode }) {
  const result = useChainState(address);
  return <Ctx.Provider value={result}>{children}</Ctx.Provider>;
}

export function useCampaignChain(): ChainStateResult {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCampaignChain must be used inside <CampaignChainProvider>');
  return v;
}

/** Renders children with live chain state, or the right loading / error state. */
export function WithChain({
  children,
  fallback,
}: {
  children: (state: CampaignOnChainState, refresh: () => void) => ReactNode;
  fallback?: ReactNode;
}) {
  const r = useCampaignChain();
  if (r.status === 'loading') return <>{fallback ?? <ChainLoading />}</>;
  if (r.status === 'error') return <ChainUnavailable message={r.error.message} onRetry={r.error.kind === 'indexer' ? r.refresh : undefined} />;
  return <>{children(r.state, r.refresh)}</>;
}

export function ChainLoading({ lines = 3 }: { lines?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <p className="text-sm text-ink-2">Reading the chain…</p>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={i === 0 ? 'h-6 w-2/3' : 'h-4 w-full'} />
      ))}
    </div>
  );
}

export function ChainUnavailable({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Notice
      tone="danger"
      role="alert"
      title={message}
      action={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw aria-hidden /> Retry
          </Button>
        ) : undefined
      }
    >
      {onRetry ? 'Funding figures come only from the chain, so they are hidden until it responds.' : null}
    </Notice>
  );
}
