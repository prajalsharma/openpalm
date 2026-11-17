'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import type { Campaign } from '@/types/domain';
import type { TxRef } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { apiFetch } from '@/lib/ui/api';
import { recordTx } from '@/lib/ui/record-tx';

/** Suspend (off-chain flag) and cancel (on-chain, opens refunds; admin can never move funds). */
export function LiveActions({ campaign }: { campaign: Pick<Campaign, 'id' | 'contractAddress' | 'appStatus'> }) {
  const id = useId();
  const router = useRouter();
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  const [mode, setMode] = useState<'none' | 'suspend' | 'cancel'>('none');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (tx.state.phase === 'done') return <Notice tone="success" role="status">Cancelled on chain. Gifts to unapproved milestones can now be refunded.</Notice>;

  return (
    <div className="space-y-3">
      {mode === 'none' ? (
        <div className="flex flex-wrap gap-2">
          {campaign.appStatus !== 'suspended' ? <Button size="sm" variant="secondary" onClick={() => setMode('suspend')}>Suspend</Button> : null}
          {campaign.contractAddress ? <Button size="sm" variant="danger" onClick={() => setMode('cancel')}>Cancel on chain</Button> : null}
        </div>
      ) : null}

      {mode === 'suspend' ? (
        <form
          className="space-y-3 rounded-md bg-sunken p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) return setError('Give a reason.');
            setBusy(true);
            setError(null);
            const r = await apiFetch(`/api/campaigns/${campaign.id}/suspend`, { method: 'POST', json: { reason: reason.trim() } });
            setBusy(false);
            if (r.ok) router.refresh();
            else setError(r.error.message);
          }}
        >
          <Field id={`${id}-reason`} label="Reason" hint="Hides the campaign from new pledges. Nothing already pledged or settled is moved.">
            <Input id={`${id}-reason`} aria-describedby={`${id}-reason-hint`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={busy}>Suspend campaign</Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('none')}>Back</Button>
          </div>
        </form>
      ) : null}

      {mode === 'cancel' && campaign.contractAddress ? (
        <div className="space-y-3 rounded-md bg-danger-soft p-4">
          <p className="text-base text-ink">Cancel this campaign on chain? This can&apos;t be undone. Givers to unapproved milestones get refunds; approved milestones can still be claimed.</p>
          {!session ? <p className="text-sm text-ink-2">Connect your wallet first. Your admin key for this campaign must be on this device.</p> : null}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="danger"
              disabled={!session}
              loading={tx.running}
              onClick={async () => {
                const r = await tx.run(async (onStage) => (await adapter()).cancelCampaign(campaign.contractAddress!, onStage));
                if (r.ok) void recordTx(campaign.id, r.value);
              }}
            >
              Yes, cancel on chain
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('none')} disabled={tx.running}>Back</Button>
          </div>
        </div>
      ) : null}
      {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} /> : null}
      {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
    </div>
  );
}
