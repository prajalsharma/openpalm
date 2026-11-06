'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import type { CampaignOnChainState } from '@/lib/chain/types';
import type { Campaign, Milestone, ReviewerAssignment } from '@/types/domain';
import { useChainState } from '@/components/chain/use-chain-state';
import { ChainLoading, ChainUnavailable } from '@/components/chain/campaign-chain';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { Button } from '@/components/ui/button';
import { ExpireAction } from '@/components/chain/expire-action';
import { EmptyState } from '@/components/ui/empty';
import { CAMPAIGN_STATUS, MILESTONE_STATUS, NETWORK_LABEL } from '@/lib/ui/labels';
import { formatAmount, formatDateTime, TUSD_SYMBOL } from '@/lib/ui/format';

export interface TrustContext {
  campaign: Pick<Campaign, 'title' | 'slug' | 'metadataHash'>;
  milestones: Pick<Milestone, 'position' | 'title' | 'beneficiaryLabel'>[];
  reviewers: Pick<ReviewerAssignment, 'slot' | 'reviewerName'>[];
}

export function TrustCenterLive({ address, context }: { address: string; context: TrustContext | null }) {
  const r = useChainState(address);
  if (r.status === 'loading') return <ChainLoading lines={6} />;
  if (r.status === 'error') return <ChainUnavailable message={r.error.message} onRetry={r.error.kind === 'indexer' ? r.refresh : undefined} />;
  return <TrustCenter state={r.state} context={context} onRefresh={r.refresh} refreshing={r.refreshing} />;
}

export function TrustCenter({
  state,
  context,
  onRefresh,
  refreshing,
}: {
  state: CampaignOnChainState;
  context: TrustContext | null;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const held = state.pot.reduce((s, c) => s + c.value, 0n);
  const s = CAMPAIGN_STATUS[state.status];
  const reviewerName = (slot: number) => context?.reviewers.find((r) => r.slot === slot)?.reviewerName;
  const msTitle = (i: number) => context?.milestones.find((m) => m.position === i)?.title;
  const commitmentMatches = context?.campaign.metadataHash ? context.campaign.metadataHash.toLowerCase() === state.metadataCommitment.toLowerCase() : null;

  return (
    <div className="space-y-14">
      <section aria-labelledby="summary">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="summary" className="text-lg font-semibold text-ink">Escrow balance</h2>
          <div className="flex items-center gap-3 text-sm text-ink-2">
            <span>
              {NETWORK_LABEL[state.network] ?? state.network}
              {state.observedAtBlock !== null ? ` · block ${state.observedAtBlock.toLocaleString('en-US')}` : ''}
            </span>
            {onRefresh ? (
              <Button size="sm" variant="ghost" onClick={onRefresh} loading={refreshing}>
                {!refreshing ? <RefreshCw aria-hidden /> : null} Refresh
              </Button>
            ) : null}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-6 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Status"><Status tone={s.tone}>{s.label}</Status></Stat>
          <Stat label="Target" value={state.fundingTarget} />
          <Stat label="Raised" value={state.totalRaised} />
          <Stat label="Held in escrow" value={held} />
          <Stat label="Released" value={state.releasedTotal} />
          <Stat label="Refunded" value={state.refundedTotal} />
        </dl>
        <p className="mt-3 text-sm text-ink-2">
          {state.contributionCount} contribution{state.contributionCount === 1 ? '' : 's'} · funding deadline {formatDateTime(state.deadline * 1000)}
          {state.reviewDeadline > 0 ? ` · review deadline ${formatDateTime(state.reviewDeadline * 1000)}` : ''} · amounts in {TUSD_SYMBOL}
        </p>
        <div className="mt-4">
          <ExpireAction state={state} onDone={onRefresh} />
        </div>
      </section>

      <section aria-labelledby="config">
        <h2 id="config" className="text-lg font-semibold text-ink">Configuration fixed at deployment</h2>
        <p className="mt-1 max-w-prose text-base text-ink-2">These values cannot change after the escrow is deployed.</p>
        <dl className="mt-5 divide-y divide-line border-y border-line text-base">
          <Row label="Contract address"><Hash value={state.address} full label="contract address" /></Row>
          <Row label="Campaign ID"><Hash value={state.campaignId} label="campaign ID" /></Row>
          <Row label="Details commitment">
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <Hash value={state.metadataCommitment} label="details commitment" />
              {commitmentMatches === true ? <Status tone="accent">Matches the published campaign details</Status> : null}
              {commitmentMatches === false ? <Status tone="danger">Does not match the published campaign details</Status> : null}
            </div>
          </Row>
          <Row label="Review deadline">
            <span className="tabular-nums text-ink">{state.reviewDeadline > 0 ? formatDateTime(state.reviewDeadline * 1000) : 'Not set'}</span>
          </Row>
          <Row label="Token"><Hash value={state.tokenColor} label="token colour" /></Row>
          <Row label="Organizer key"><Hash value={state.organizerKey} label="organizer key" /></Row>
          <Row label="Platform admin key"><Hash value={state.adminKey} label="admin key" /></Row>
          {state.reviewerKeys.map((k, i) => (
            <Row key={i} label={`Reviewer seat ${i + 1}${reviewerName(i) ? ` (${reviewerName(i)})` : ''}`}>
              <Hash value={k} label={`reviewer ${i + 1} key`} />
            </Row>
          ))}
        </dl>
        <p className="mt-3 text-sm text-ink-2">Keys are one-way commitments made for this campaign only. They cannot be linked to the same person in another campaign.</p>
      </section>

      <section aria-labelledby="ms">
        <h2 id="ms" className="text-lg font-semibold text-ink">Milestones</h2>
        <div className="-mx-4 mt-5 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[46rem] text-left text-base">
            <thead>
              <tr className="border-b border-line text-sm text-ink-2">
                <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-0">Milestone</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Allocation</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Raised</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Evidence hash</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Votes</th>
                <th scope="col" className="py-2 pl-3 pr-4 font-medium sm:pr-0">Beneficiary key</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {state.milestones.map((m) => (
                <tr key={m.index} className="align-top">
                  <td className="py-3 pl-4 pr-3 sm:pl-0">
                    <span className="font-medium text-ink">{m.index + 1}</span>
                    {msTitle(m.index) ? <span className="block min-w-36 max-w-52 text-sm text-ink-2">{msTitle(m.index)}</span> : null}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatAmount(m.allocation)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatAmount(m.raised)}</td>
                  <td className="px-3 py-3"><Status tone={MILESTONE_STATUS[m.status].tone}>{MILESTONE_STATUS[m.status].label}</Status></td>
                  <td className="px-3 py-3">
                    {m.evidenceHash ? (
                      <>
                        <Hash value={m.evidenceHash} label="evidence hash" />
                        <span className="block text-sm text-ink-2">Round {m.evidenceRound}</span>
                      </>
                    ) : (
                      <span className="text-ink-3">None</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className="text-accent-ink">{m.approvals} for</span>
                    <span className="block text-sm text-ink-2">{m.rejections} against</span>
                  </td>
                  <td className="py-3 pl-3 pr-4 sm:pr-0"><Hash value={m.beneficiaryKey} label="beneficiary key" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="votes">
        <h2 id="votes" className="text-lg font-semibold text-ink">Reviewer votes</h2>
        <p className="mt-1 text-base text-ink-2">Each seat can vote once per evidence round.</p>
        <div className="mt-5">
          {state.votes.length ? (
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[28rem] text-left text-base">
                <thead>
                  <tr className="border-b border-line text-sm text-ink-2">
                    <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-0">Milestone</th>
                    <th scope="col" className="px-3 py-2 font-medium">Round</th>
                    <th scope="col" className="px-3 py-2 font-medium">Reviewer seat</th>
                    <th scope="col" className="py-2 pl-3 pr-4 font-medium sm:pr-0">Vote</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[...state.votes]
                    .sort((a, b) => a.milestone - b.milestone || a.round - b.round || a.slot - b.slot)
                    .map((v) => (
                      <tr key={`${v.milestone}-${v.round}-${v.slot}`}>
                        <td className="py-2.5 pl-4 pr-3 tabular-nums sm:pl-0">{v.milestone + 1}</td>
                        <td className="px-3 py-2.5 tabular-nums">{v.round}</td>
                        <td className="px-3 py-2.5">
                          Seat {v.slot + 1}
                          {reviewerName(v.slot) ? <span className="text-ink-2"> · {reviewerName(v.slot)}</span> : null}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 sm:pr-0">
                          <Status tone={v.approve ? 'accent' : 'danger'}>{v.approve ? 'Approve' : 'Reject'}</Status>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No votes yet">Votes appear once the organizer commits evidence for a milestone.</EmptyState>
          )}
        </div>
      </section>

      <section aria-labelledby="coins">
        <h2 id="coins" className="text-lg font-semibold text-ink">Coins in escrow</h2>
        <p className="mt-1 max-w-prose text-base text-ink-2">Every contribution is held as its own coin. Its value is public; no owner is recorded.</p>
        <div className="mt-5">
          {state.pot.length ? (
            <CoinTable rows={state.pot.map((c) => ({ nonce: c.nonce, value: c.value, milestone: c.milestone }))} />
          ) : (
            <EmptyState title="The escrow holds no coins">Either nothing has been contributed yet, or everything has been released or refunded.</EmptyState>
          )}
        </div>
      </section>

      <section aria-labelledby="spent">
        <h2 id="spent" className="text-lg font-semibold text-ink">Payouts and refunds</h2>
        <div className="mt-5">
          {state.spent.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {state.spent.map((c) => (
                <li key={c.nonce} className="flex items-center justify-between gap-4 py-2.5">
                  <Hash value={c.nonce} label="coin nonce" />
                  <Status tone={c.outcome === 'released' ? 'accent' : 'neutral'}>{c.outcome === 'released' ? 'Paid to beneficiary' : 'Refunded to contributor'}</Status>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Nothing paid out or refunded yet" />
          )}
        </div>
      </section>

      {context ? (
        <p className="text-base text-ink-2">
          Campaign page:{' '}
          <Link href={`/campaign/${context.campaign.slug}`} className="font-medium text-accent-ink underline-offset-4 hover:underline">
            {context.campaign.title}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function Stat({ label, value, children }: { label: string; value?: bigint; children?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{children ?? formatAmount(value ?? 0n)}</dd>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-ink-2">{label}</dt>
      <dd className="min-w-0 sm:text-right">{children}</dd>
    </div>
  );
}

function CoinTable({ rows }: { rows: { nonce: string; value: bigint; milestone: number }[] }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[26rem] text-left text-base">
        <thead>
          <tr className="border-b border-line text-sm text-ink-2">
            <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-0">Coin</th>
            <th scope="col" className="px-3 py-2 font-medium">Milestone</th>
            <th scope="col" className="py-2 pl-3 pr-4 text-right font-medium sm:pr-0">Value ({TUSD_SYMBOL})</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((c) => (
            <tr key={c.nonce}>
              <td className="py-2.5 pl-4 pr-3 sm:pl-0"><Hash value={c.nonce} label="coin nonce" /></td>
              <td className="px-3 py-2.5 tabular-nums">{c.milestone + 1}</td>
              <td className="py-2.5 pl-3 pr-4 text-right tabular-nums sm:pr-0">{formatAmount(c.value, { precise: true })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
