'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchOffer, type OfferView } from '@/lib/ui/offers';
import { OFFER_STATUS } from '@/lib/ui/labels';
import { formatAmount, formatDateTime, shortHex, TUSD_SYMBOL } from '@/lib/ui/format';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty';
import { campaignFor, TableSkeleton, Unavailable, type BoardCampaign } from './offer-board';
import { useLoaded } from './use-loaded';

/** A pledge, decoded. Every fact comes from the signed pledge itself or from the chain; the giver is not knowable. */
export function OfferDetail({ offerId, campaigns, mode }: { offerId: string; campaigns: BoardCampaign[]; mode: 'board' | 'verify' }) {
  const r = useLoaded(() => fetchOffer(offerId), offerId);
  if (r.status === 'loading') return <TableSkeleton rows={6} />;
  if (r.status === 'failed')
    return r.reason.kind === 'not-found' ? (
      <EmptyState title="No pledge with this ID" action={<Link href="/offers" className="rounded-sm text-sm font-semibold text-accent-ink underline-offset-4 hover:underline">Open the pledge board</Link>}>
        Check the ID. Pledges appear on the board as soon as they are published.
      </EmptyState>
    ) : (
      <Unavailable message={r.reason.message} onRetry={r.reload} />
    );
  return <OfferFacts offer={r.value} campaign={campaignFor(r.value.campaignId, campaigns)} mode={mode} onRefresh={r.reload} />;
}

function OfferFacts({ offer: o, campaign, mode, onRefresh }: { offer: OfferView; campaign?: BoardCampaign; mode: 'board' | 'verify'; onRefresh: () => void }) {
  const st = OFFER_STATUS[o.status];
  return (
    <div className="space-y-16">
      <section aria-labelledby="state" className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
        <div>
          <h2 id="state" className="sr-only">Status</h2>
          <Status tone={st.tone} className="text-base">{st.label}</Status>
          <p className="mt-3 max-w-md text-base text-ink-2">{o.statusReason ?? st.hint}</p>
          <dl className="mt-8 grid grid-cols-2 gap-6">
            <Figure label="Gives">
              {formatAmount(o.gives.reduce((a, g) => a + g.amount, 0n))} <span className="text-sm font-medium text-ink-3">{TUSD_SYMBOL}</span>
            </Figure>
            <Figure label="Wants">
              {o.wants.reduce((a, w) => a + w.amount, 0n).toLocaleString('en-US')} <span className="text-sm font-medium text-ink-3">units</span>
            </Figure>
          </dl>
        </div>
        <dl className="divide-y divide-dashed divide-line border-y border-line text-sm">
          <Row label="Campaign">
            {campaign ? (
              <Link href={mode === 'verify' ? `/verify/campaign/${campaign.chainCampaignId}` : `/campaign/${campaign.slug}`} className="rounded-sm font-semibold text-accent-ink underline-offset-4 hover:underline">{campaign.title}</Link>
            ) : o.campaignId ? (
              <Hash value={o.campaignId} label="campaign ID" />
            ) : (
              <span className="text-ink-3">No matching campaign</span>
            )}
          </Row>
          <Row label="Giver">
            <span className="font-semibold text-ink">Not knowable</span>
          </Row>
          <Row label="Last checked against the chain">
            <span className="figure text-ink">{o.checkedAtBlock !== null ? `Block ${o.checkedAtBlock.toLocaleString('en-US')}` : o.checkedAt ? formatDateTime(o.checkedAt) : 'Not yet'}</span>
          </Row>
          <Row label="Can settle until">
            <span className="text-ink">{o.expiresAt ? formatDateTime(o.expiresAt) : 'Not measured yet'}</span>
          </Row>
          <Row label="First seen">
            <span className="text-ink">{o.firstSeenAt ? formatDateTime(o.firstSeenAt) : 'Unknown'}</span>
          </Row>
        </dl>
      </section>

      {o.settledTxHash || o.spendingTxHash ? (
        <section aria-labelledby="txs">
          <h2 id="txs" className="text-lg font-semibold">On chain</h2>
          <dl className="mt-5 divide-y divide-dashed divide-line border-y border-line text-sm">
            {o.settledTxHash ? <Row label="Settlement transaction"><Hash value={o.settledTxHash} label="settlement transaction" /></Row> : null}
            {o.spendingTxHash && o.spendingTxHash !== o.settledTxHash ? <Row label="Transaction that spent its coin"><Hash value={o.spendingTxHash} label="spending transaction" /></Row> : null}
            {o.spentNullifier ? <Row label="Spent coin (nullifier)"><Hash value={o.spentNullifier} label="nullifier" /></Row> : null}
          </dl>
        </section>
      ) : null}

      <section aria-labelledby="legs">
        <h2 id="legs" className="text-lg font-semibold">What the pledge says</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">Read from the signed pledge itself. Nobody can change these after signing.</p>
        <div className="mt-6 grid gap-10 md:grid-cols-2">
          <Legs title="Gives" legs={o.gives} money />
          <Legs title="Wants in return" legs={o.wants} />
        </div>
      </section>

      <section aria-labelledby="inputs">
        <h2 id="inputs" className="text-lg font-semibold">Backing coins</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">Each coin is identified only by a one-way code (nullifier). When the coin is spent, every pledge it backs ends.</p>
        {o.inputNullifiers.length ? (
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {o.inputNullifiers.map((n) => (
              <li key={n} className="flex items-center justify-between gap-4 py-3 text-sm">
                <Hash value={n} label="nullifier" />
                {o.spentNullifier === n ? <Status tone="muted">Spent</Status> : <span className="text-ink-3">{o.status === 'LIVE' ? 'Unspent' : ''}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-5 text-sm text-ink-3">Not decoded yet.</p>
        )}
      </section>

      <section aria-labelledby="overlap">
        <h2 id="overlap" className="text-lg font-semibold">Same funds, other pledges</h2>
        {o.overlappingOfferIds.length ? (
          <>
            <p className="mt-2 max-w-prose text-base text-ink-2">
              These live pledges use the same coin. Whichever settles first uses it, and the rest end on their own.
            </p>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {o.overlappingOfferIds.map((id) => (
                <li key={id} className="py-3 text-sm">
                  <Link href={mode === 'verify' ? `/verify/${id}` : `/offers/${id}`} className="rounded-sm font-mono text-xs text-accent-ink underline-offset-4 hover:underline" title={id}>
                    {shortHex(id, 12, 8)}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-2 text-base text-ink-2">No other live pledge uses these funds.</p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6 text-sm">
        <Button size="sm" variant="ghost" onClick={onRefresh}>
          <RefreshCw aria-hidden /> Check again
        </Button>
        {o.bech32 ? <span className="text-ink-3">Signed pledge, {o.sizeBytes ? `${o.sizeBytes.toLocaleString('en-US')} bytes` : 'size unknown'}</span> : null}
        {mode === 'board' ? (
          <Link href={`/verify/${o.offerId}`} className="rounded-sm font-semibold text-accent-ink underline-offset-4 hover:underline">Public record</Link>
        ) : (
          <Link href={`/offers/${o.offerId}`} className="rounded-sm font-semibold text-accent-ink underline-offset-4 hover:underline">See it on the pledge board</Link>
        )}
      </div>
    </div>
  );
}

function Legs({ title, legs, money }: { title: string; legs: OfferView['gives']; money?: boolean }) {
  return (
    <div>
      <h3 className="label">{title}</h3>
      {legs.length ? (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {legs.map((l, i) => (
            <li key={`${l.token}-${i}`} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="figure text-base font-semibold text-heading">
                {money ? formatAmount(l.amount, { precise: true }) : l.amount.toLocaleString('en-US')}{' '}
                <span className="text-xs font-medium text-ink-3">{money ? TUSD_SYMBOL : 'units'}</span>
              </span>
              <span className="flex items-center gap-2 text-xs text-ink-3">
                {l.type === 'SHIELDED' ? 'Shielded token' : 'Public token'}
                <Hash value={l.token} label="token type" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-3">Not decoded yet.</p>
      )}
    </div>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="figure mt-2 text-[2rem] leading-none font-semibold text-heading">{children}</dd>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 sm:text-right">{children}</dd>
    </div>
  );
}
