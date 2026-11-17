'use client';

// Legacy (escrow-v1) contracts only: finalize funding on a v1 campaign contract.
// New campaigns settle through the registry (see SettlePanel); this stays for contracts deployed before the pivot.
import type { CampaignOnChainState, TxRef } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { formatDate } from '@/lib/ui/format';
import { recordTx } from '@/lib/ui/record-tx';

export function FinalizePanel({
  campaignId,
  address,
  state,
  reached,
  onChanged,
}: {
  campaignId: string;
  address: string;
  state: CampaignOnChainState;
  reached: boolean;
  onChanged: () => void;
}) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  return (
    <div className="space-y-4">
      <Notice tone="pending" title={reached ? 'The target is reached.' : `Funding closed on ${formatDate(state.deadline * 1000)}.`}>
        {reached
          ? 'Anyone can finalize funding so the organiser can start submitting evidence.'
          : 'The target was not reached. Anyone can finalize the campaign to open refunds.'}
      </Notice>
      {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={state.network} /> : null}
      {tx.state.phase === 'done' ? (
        <Notice tone="success" role="status">Funding finalized on chain.</Notice>
      ) : (
        <>
          <WalletPanel compact />
          {session ? (
            <Button
              className="w-full"
              loading={tx.running}
              onClick={async () => {
                const r = await tx.run(async (onStage) => (await adapter()).finalizeFunding(address, onStage));
                if (r.ok) {
                  void recordTx(campaignId, r.value);
                  onChanged();
                }
              }}
            >
              {reached ? 'Finalize funding' : 'Finalize and open refunds'}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
