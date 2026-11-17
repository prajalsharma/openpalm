'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { CampaignOnChainState, ContributionReceipt, TxRef } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { Button } from '@/components/ui/button';
import { Status } from '@/components/ui/status';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty';
import { Notice } from '@/components/ui/notice';
import { ButtonLink } from '@/components/ui/button';
import { ExpireAction } from '@/components/chain/expire-action';
import { parseChainState } from '@/lib/ui/chain-state';
import { adapterLoadError } from '@/lib/ui/chain';
import { formatDate, formatTusd, shortHex } from '@/lib/ui/format';
import type { Tone } from '@/lib/ui/labels';

type ChainMap = Record<string, CampaignOnChainState | 'error'>;

export interface ReceiptStatus {
  tone: Tone;
  label: string;
  refundable: boolean;
}

export function receiptStatus(r: ContributionReceipt, s: CampaignOnChainState | 'error' | undefined): ReceiptStatus {
  if (!s) return { tone: 'muted', label: 'Checking the chain…', refundable: false };
  if (s === 'error') return { tone: 'muted', label: "Can't reach the indexer", refundable: false };
  const spent = s.spent.find((x) => x.nonce === r.coinNonce);
  if (spent) return spent.outcome === 'released' ? { tone: 'accent', label: 'Paid to the recipient', refundable: false } : { tone: 'neutral', label: 'Refunded', refundable: false };
  const inPot = s.pot.some((c) => c.nonce === r.coinNonce);
  if (!inPot) return { tone: 'muted', label: 'Not found in the contract', refundable: false };
  const ms = s.milestones[r.milestone];
  if (s.status === 'FAILED_REFUNDABLE') return { tone: 'danger', label: 'Target missed, refund available', refundable: true };
  if (s.status === 'CANCELLED' && ms?.status !== 'APPROVED') return { tone: 'danger', label: 'Cancelled, refund available', refundable: true };
  if (ms?.status === 'APPROVED') return { tone: 'accent', label: 'Approved, waiting for payout', refundable: false };
  if (ms?.status === 'EVIDENCE_SUBMITTED') return { tone: 'pending', label: 'Held by the contract, evidence in review', refundable: false };
  return { tone: 'neutral', label: 'Held by the contract', refundable: false };
}

/** Legacy (pre-pledge) contribution receipts saved in this browser, with live status and refunds. */
export function ReceiptsSection({ hideWhenEmpty, heading }: { hideWhenEmpty?: boolean; heading?: ReactNode } = {}) {
  const wrap = (node: ReactNode) => (
    <>
      {heading}
      {node}
    </>
  );
  const { adapter, session } = useWallet();
  const [receipts, setReceipts] = useState<ContributionReceipt[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chain, setChain] = useState<ChainMap>({});

  const load = useCallback(async () => {
    try {
      const list = await (await adapter()).listReceipts();
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setReceipts(list);
      const addrs = [...new Set(list.map((r) => r.contractAddress))];
      const entries = await Promise.all(
        addrs.map(async (a) => {
          try {
            const res = await fetch(`/api/chain/state/${a}`, { cache: 'no-store' });
            if (!res.ok) throw new Error();
            return [a, parseChainState(await res.json())] as const;
          } catch {
            return [a, 'error' as const] as const;
          }
        }),
      );
      setChain(Object.fromEntries(entries));
    } catch (e) {
      setLoadError(adapterLoadError(e).message);
    }
  }, [adapter]);

  useEffect(() => {
    void load();
  }, [load]);

  if (hideWhenEmpty && (loadError || !receipts || !receipts.length)) return null;
  if (loadError) return wrap(<Notice tone="danger" role="alert" title="Couldn't open this browser's receipts.">{loadError}</Notice>);
  if (!receipts)
    return wrap(
      <div className="space-y-3" role="status" aria-label="Loading receipts">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  if (!receipts.length)
    return wrap(
      <EmptyState title="No receipts in this browser" action={<ButtonLink href="/explore" variant="secondary">Find a campaign</ButtonLink>}>
        Receipts are saved only where you gave. On a new device, restore your key backup below.
      </EmptyState>
    );

  const anyRefundable = receipts.some((r) => receiptStatus(r, chain[r.contractAddress]).refundable);
  return wrap(
    <div className="space-y-4">
      {anyRefundable && !session ? (
        <div className="max-w-sm">
          <WalletPanel compact />
        </div>
      ) : null}
      {Object.values(chain).map((s) =>
        s !== 'error' ? <ExpireAction key={s.address} state={s} onDone={() => void load()} /> : null,
      )}
      <ul className="divide-y divide-line border-y border-line">
        {receipts.map((r) => (
          <ReceiptRow key={r.coinNonce} receipt={r} state={chain[r.contractAddress]} onRefunded={() => void load()} />
        ))}
      </ul>
    </div>
  );
}

function ReceiptRow({ receipt, state, onRefunded }: { receipt: ContributionReceipt; state: CampaignOnChainState | 'error' | undefined; onRefunded: () => void }) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  const st = receiptStatus(receipt, state);
  return (
    <li className="py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-base font-medium tabular-nums text-ink">{formatTusd(receipt.value, { precise: true })}</p>
          <p className="mt-0.5 text-sm text-ink-2">
            <Link href={`/campaign/${receipt.campaignSlug}`} className="text-ink underline-offset-4 hover:underline">
              {receipt.campaignSlug}
            </Link>{' '}
            · milestone {receipt.milestone + 1} · {formatDate(receipt.createdAt)} ·{' '}
            <Link href={`/verify/${receipt.contractAddress}`} className="font-mono underline-offset-4 hover:underline" title={receipt.coinNonce}>
              coin {shortHex(receipt.coinNonce, 6, 4)}
            </Link>
          </p>
          <p className="mt-1.5">
            <Status tone={st.tone}>{st.label}</Status>
          </p>
        </div>
        {st.refundable && tx.state.phase !== 'done' ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={!session}
            loading={tx.running}
            onClick={async () => {
              const r = await tx.run(async (onStage) => (await adapter()).refundContribution({ address: receipt.contractAddress, coinNonce: receipt.coinNonce }, onStage));
              if (r.ok) onRefunded();
            }}
            title={!session ? 'Connect your wallet first' : undefined}
          >
            Refund {formatTusd(receipt.value)}
          </Button>
        ) : null}
      </div>
      {tx.state.phase === 'running' ? <TxProgress className="mt-3" stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <div className="mt-3"><ChainErrorNotice error={tx.state.error} network={receipt.network} /></div> : null}
      {tx.state.phase === 'done' ? <Notice className="mt-3" tone="success" role="status">Refund sent to your wallet.</Notice> : null}
    </li>
  );
}
