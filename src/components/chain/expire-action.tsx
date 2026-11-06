'use client';

import type { CampaignOnChainState, TxRef } from '@/lib/chain/types';
import { useWallet } from './wallet-provider';
import { useTx } from './use-tx';
import { TxProgress } from './tx-progress';
import { ChainErrorNotice } from './chain-error';
import { WalletPanel } from './wallet-panel';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { canExpire } from '@/lib/ui/chain-state';
import { formatDate } from '@/lib/ui/format';
import { recordTx } from '@/lib/ui/record-tx';

/**
 * "Unlock funds": anyone may call expireCampaign once the review deadline has passed.
 * Renders nothing until then. The contract checks block time; its message is shown if it refuses.
 */
export function ExpireAction({ state, campaignId, onDone }: { state: CampaignOnChainState; campaignId?: string; onDone?: () => void }) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  if (!canExpire(state) && tx.state.phase !== 'done') return null;
  if (tx.state.phase === 'done')
    return <Notice tone="success" role="status">Funds unlocked. Approved milestones can be claimed; contributors can refund the rest.</Notice>;
  return (
    <Notice tone="pending" title={`The review deadline passed on ${formatDate(state.reviewDeadline * 1000)}.`}>
      Work stalled, so anyone can unlock the escrow. Approved milestones stay claimable by their recipients; everything else becomes refundable.
      <div className="mt-3 max-w-sm space-y-3">
        <WalletPanel compact />
        {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
        {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={state.network} /> : null}
        {session ? (
          <Button
            loading={tx.running}
            onClick={async () => {
              const r = await tx.run(async (onStage) => (await adapter()).expireCampaign(state.address, onStage));
              if (r.ok) {
                if (campaignId) void recordTx(campaignId, r.value);
                onDone?.();
              }
            }}
          >
            Unlock funds
          </Button>
        ) : null}
      </div>
    </Notice>
  );
}
