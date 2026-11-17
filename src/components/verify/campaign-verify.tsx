'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchOffers, fetchPledgeSummary, type Loaded, type OfferView, type PledgeSummaryView } from '@/lib/ui/offers';
import { formatAmount, percent, TUSD_SYMBOL } from '@/lib/ui/format';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { Button } from '@/components/ui/button';
import { Unavailable, TableSkeleton } from '@/components/pledge/offer-board';
import { CountUp } from '@/components/motion/count-up';
import { SplitBar } from '@/components/ui/progress';
import { useLoaded } from '@/components/pledge/use-loaded';

interface Facts {
  summary: PledgeSummaryView;
  /** Settlement transaction hashes: chain references anyone can look up. */
  settlements: string[];
  settlementsReadable: boolean;
}

/** Chain-derived campaign facts only. No wallet, no account. */
export function CampaignVerify({ campaignId, chainCampaignId }: { campaignId: string; chainCampaignId: string }) {
  const r = useLoaded(async (): Promise<Loaded<Facts>> => {
    const [s, settled] = await Promise.all([fetchPledgeSummary(campaignId), fetchOffers({ campaignId: chainCampaignId, status: 'SETTLED' })]);
    if (!s.ok) return s;
    return { ok: true, value: { summary: s.value, settlements: groupSettlements(settled.ok ? settled.value.offers : []), settlementsReadable: settled.ok } };
  }, `${campaignId}|${chainCampaignId}`);

  if (r.status === 'loading') return <TableSkeleton rows={5} />;
  if (r.status === 'failed') return <Unavailable message={r.reason.message} onRetry={r.reload} />;
  const { summary: s, settlements, settlementsReadable } = r.value;
  const fromChain = s.settledSource === 'registry';

  return (
    <div className="space-y-16">
      <section aria-labelledby="settled-h" className="enter rounded-lg border border-line bg-surface p-6 shadow-panel sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="settled-h" className="label">Settled on chain</h2>
          {fromChain ? <Status tone="verified">Read from the chain</Status> : <Status tone="pending">Chain not readable right now</Status>}
        </div>
        {fromChain ? (
          <>
            <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
              <CountUp value={s.settled} format={(v) => formatAmount(v)} className="text-[3rem] leading-none font-semibold text-heading" />
              <span className="text-md text-ink-2">{TUSD_SYMBOL}</span>
            </p>
            <p className="mt-3 text-base text-ink-2">
              of <span className="figure font-semibold text-ink">{formatAmount(s.targetFunding)}</span> {TUSD_SYMBOL} target · <span className="figure">{Math.floor(percent(s.settled, s.targetFunding))}%</span>
            </p>
            <SplitBar className="mt-5" settled={percent(s.settled, s.targetFunding)} open={0} label={`${Math.floor(percent(s.settled, s.targetFunding))}% of the target settled`} />
          </>
        ) : (
          <p className="mt-4 max-w-prose text-base text-ink-2">The settled total could not be read from the chain just now, so it is not shown. Try again in a moment.</p>
        )}
        <dl className="mt-8 divide-y divide-dashed divide-line border-y border-line text-sm">
          <Row label="Locked at target">{fromChain ? (s.lockedOnChain ? <Status tone="verified">Yes</Status> : <span className="text-ink">Not yet</span>) : <span className="text-ink-3">Unavailable</span>}</Row>
          <Row label="Giver identities"><span className="font-semibold text-ink">Not on chain</span></Row>
          <Row label="Read at block"><span className="figure text-ink">{s.settledObservedAtBlock !== null ? s.settledObservedAtBlock.toLocaleString('en-US') : 'Unknown'}</span></Row>
          <Row label="Campaign ID"><Hash value={chainCampaignId} label="campaign ID" /></Row>
        </dl>
      </section>

      <section aria-labelledby="settle-h">
        <h2 id="settle-h" className="text-lg font-semibold">Settlement transactions</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">Each one moved pledged funds to this campaign in a single public transaction. Anyone can look them up on the chain.</p>
        <div className="mt-6">
          {!settlementsReadable ? (
            <p className="text-sm text-ink-3">The list of settlement transactions is not available yet.</p>
          ) : settlements.length ? (
            <ol className="reveal-stagger relative ml-1.5 space-y-6 border-l border-line pl-6">
              {settlements.map((t, i) => (
                <li key={t} className="relative text-sm">
                  <span aria-hidden className="absolute -left-[1.94rem] top-1 grid size-3 place-items-center rounded-full bg-verified ring-4 ring-bg" />
                  <p className="font-semibold text-ink">Settlement {settlements.length - i}</p>
                  <div className="mt-1"><Hash value={t} full label="settlement transaction" /></div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-base text-ink-2">Nothing has settled yet. Pledged funds are still in givers&apos; wallets.</p>
          )}
        </div>
      </section>

      <section aria-labelledby="attest-h">
        <h2 id="attest-h" className="text-lg font-semibold">Reviewer attestations</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">
          Attestations to publication and to each milestone are recorded on chain. This page cannot read them yet, so none are shown.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6 text-sm">
        <Button size="sm" variant="ghost" onClick={r.reload}>
          <RefreshCw aria-hidden /> Read again
        </Button>
        <Link href={`/offers?campaign=${encodeURIComponent(campaignId)}`} className="rounded-sm font-semibold text-accent-ink underline-offset-4 hover:underline">
          Open pledges on the board
        </Link>
        <span className="text-ink-3">Open pledges are not on chain until they settle.</span>
      </div>
    </div>
  );
}

function groupSettlements(offers: OfferView[]): string[] {
  return [...new Set(offers.map((o) => o.settledTxHash).filter((h): h is string => Boolean(h)))];
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 sm:text-right">{children}</dd>
    </div>
  );
}
