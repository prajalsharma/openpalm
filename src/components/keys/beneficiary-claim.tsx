'use client';

import { useState } from 'react';
import type { TxRef } from '@/lib/chain/types';
import { useChainState } from '@/components/chain/use-chain-state';
import { ChainLoading, ChainUnavailable } from '@/components/chain/campaign-chain';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty';
import { Notice } from '@/components/ui/notice';
import { formatAmount, formatTusd, shortHex, TUSD_SYMBOL } from '@/lib/ui/format';
import { recordTx } from '@/lib/ui/record-tx';

/** Approved coins for the milestones this person receives. One claim transaction per coin. */
export function BeneficiaryClaim({ campaignId, address, positions }: { campaignId: string; address: string; positions: number[] }) {
  const r = useChainState(address);
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  const [current, setCurrent] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<string[]>([]);

  if (r.status === 'loading') return <ChainLoading />;
  if (r.status === 'error') return <ChainUnavailable message={r.error.message} onRetry={r.refresh} />;
  const s = r.state;
  const open = s.status === 'IN_PROGRESS' || s.status === 'CANCELLED';
  const coins = s.pot.filter((c) => positions.includes(c.milestone) && s.milestones[c.milestone]?.status === 'APPROVED' && !claimed.includes(c.nonce));
  const total = coins.reduce((a, c) => a + c.value, 0n);

  async function claim(nonce: string) {
    setCurrent(nonce);
    const res = await tx.run(async (onStage) => (await adapter()).claimMilestoneCoin({ address, coinNonce: nonce }, onStage));
    if (res.ok) {
      setClaimed((c) => [...c, nonce]);
      const coin = s.pot.find((c) => c.nonce === nonce);
      void recordTx(campaignId, res.value, coin?.milestone);
      r.refresh();
    }
    setCurrent(null);
    return res.ok;
  }

  if (!open || !coins.length)
    return (
      <EmptyState title="Nothing to claim right now">
        {positions.map((p) => `Milestone ${p + 1}: ${s.milestones[p]?.status === 'RELEASED' ? 'paid out' : 'not approved yet'}`).join(' · ')}
      </EmptyState>
    );

  return (
    <div className="space-y-4">
      <p className="text-base text-ink">
        <span className="text-xl font-semibold tabular-nums">{formatAmount(total)}</span> {TUSD_SYMBOL} ready in {coins.length} coin{coins.length === 1 ? '' : 's'}
      </p>
      <p className="text-sm text-ink-2">Each coin is claimed in its own transaction and sent to the wallet that signs it. Use your receiving wallet.</p>
      <WalletPanel compact />
      {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={s.network} /> : null}
      {claimed.length ? <Notice tone="success" role="status">{claimed.length} coin{claimed.length === 1 ? '' : 's'} claimed.</Notice> : null}
      <ul className="divide-y divide-line border-y border-line">
        {coins.map((c) => (
          <li key={c.nonce} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="block font-medium tabular-nums text-ink">{formatTusd(c.value)}</span>
              <span className="block truncate font-mono text-sm text-ink-2">Milestone {c.milestone + 1} · {shortHex(c.nonce, 8, 6)}</span>
            </span>
            <Button size="sm" variant="secondary" disabled={!session || tx.running} loading={current === c.nonce} onClick={() => void claim(c.nonce)}>
              Claim
            </Button>
          </li>
        ))}
      </ul>
      {coins.length > 1 ? (
        <Button
          className="w-full"
          disabled={!session || tx.running}
          onClick={async () => {
            for (const c of coins) {
              const ok = await claim(c.nonce);
              if (!ok) break;
            }
          }}
        >
          Claim all {coins.length}
        </Button>
      ) : null}
    </div>
  );
}
