'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchOffers, fetchPledgeSummary, type OfferView, type PledgeSummaryView, type Loaded } from '@/lib/ui/offers';
import { OFFER_STATUS, PLEDGE_FIGURES } from '@/lib/ui/labels';
import { formatAmount, formatDate, shortHex, TUSD_SYMBOL } from '@/lib/ui/format';
import { Status } from '@/components/ui/status';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty';
import { Notice } from '@/components/ui/notice';
import { FigureList } from './pledge-figures';
import { useLoaded } from './use-loaded';
import { cn } from '@/lib/ui/cn';

export interface BoardCampaign {
  id: string;
  chainCampaignId: string;
  slug: string;
  title: string;
}

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'LIVE', label: 'Live' },
  { value: 'SETTLED', label: 'Settled' },
  { value: 'CONSUMED', label: 'Ended' },
] as const;

export function campaignFor(id: string | null, list: BoardCampaign[]): BoardCampaign | undefined {
  if (!id) return undefined;
  const k = id.toLowerCase();
  return list.find((c) => c.id === id || c.chainCampaignId.toLowerCase() === k);
}

/** Shared offer discovery across every campaign: the four figures, then every pledge. */
export function OfferBoard({ campaigns, campaignFilter }: { campaigns: BoardCampaign[]; campaignFilter: string | null }) {
  const selected = campaignFor(campaignFilter, campaigns);
  return (
    <div className="space-y-20">
      <section aria-labelledby="figures">
        <h2 id="figures" className="text-lg font-semibold">Four figures, kept apart</h2>
        <p className="mt-2 max-w-2xl text-base text-ink-2">The same funds can back several causes, so one total would mislead. Each campaign shows four separate figures.</p>
        <dl className="reveal-stagger mt-8 grid border-t border-line sm:grid-cols-2 lg:grid-cols-4">
          {PLEDGE_FIGURES.map((f, i) => (
            <div key={f.key} className={cn('border-b border-line py-5 sm:pr-6 lg:border-b-0 lg:py-6', i > 0 && 'lg:border-l lg:pl-6', i % 2 === 1 && 'sm:border-l sm:pl-6 lg:pl-6')}>
              <dt className="text-base font-semibold text-heading">{f.label}</dt>
              <dd className="mt-1.5 text-sm leading-6 text-ink-2">{f.def}</dd>
            </div>
          ))}
        </dl>
        <div className="appear mt-10">{selected ? <SelectedCampaign campaign={selected} /> : <CampaignFigures campaigns={campaigns} />}</div>
      </section>

      <section aria-labelledby="pledges">
        <OfferList campaigns={campaigns} selected={selected} />
      </section>
    </div>
  );
}

function SelectedCampaign({ campaign }: { campaign: BoardCampaign }) {
  const r = useLoaded(() => fetchPledgeSummary(campaign.id), campaign.id);
  return (
    <div className="rounded-lg border border-line bg-surface p-6 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-md font-semibold">
          <Link href={`/campaign/${campaign.slug}`} className="rounded-sm underline-offset-4 hover:underline">{campaign.title}</Link>
        </h3>
        <Link href="/offers" className="rounded-sm text-sm font-semibold text-accent-ink underline-offset-4 hover:underline">All campaigns</Link>
      </div>
      <div className="mt-4 max-w-2xl">
        {r.status === 'loading' ? <Skeleton className="h-40 w-full" /> : r.status === 'failed' ? <Unavailable message={r.reason.message} onRetry={r.reload} /> : <FigureList summary={r.value} />}
      </div>
    </div>
  );
}

function CampaignFigures({ campaigns }: { campaigns: BoardCampaign[] }) {
  const key = campaigns.map((c) => c.id).join(',');
  const r = useLoaded(async (): Promise<Loaded<{ c: BoardCampaign; s: PledgeSummaryView | null }[]>> => {
    const rows = await Promise.all(campaigns.map(async (c) => ({ c, r: await fetchPledgeSummary(c.id) })));
    const firstFail = rows.find((x) => !x.r.ok);
    if (rows.length && rows.every((x) => !x.r.ok) && firstFail && !firstFail.r.ok) return { ok: false, reason: firstFail.r.reason };
    return { ok: true, value: rows.map((x) => ({ c: x.c, s: x.r.ok ? x.r.value : null })) };
  }, key);

  if (!campaigns.length)
    return (
      <EmptyState title="No campaigns are open yet" action={<Link className="rounded-sm text-sm font-semibold text-accent-ink underline-offset-4 hover:underline" href="/create">Start a campaign</Link>}>
        Figures appear here for each published campaign.
      </EmptyState>
    );
  if (r.status === 'loading') return <TableSkeleton rows={Math.min(campaigns.length, 4)} />;
  if (r.status === 'failed') return <Unavailable message={r.reason.message} onRetry={r.reload} />;
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <caption className="sr-only">Pledge figures by campaign, in {TUSD_SYMBOL}</caption>
        <thead>
          <tr className="border-b border-line-strong">
            <th scope="col" className="label py-3 pl-4 pr-3 sm:pl-0">Campaign</th>
            {PLEDGE_FIGURES.map((f) => (
              <th key={f.key} scope="col" className="label px-3 py-3 text-right">{f.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {r.value.map(({ c, s }) => (
            <tr key={c.id} className="row-hover">
              <th scope="row" className="py-4 pl-4 pr-3 font-semibold text-ink sm:pl-0">
                <Link href={`/offers?campaign=${encodeURIComponent(c.id)}`} className="rounded-sm underline-offset-4 hover:underline">{c.title}</Link>
              </th>
              {PLEDGE_FIGURES.map((f) => (
                <td key={f.key} className="figure px-3 py-4 text-right font-semibold text-heading">
                  {!s ? <span className="font-medium text-ink-3">Unavailable</span> : f.key === 'settled' && s.settledSource !== 'registry' ? <span className="font-medium text-ink-3">Unavailable</span> : formatAmount(s[f.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 px-4 text-xs text-ink-3 sm:px-0">Amounts in {TUSD_SYMBOL}. Unique backing is not added up across campaigns: the same coin may back several.</p>
    </div>
  );
}

function OfferList({ campaigns, selected }: { campaigns: BoardCampaign[]; selected?: BoardCampaign }) {
  const router = useRouter();
  const [status, setStatus] = useState('');
  const [pages, setPages] = useState<OfferView[][]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const campaignQuery = selected?.chainCampaignId;
  const r = useLoaded(async () => {
    const res = await fetchOffers({ campaignId: campaignQuery, status: status || undefined });
    if (res.ok) {
      setPages([]);
      setCursor(res.value.nextCursor);
    }
    return res;
  }, `${campaignQuery ?? ''}|${status}`);

  async function loadMore() {
    if (!cursor) return;
    setMore(true);
    const res = await fetchOffers({ campaignId: campaignQuery, status: status || undefined, cursor });
    setMore(false);
    if (res.ok) {
      setPages((p) => [...p, res.value.offers]);
      setCursor(res.value.nextCursor);
    }
  }

  const rows = r.status === 'ready' ? [...r.value.offers, ...pages.flat()] : [];

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="pledges" className="text-lg font-semibold">Every pledge{selected ? ` to ${selected.title}` : ''}</h2>
          <p className="mt-2 max-w-2xl text-base text-ink-2">Pledges show amounts, never givers. Shared funds are flagged so they are not counted twice.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Filter by status">
            <ul className="flex gap-1">
              {FILTERS.map((f) => (
                <li key={f.label}>
                  <button
                    type="button"
                    aria-pressed={status === f.value}
                    onClick={() => setStatus(f.value)}
                    className={cn(
                      'inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold transition-colors duration-150',
                      status === f.value ? 'bg-accent text-on-accent' : 'text-ink-2 hover:bg-accent-soft hover:text-accent-ink',
                    )}
                  >
                    {f.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {campaigns.length ? (
            <>
              <label htmlFor="board-campaign" className="sr-only">Campaign</label>
              <select
                id="board-campaign"
                value={selected?.id ?? ''}
                onChange={(e) => router.push(e.target.value ? `/offers?campaign=${encodeURIComponent(e.target.value)}` : '/offers')}
                className="h-10 max-w-56 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none"
              >
                <option value="">All campaigns</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </>
          ) : null}
        </div>
      </div>

      <div className="mt-8">
        {r.status === 'loading' ? (
          <TableSkeleton rows={4} />
        ) : r.status === 'failed' ? (
          <Unavailable message={r.reason.message} onRetry={r.reload} />
        ) : rows.length === 0 ? (
          <EmptyState title={status ? 'No pledges with this status' : 'No pledges yet'}>
            {status ? 'Try another filter.' : 'Pledges appear here as soon as givers sign them. Each one is checked against the chain.'}
          </EmptyState>
        ) : (
          <>
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[48rem] text-left text-sm">
                <caption className="sr-only">Pledges on the shared board</caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="label py-3 pl-4 pr-3 sm:pl-0">Pledge</th>
                    <th scope="col" className="label px-3 py-3">Campaign</th>
                    <th scope="col" className="label px-3 py-3 text-right">Gives</th>
                    <th scope="col" className="label px-3 py-3 text-right">Wants</th>
                    <th scope="col" className="label px-3 py-3">Status</th>
                    <th scope="col" className="label py-3 pl-3 pr-4 sm:pr-0">Funds</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((o) => (
                    <OfferRow key={o.offerId} offer={o} campaign={campaignFor(o.campaignId, campaigns)} />
                  ))}
                </tbody>
              </table>
            </div>
            {cursor ? (
              <div className="mt-8 flex justify-center">
                <Button variant="secondary" loading={more} onClick={() => void loadMore()}>Show more</Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

function OfferRow({ offer: o, campaign }: { offer: OfferView; campaign?: BoardCampaign }) {
  const st = OFFER_STATUS[o.status];
  const give = o.gives.reduce((a, g) => a + g.amount, 0n);
  const want = o.wants.reduce((a, w) => a + w.amount, 0n);
  const shared = o.overlappingOfferIds.length;
  return (
    <tr className="row-hover">
      <td className="py-4 pl-4 pr-3 sm:pl-0">
        <Link href={`/offers/${o.offerId}`} className="rounded-sm font-mono text-xs text-accent-ink underline-offset-4 hover:underline" title={o.offerId}>
          {shortHex(o.offerId, 8, 4)}
        </Link>
        {o.firstSeenAt ? <span className="block text-xs text-ink-3">{formatDate(o.firstSeenAt)}</span> : null}
      </td>
      <td className="max-w-56 px-3 py-4">
        {campaign ? (
          <Link href={`/campaign/${campaign.slug}`} className="rounded-sm font-semibold text-ink underline-offset-4 hover:underline">{campaign.title}</Link>
        ) : (
          <span className="text-ink-3">{o.campaignId ? 'Unlisted campaign' : 'No matching campaign'}</span>
        )}
      </td>
      <td className="figure px-3 py-4 text-right font-semibold text-heading">
        {formatAmount(give)} <span className="text-xs font-medium text-ink-3">{TUSD_SYMBOL}</span>
      </td>
      <td className="figure px-3 py-4 text-right text-ink">
        {want.toLocaleString('en-US')} <span className="text-xs text-ink-3">units</span>
      </td>
      <td className="px-3 py-4">
        {/* Re-keyed on status so a change pulses once. */}
        <Status key={o.status} tone={st.tone} pulse>{st.label}</Status>
      </td>
      <td className="py-4 pl-3 pr-4 text-ink-2 sm:pr-0">{shared ? <span className="font-semibold text-accent-ink">Shared with {shared} other pledge{shared === 1 ? '' : 's'}</span> : 'Only here'}</td>
    </tr>
  );
}

export function Unavailable({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Notice
      title="Not available yet"
      action={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw aria-hidden /> Retry
          </Button>
        ) : undefined
      }
    >
      {message} No figures are shown until they can be read.
    </Notice>
  );
}

export function TableSkeleton({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      <Skeleton className="h-5 w-full" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
