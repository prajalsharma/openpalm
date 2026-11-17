'use client';

import type { GalleryView } from './page';
import { bundle, campaigns, chainStates, evidence, fundingState, milestones, reviewers, reviewState, transactions } from './fixtures';
import { ChainStateFixtures } from '@/components/chain/use-chain-state';
import { HomeView } from '@/components/home/home-view';
import { CampaignView } from '@/components/campaign/campaign-view';
import { TrustCenter } from '@/components/verify/trust-center';
import { CreateWizard } from '@/components/create/wizard';
import { ReviewCampaign } from '@/components/review/review-campaign';
import { OrganizerManage } from '@/components/dashboard/organizer-manage';
import { PledgePanel } from '@/components/pledge/pledge-panel';
import { PledgeFiguresView } from '@/components/pledge/pledge-figures';
import type { PledgeSummaryView } from '@/lib/ui/offers';
import type { CampaignTerms } from '@/types/offers';
import { receiptStatus } from '@/components/dashboard/receipts';
import { Container } from '@/components/ui/container';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/field';
import { Listbox } from '@/components/ui/listbox';
import { Status } from '@/components/ui/status';
import { Notice } from '@/components/ui/notice';
import { EmptyState } from '@/components/ui/empty';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { ChainLoading, ChainUnavailable } from '@/components/chain/campaign-chain';
import { BackupKeysPanel } from '@/components/keys/backup-keys';
import { PageHeader } from '@/components/ui/page-header';
import type { CampaignOnChainState, ContributionReceipt } from '@/lib/chain/types';

const all: Record<string, CampaignOnChainState> = { ...chainStates, [campaigns[0]!.contractAddress!]: fundingState };

export function GalleryClient({ view }: { view: GalleryView }) {
  if (view === 'home')
    return (
      <ChainStateFixtures states={all}>
        <HomeView campaigns={campaigns} />
      </ChainStateFixtures>
    );
  if (view === 'campaign' || view === 'campaign-review') {
    const b = bundle(view === 'campaign' ? 'funding' : 'review');
    return (
      <ChainStateFixtures states={{ [b.state.address]: b.state }}>
        <CampaignView bundle={b.bundle} />
      </ChainStateFixtures>
    );
  }
  if (view === 'verify')
    return (
      <Container className="pt-10 sm:pt-14">
        <header className="border-b border-line pb-8">
          <h1 className="text-xl font-semibold sm:text-2xl">Legacy contract record</h1>
          <p className="mt-2 text-md text-ink">{campaigns[0]!.title}</p>
          <p className="mt-3 max-w-2xl text-md text-ink-2">Everything on this page is read from the chain. OpenPalm cannot edit it.</p>
        </header>
        <div className="mt-10">
          <TrustCenter
            state={{ ...reviewState, spent: [{ nonce: 'a1'.repeat(32), outcome: 'refunded' }] }}
            context={{ campaign: { title: campaigns[0]!.title, slug: campaigns[0]!.slug, metadataHash: campaigns[0]!.metadataHash }, milestones, reviewers }}
            onRefresh={() => {}}
          />
        </div>
      </Container>
    );
  if (view === 'create')
    return (
      <Container className="pt-10 sm:pt-14">
        <h1 className="text-xl font-semibold sm:text-2xl">Start a campaign</h1>
        <p className="mt-2 max-w-2xl text-md text-ink-2">Eight short steps. Your progress is kept in this browser until you submit.</p>
        <div className="mt-10">
          <CreateWizard />
        </div>
      </Container>
    );
  if (view === 'review')
    return (
      <ChainStateFixtures states={{ [reviewState.address]: reviewState }}>
        <Container className="pt-10 sm:pt-14">
          <PageHeader title="Reviews" description="Approve a milestone only when the committed file shows the money was spent as promised. Two of three reviewers must agree." />
          <section className="mt-10">
            <div className="border-b border-line pb-4">
              <h2 className="text-lg font-semibold">{campaigns[0]!.title}</h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
                <span>Your seat: 2</span>
                <Status tone="accent">Live</Status>
                <Status tone="accent">Key registered</Status>
              </p>
            </div>
            <div className="mt-6">
              <ReviewCampaign campaignId="c1" address={reviewState.address} slot={1} milestones={milestones} evidence={evidence} transactions={transactions} />
            </div>
          </section>
        </Container>
      </ChainStateFixtures>
    );
  if (view === 'manage')
    return (
      <ChainStateFixtures states={{ [reviewState.address]: { ...reviewState, milestones: [{ ...reviewState.milestones[0], status: 'REJECTED', approvals: 0, rejections: 2 }, reviewState.milestones[1], reviewState.milestones[2]] as CampaignOnChainState['milestones'], votes: [{ milestone: 0, round: 1, slot: 0, approve: false }, { milestone: 0, round: 1, slot: 2, approve: false }] } }}>
        <Container className="pt-10 sm:pt-14">
          <PageHeader title={campaigns[0]!.title} />
          <div className="mt-10">
            <OrganizerManage campaignId="c1" address={reviewState.address} milestones={milestones} evidence={evidence} reviewers={reviewers} />
          </div>
        </Container>
      </ChainStateFixtures>
    );
  if (view === 'states') return <States />;
  return <Components />;
}

function States() {
  const addr = fundingState.address;
  // Fixture figures for component review on this dev-only page. Never shown on product routes.
  const summary = (over: Partial<PledgeSummaryView>): PledgeSummaryView => ({
    campaignId: 'c1', grossPledged: 6_400_000_000n, uniqueBacking: 4_100_000_000n, overlapping: 900_000_000n, settled: 2_500_000_000n,
    liveOfferCount: 31, settledOfferCount: 12, consumedOfferCount: 4, expiredOfferCount: 1, targetFunding: 12_000_000_000n, lockedOnChain: false,
    settledSource: 'registry', settledObservedAtBlock: 182_044, computedAt: new Date().toISOString(), ...over,
  });
  const terms: CampaignTerms = {
    campaignId: '11'.repeat(32), registryAddress: '22'.repeat(32), network: 'preview', fundingColor: '33'.repeat(32),
    allocation: { campaignId: '11'.repeat(32), color: '44'.repeat(32), symbol: 'OP-FIXTURE', decimals: 0, maxSupply: 12_000n },
    priceNumerator: 1_000_000n, priceDenominator: 1n, targetFunding: 12_000_000_000n, minPledge: 1_000_000n, maxPledge: 5_000_000_000n,
    selfServeThreshold: 1_000_000_000n, deadline: Math.floor(Date.now() / 1000) + 86_400 * 20, metadataCommitment: '55'.repeat(32),
  };
  const receipt = (milestone: number, nonce: string): ContributionReceipt => ({ contractAddress: addr, network: 'preprod', campaignSlug: 'sample-1', milestone, value: 250_000_000n, coinNonce: nonce, refundSecret: '00', txId: '00', createdAt: new Date().toISOString() });
  const rs = [
    ['Held', receiptStatus(receipt(0, fundingState.pot[0]!.nonce), fundingState)],
    ['In review', receiptStatus(receipt(0, fundingState.pot[0]!.nonce), reviewState.pot.length ? { ...reviewState, pot: fundingState.pot } : reviewState)],
    ['Refundable', receiptStatus(receipt(0, fundingState.pot[0]!.nonce), { ...fundingState, status: 'FAILED_REFUNDABLE' })],
    ['Released', receiptStatus(receipt(0, 'ff'), { ...fundingState, spent: [{ nonce: 'ff', outcome: 'released' }] })],
    ['Unreachable', receiptStatus(receipt(0, 'ff'), 'error')],
  ] as const;
  return (
    <Container className="space-y-12 py-10">
      <section>
        <h2 className="mb-4 text-lg font-semibold">Pledge figures (fixtures)</h2>
        <div className="grid gap-6 lg:grid-cols-3">
          {([['Open', summary({})], ['Locked at target', summary({ settled: 12_000_000_000n, lockedOnChain: true })], ['Chain unreadable', summary({ settledSource: 'unavailable', settled: 0n, settledObservedAtBlock: null })]] as const).map(([label, s]) => (
            <div key={label} className="rounded-lg border border-line bg-surface p-6">
              <p className="mb-4 text-sm text-ink-3">{label}</p>
              <PledgeFiguresView summary={s} />
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-4 text-lg font-semibold">Pledge panel</h2>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface p-6">
            <p className="mb-4 text-sm text-ink-3">Terms not readable yet</p>
            <PledgePanel campaign={{ id: 'c1', chainCampaignId: '11'.repeat(32), slug: 'sample-1', title: 'Sample' }} terms={null} />
          </div>
          <div className="rounded-lg border border-line bg-surface p-6">
            <p className="mb-4 text-sm text-ink-3">Terms readable (fixture)</p>
            <PledgePanel campaign={{ id: 'c1', chainCampaignId: '11'.repeat(32), slug: 'sample-1', title: 'Sample' }} terms={terms} />
          </div>
        </div>
      </section>
      <section>
        <h2 className="mb-4 text-lg font-semibold">Receipt statuses</h2>
        <ul className="divide-y divide-line border-y border-line">
          {rs.map(([k, s]) => (
            <li key={k} className="flex justify-between py-2.5 text-base">
              <span>{k}{s.refundable ? ' (refund button shown)' : ''}</span>
              <Status tone={s.tone}>{s.label}</Status>
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-4 text-lg font-semibold">Chain loading</h2>
          <ChainLoading />
        </div>
        <div>
          <h2 className="mb-4 text-lg font-semibold">Indexer down</h2>
          <ChainUnavailable message="Can't read the chain right now." onRetry={() => {}} />
        </div>
      </section>
    </Container>
  );
}

function Components() {
  return (
    <Container className="space-y-12 py-10">
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Buttons</h2>
        <div className="flex flex-wrap gap-2">
          <Button>Sign pledge</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Reject</Button>
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <Button size="lg">Large</Button>
        </div>
      </section>
      <section className="grid max-w-3xl gap-6 sm:grid-cols-2">
        <Field id="g1" label="Title" hint="Shown on lists.">
          <Input id="g1" placeholder="Placeholder" />
        </Field>
        <Field id="g2" label="Amount" error="Enter an amount in tUSD.">
          <Input id="g2" aria-invalid defaultValue="abc" />
        </Field>
        <Field id="g3" label="Category">
          <Listbox id="g3" value="medical" options={[{ value: 'medical', label: 'Medical' }]} onChange={() => {}} />
        </Field>
        <Field id="g4" label="Story">
          <Textarea id="g4" rows={2} />
        </Field>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Status</h2>
        <div className="flex flex-wrap gap-5">
          <Status tone="accent">Live</Status>
          <Status tone="verified">Settled</Status>
          <Status tone="pending">In review</Status>
          <Status tone="danger">Rejected</Status>
          <Status tone="neutral">Completed</Status>
          <Status tone="muted">Locked</Status>
        </div>
      </section>
      <section className="grid gap-3 lg:grid-cols-2">
        <Notice title="Info notice">Plain supporting text.</Notice>
        <Notice tone="pending" title="Pending notice">Waiting on reviewers.</Notice>
        <Notice tone="danger" title="Danger notice">Something failed.</Notice>
        <Notice tone="success" title="Success notice">Confirmed on chain.</Notice>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Transaction stages</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <TxProgress stage="proving" />
          <TxProgress stage="awaiting-signature" />
          <TxProgress stage="confirming" />
          <TxProgress stage="finalized" />
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Wallet and chain errors</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <ChainErrorNotice error={{ code: 'WALLET_NOT_FOUND', message: '' }} />
          <ChainErrorNotice error={{ code: 'WRONG_NETWORK', message: '' }} network="preprod" />
          <ChainErrorNotice error={{ code: 'INSUFFICIENT_FUNDS', message: 'Add tUSD to this wallet, then retry.' }} />
          <ChainErrorNotice error={{ code: 'WALLET_REJECTED', message: '' }} />
          <ChainErrorNotice error={{ code: 'CONTRACT_REJECTED', message: 'Contribution exceeds what this milestone still needs' }} />
          <ChainErrorNotice error={{ code: 'MISSING_SECRET', message: '' }} />
        </div>
      </section>
      <EmptyState title="No receipts in this browser" action={<Button variant="secondary">Find a campaign</Button>}>Receipts are saved only where you gave.</EmptyState>
      <BackupKeysPanel />
    </Container>
  );
}
