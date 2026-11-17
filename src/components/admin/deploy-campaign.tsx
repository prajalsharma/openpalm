'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Campaign } from '@/types/domain';
import type { DeployCampaignParams } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Hash } from '@/components/ui/hash';
import { apiFetch } from '@/lib/ui/api';
import type { TxRef } from '@/lib/chain/types';

type Json<T> = { [K in keyof T]: T[K] extends bigint ? string : T[K] extends [bigint, bigint, bigint] ? [string, string, string] : T[K] };

function parseParams(j: Json<DeployCampaignParams>): DeployCampaignParams {
  return {
    ...j,
    fundingTarget: BigInt(j.fundingTarget),
    allocations: j.allocations.map((a) => BigInt(a)) as [bigint, bigint, bigint],
    deadline: Number(j.deadline),
  };
}

/** Admin deploys the escrow: fetch committed params, deploy from the admin's wallet, report the address. */
export function DeployCampaign({ campaign }: { campaign: Pick<Campaign, 'id' | 'slug' | 'title' | 'appStatus'> }) {
  const router = useRouter();
  const { adapter, session } = useWallet();
  const tx = useTx<{ address: string; tx: TxRef }>();
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState<'idle' | 'checking' | 'live' | 'failed'>('idle');
  const [verifyError, setVerifyError] = useState<string | null>(null);

  async function report(address: string, txHash: string) {
    setVerified('checking');
    const r = await apiFetch<{ campaign: Campaign }>(`/api/campaigns/${campaign.id}/deployment`, { method: 'POST', json: { contractAddress: address, txHash } });
    if (r.ok) {
      setVerified('live');
      router.refresh();
    } else {
      setVerified('failed');
      setVerifyError(r.error.message);
    }
  }

  async function deploy() {
    setError(null);
    const p = await apiFetch<Json<DeployCampaignParams>>(`/api/campaigns/${campaign.id}/deploy-params`);
    if (!p.ok) return setError(p.error.message);
    const params = parseParams(p.data);
    const r = await tx.run(async (onStage) => (await adapter()).deployCampaign(params, onStage));
    if (r.ok) await report(r.value.address, r.value.tx.txHash);
  }

  if (campaign.appStatus !== 'ready_to_deploy')
    return <p className="text-sm text-ink-2">Waiting for all seven keys. <Link href={`/campaign/${campaign.slug}/keys`} className="text-accent-ink underline-offset-4 hover:underline">Register the admin key</Link> if you haven&apos;t.</p>;

  const done = tx.state.phase === 'done' ? tx.state.value : null;
  return (
    <div className="space-y-3">
      {!done ? (
        <>
          <WalletPanel compact />
          <Button onClick={() => void deploy()} loading={tx.running} disabled={!session}>Deploy contract</Button>
          <p className="text-sm text-ink-2">Your wallet pays the deployment fee. The contract is fixed to the parameters committed for this campaign.</p>
        </>
      ) : (
        <div className="space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-base text-ink">Deployed at <Hash value={done.address} label="contract address" /></p>
          {verified === 'checking' ? <Notice tone="pending" role="status">Checking the contract on chain before going live…</Notice> : null}
          {verified === 'live' ? <Notice tone="success" role="status">Verified on chain. The campaign is live.</Notice> : null}
          {verified === 'failed' ? (
            <Notice tone="danger" role="alert" title="The server couldn't verify the deployment yet." action={<Button size="sm" variant="secondary" onClick={() => void report(done.address, done.tx.txHash)}>Retry check</Button>}>
              {verifyError}
            </Notice>
          ) : null}
        </div>
      )}
      {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} /> : null}
      {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
    </div>
  );
}
