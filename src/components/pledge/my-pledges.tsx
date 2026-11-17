'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { ChainError, Hex } from '@/lib/chain/types';
import type { OfferStatus, PledgeReceipt } from '@/types/offers';
import { useWallet } from '@/components/chain/wallet-provider';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button, ButtonLink } from '@/components/ui/button';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { Notice } from '@/components/ui/notice';
import { EmptyState } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { adapterLoadError } from '@/lib/ui/chain';
import { fetchOffer, isOpenStatus, offers } from '@/lib/ui/offers';
import { OFFER_STATUS } from '@/lib/ui/labels';
import { formatDate, formatTusd, TUSD_SYMBOL } from '@/lib/ui/format';

type Load = { k: 'loading' } | { k: 'unavailable' } | { k: 'error'; message: string } | { k: 'ready'; receipts: PledgeReceipt[] };
type StatusMap = Record<string, OfferStatus | 'unknown'>;

interface CoinGroup {
  key: string;
  nullifiers: Hex[];
  receipts: PledgeReceipt[];
}

function groupByCoin(rs: PledgeReceipt[]): CoinGroup[] {
  const groups: CoinGroup[] = [];
  for (const r of [...rs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const g = groups.find((x) => x.nullifiers.some((n) => r.inputNullifiers.includes(n)));
    if (g) {
      g.receipts.push(r);
      for (const n of r.inputNullifiers) if (!g.nullifiers.includes(n)) g.nullifiers.push(n);
    } else groups.push({ key: r.offerId, nullifiers: [...r.inputNullifiers], receipts: [r] });
  }
  return groups;
}

/** Pledge receipts saved on this device. Nothing here is sent to a server except public pledge IDs for status. */
export function MyPledges() {
  const { adapter } = useWallet();
  const [load, setLoad] = useState<Load>({ k: 'loading' });
  const [statuses, setStatuses] = useState<StatusMap>({});

  const refresh = useCallback(async () => {
    try {
      const r = await offers.listPledgeReceipts(await adapter());
      if (!r.ok) return setLoad({ k: 'unavailable' });
      setLoad({ k: 'ready', receipts: r.value });
      const entries = await Promise.all(
        r.value.map(async (x) => {
          const o = await fetchOffer(x.offerId);
          return [x.offerId, o.ok ? o.value.status : 'unknown'] as const;
        }),
      );
      setStatuses(Object.fromEntries(entries));
    } catch (e) {
      setLoad({ k: 'error', message: adapterLoadError(e).message });
    }
  }, [adapter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (load.k === 'loading')
    return (
      <div role="status" aria-label="Loading your pledges" className="space-y-4">
        <Skeleton className="h-28 w-full rounded-lg" />
        <Skeleton className="h-28 w-full rounded-lg" />
      </div>
    );
  if (load.k === 'error') return <Notice tone="danger" role="alert" title="Couldn't open this browser's pledges.">{load.message}</Notice>;
  if (load.k === 'unavailable')
    return (
      <EmptyState title="Pledging from this browser is not available yet" action={<ButtonLink href="/offers" variant="secondary">See the pledge board</ButtonLink>}>
        When it is, every pledge you sign here is listed on this page, with its live status and a way to cancel it.
      </EmptyState>
    );
  if (!load.receipts.length)
    return (
      <EmptyState title="No pledges in this browser" action={<ButtonLink href="/explore">Discover causes</ButtonLink>}>
        Pledges are saved only on the device you signed them on. On a new device, restore your backup below.
      </EmptyState>
    );

  const groups = groupByCoin(load.receipts);
  return (
    <ul className="space-y-6">
      {groups.map((g) => (
        <CoinCard key={g.key} group={g} statuses={statuses} onChanged={() => void refresh()} />
      ))}
    </ul>
  );
}

function CoinCard({ group, statuses, onChanged }: { group: CoinGroup; statuses: StatusMap; onChanged: () => void }) {
  const { adapter, session } = useWallet();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChainError | null>(null);
  const [done, setDone] = useState<Hex | null>(null);
  const campaigns = new Set(group.receipts.map((r) => r.campaignId));
  const anyOpen = group.receipts.some((r) => {
    const s = statuses[r.offerId];
    return s === undefined || s === 'unknown' || isOpenStatus(s);
  });

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const nullifier = group.nullifiers[0];
      if (!nullifier) return;
      const r = await offers.cancelByRespend(await adapter(), nullifier);
      if (r.ok) {
        setDone(r.value.txId);
        onChanged();
      } else setError(r.error);
    } catch (e) {
      setError(adapterLoadError(e));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <li className="rounded-lg border border-line bg-surface">
      <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
          <span className="font-semibold text-ink">Backing coin</span>
          {group.nullifiers[0] ? <Hash value={group.nullifiers[0]} label="backing coin" /> : null}
        </div>
        {campaigns.size > 1 ? <p className="text-sm font-semibold text-accent-ink">Pledged to {campaigns.size} campaigns with the same funds</p> : null}
      </div>
      <ul className="divide-y divide-line">
        {group.receipts.map((r) => (
          <PledgeRow key={r.offerId} receipt={r} status={statuses[r.offerId]} others={campaigns.size - 1} />
        ))}
      </ul>
      <div className="space-y-3 border-t border-line px-5 py-4 sm:px-6">
        {done ? (
          <Notice tone="success" role="status" title="Funds moved back to your own wallet.">
            The pledges they backed end after the next chain check. Transaction <Hash value={done} label="transaction" />
          </Notice>
        ) : anyOpen ? (
          <>
            {!session ? <div className="max-w-sm"><WalletPanel compact /></div> : null}
            {confirming ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <p className="text-sm text-ink-2">
                  This sends all your {TUSD_SYMBOL} back to yourself, which ends every open pledge from this wallet, not only these. The money stays yours. It needs a small network fee.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="danger" loading={busy} onClick={() => void cancel()}>End my pledges</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Keep them</Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" disabled={!session} onClick={() => setConfirming(true)} title={!session ? 'Connect your wallet first' : undefined}>
                Cancel these pledges
              </Button>
            )}
          </>
        ) : (
          <p className="text-sm text-ink-3">No open pledges on this coin.</p>
        )}
        {error ? <ChainErrorNotice error={error} /> : null}
      </div>
    </li>
  );
}

function PledgeRow({ receipt: r, status, others }: { receipt: PledgeReceipt; status: OfferStatus | 'unknown' | undefined; others: number }) {
  const st = status && status !== 'unknown' ? OFFER_STATUS[status] : null;
  return (
    <li className="px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="figure text-md font-semibold text-heading">{formatTusd(r.give.amount, { precise: true })}</p>
          <p className="mt-1 text-sm text-ink-2">
            {r.campaignSlug ? (
              <Link href={`/campaign/${r.campaignSlug}`} className="rounded-sm font-semibold text-ink underline-offset-4 hover:underline">{r.campaignSlug}</Link>
            ) : (
              <span className="font-semibold text-ink">Campaign</span>
            )}
            <span className="text-ink-3"> · {formatDate(r.createdAt)}{r.publishedAt ? '' : ' · not published yet'}</span>
          </p>
          {others > 0 && status && status !== 'unknown' && isOpenStatus(status) ? (
            <p className="mt-1 text-sm text-accent-ink">Also pledged to {others} other campaign{others === 1 ? '' : 's'} with the same funds.</p>
          ) : null}
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          {st ? <Status tone={st.tone}>{st.label}</Status> : <Status tone="muted">{status === 'unknown' ? 'Status unavailable' : 'Checking…'}</Status>}
          <Link href={`/verify/${r.offerId}`} className="rounded-sm text-sm font-semibold text-accent-ink underline-offset-4 hover:underline">Public record</Link>
        </div>
      </div>
    </li>
  );
}
