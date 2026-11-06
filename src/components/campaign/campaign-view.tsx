import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import type { CampaignBundle } from '@/types/repository';
import { Container } from '@/components/ui/container';
import { Status } from '@/components/ui/status';
import { Notice } from '@/components/ui/notice';
import { CoverImage } from './cover-image';
import { CampaignChainProvider } from '@/components/chain/campaign-chain';
import { ContributeSlot, EvidenceSlot, FundingSlot, MilestonesSlot, SidebarPrivacy } from './live-sections';
import { TxHistory } from './tx-history';
import { BudgetTable } from './budget-table';
import { Paragraphs } from './paragraphs';
import { categoryLabel, VERIFICATION } from '@/lib/ui/labels';
import { TUSD_DISCLAIMER } from '@/lib/ui/format';

/** The full campaign page. Chain-backed sections read through CampaignChainProvider. */
export function CampaignView({ bundle }: { bundle: CampaignBundle }) {
  const { campaign, milestones, reviewers, evidence, transactions } = bundle;
  const address = campaign.contractAddress;
  const v = VERIFICATION[campaign.organizerVerification];

  return (
    <CampaignChainProvider address={address}>
      <Container className="pt-8 sm:pt-12">
        <nav aria-label="Breadcrumb" className="text-sm text-ink-2">
          <Link href="/explore" className="hover:text-ink">Explore</Link>
          <span aria-hidden className="mx-1.5">/</span>
          <Link href={`/explore?category=${campaign.category}`} className="hover:text-ink">{categoryLabel(campaign.category)}</Link>
        </nav>
        <h1 className="mt-3 max-w-4xl text-2xl font-semibold text-ink sm:text-3xl">{campaign.title}</h1>
        <p className="mt-3 max-w-3xl text-md text-ink-2">{campaign.summary}</p>
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-base">
          <span className="text-ink-2">Organized by <span className="font-medium text-ink">{campaign.organizerName}</span></span>
          <Status tone={v.tone}>{v.label}</Status>
        </p>

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-14 lg:gap-y-0">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <CoverImage src={campaign.coverImageUrl} alt={campaign.title} ratio="16/9" priority />
          </div>
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">

            {campaign.appStatus === 'suspended' ? (
              <Notice tone="danger" className="mb-8 lg:mt-6 lg:mb-0" title="This campaign is suspended by OpenPalm.">
                New contributions are paused while it is reviewed. Escrowed funds stay where they are.
              </Notice>
            ) : null}

            <section aria-labelledby="story" className="lg:mt-10">
              <h2 id="story" className="text-lg font-semibold text-ink">The need</h2>
              <Paragraphs text={campaign.problemStatement} className="prose-body mt-3 text-ink" />
              <Paragraphs text={campaign.description} className="prose-body mt-5" />
            </section>

            <section aria-labelledby="milestones" className="mt-14">
              <h2 id="milestones" className="text-lg font-semibold text-ink">How the money is released</h2>
              <p className="mt-1 max-w-prose text-base text-ink-2">
                Funds unlock one milestone at a time, in order. Each needs approval from two of three independent reviewers.
              </p>
              <div className="mt-6">
                {address ? <MilestonesSlot milestones={milestones} reviewers={reviewers} /> : <NoEscrow />}
              </div>
            </section>

            {campaign.budget.length ? (
              <section aria-labelledby="budget" className="mt-14">
                <h2 id="budget" className="text-lg font-semibold text-ink">Budget</h2>
                <div className="mt-4">
                  <BudgetTable lines={campaign.budget} target={campaign.targetAmount} />
                </div>
              </section>
            ) : null}

            <section aria-labelledby="evidence" className="mt-14">
              <h2 id="evidence" className="text-lg font-semibold text-ink">Evidence</h2>
              <p className="mt-1 max-w-prose text-base text-ink-2">Files stay private to reviewers. Their fingerprints (SHA-256) are committed on chain so nobody can swap them later.</p>
              <div className="mt-6">
                <EvidenceSlot evidence={evidence} milestones={milestones} />
              </div>
            </section>

            <section aria-labelledby="activity" className="mt-14">
              <h2 id="activity" className="text-lg font-semibold text-ink">Transactions</h2>
              <div className="mt-4">
                <TxHistory transactions={transactions} />
              </div>
            </section>

            {campaign.faq.length ? (
              <section aria-labelledby="faq" className="mt-14">
                <h2 id="faq" className="text-lg font-semibold text-ink">Questions</h2>
                <dl className="mt-4 divide-y divide-line border-y border-line">
                  {campaign.faq.map((f) => (
                    <div key={f.question} className="py-4">
                      <dt className="text-base font-medium text-ink">{f.question}</dt>
                      <dd className="mt-1 max-w-prose text-base text-ink-2">{f.answer}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </div>

          <aside className="lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" aria-label="Funding and contribution">
            <div className="rounded-lg border border-line bg-surface p-5 shadow-panel sm:p-6">
              {address ? <FundingSlot verifyHref={`/verify/${address}`} campaignId={campaign.id} /> : <NoEscrow />}
            </div>
            {address && campaign.appStatus === 'live' ? (
              <div className="mt-4 rounded-lg border border-line bg-surface p-5 sm:p-6">
                <h2 className="mb-4 text-md font-semibold text-ink">Contribute</h2>
                <ContributeSlot campaignId={campaign.id} campaignSlug={campaign.slug} address={address} milestones={milestones} />
              </div>
            ) : null}
            <div className="mt-4 space-y-4 px-1">
              <SidebarPrivacy contributeShown={Boolean(address) && campaign.appStatus === 'live'} />
              {address ? (
                <Link href={`/verify/${address}`} className="flex items-center gap-2 text-base font-medium text-accent-ink underline-offset-4 hover:underline">
                  <ShieldCheck className="size-4" aria-hidden /> Open the public trust record
                </Link>
              ) : null}
              <p className="text-sm text-ink-2">
                {TUSD_DISCLAIMER}
              </p>
            </div>
          </aside>
        </div>
      </Container>
    </CampaignChainProvider>
  );
}

function NoEscrow() {
  return <Notice title="The escrow for this campaign is not deployed yet.">Funding opens once it is live on chain.</Notice>;
}
