import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import type { CampaignBundle } from '@/types/repository';
import { Container } from '@/components/ui/container';
import { Status } from '@/components/ui/status';
import { Notice } from '@/components/ui/notice';
import { CoverImage } from './cover-image';
import { CampaignChainProvider } from '@/components/chain/campaign-chain';
import { EvidenceSlot } from './live-sections';
import { MilestonePlan } from './milestone-plan';
import { TxHistory } from './tx-history';
import { BudgetTable } from './budget-table';
import { Paragraphs } from './paragraphs';
import { PledgeFigures } from '@/components/pledge/pledge-figures';
import { PledgePanel } from '@/components/pledge/pledge-panel';
import { categoryLabel, VERIFICATION } from '@/lib/ui/labels';
import { TUSD_DISCLAIMER } from '@/lib/ui/format';
import { coverFacts, DEMO_LABEL } from '@/lib/ui/campaign-meta';
import { vtName } from '@/lib/ui/vt-name';
import { WhoSeesWhat } from './who-sees-what';
import { PhotoCredit } from './photo-cover';
import { photoFor } from '@/lib/ui/campaign-photos';
import { CampaignFacts, CampaignHow, CampaignLifecycle, CampaignPurpose, CampaignRecordSection } from './campaign-brief';
import { briefFor } from '@/lib/ui/campaign-briefs';

/** The full campaign page. Progress comes from the pledge summary; nothing here is typed in. */
export function CampaignView({ bundle }: { bundle: CampaignBundle }) {
  const { campaign, milestones, reviewers, evidence, transactions } = bundle;
  const v = VERIFICATION[campaign.organizerVerification];
  const verifyHref = `/verify/campaign/${campaign.chainCampaignId}`;
  const named = reviewers.filter((r) => r.status !== 'removed').sort((a, b) => a.slot - b.slot);

  return (
    <CampaignChainProvider address={campaign.contractAddress}>
      <Container className="pt-8 sm:pt-12">
        <nav aria-label="Breadcrumb" className="text-sm font-medium text-ink-3">
          <Link href="/explore" className="rounded-sm hover:text-accent-ink">Discover</Link>
          <span aria-hidden className="mx-2">/</span>
          <Link href={`/explore?category=${campaign.category}`} className="rounded-sm hover:text-accent-ink">{categoryLabel(campaign.category)}</Link>
        </nav>
        <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-pending/40 bg-pending-soft px-3 py-1 text-xs font-semibold text-pending-ink">
          {DEMO_LABEL}. tUSD has no monetary value.
        </p>
        <h1 className="mt-4 max-w-4xl text-[clamp(1.9rem,4vw,3.25rem)] leading-[1.06] font-semibold tracking-[-0.03em]">
          <span style={{ viewTransitionName: vtName('title', campaign.slug) }}>{campaign.title}</span>
        </h1>
        <p className="mt-4 max-w-3xl text-md text-ink-2">{campaign.summary}</p>
        <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-ink-2">Organised by <span className="font-semibold text-ink">{campaign.organizerName}</span></span>
          <Status tone={v.tone}>{v.label}</Status>
        </p>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-x-16 lg:gap-y-0">
          <div className="order-1 min-w-0 lg:order-none lg:col-start-1 lg:row-start-1">
            <CoverImage src={campaign.coverImageUrl} alt={campaign.title} ratio="16/9" priority parallax sizes="(min-width: 1024px) 760px, 100vw" cover={{ ...coverFacts(campaign), size: 'page' }} vtName={vtName('cover', campaign.slug)} />
            {!campaign.coverImageUrl && photoFor(campaign.slug) ? <PhotoCredit photo={photoFor(campaign.slug)!} className="mt-2.5" /> : null}
          </div>
          <div className="order-3 min-w-0 lg:order-none lg:col-start-1 lg:row-start-2">
            {campaign.appStatus === 'suspended' ? (
              <Notice tone="danger" className="mb-10 lg:mt-8 lg:mb-0" title="This campaign is paused by OpenPalm.">
                New pledges are paused while it is reviewed. Pledged funds stay in givers&apos; wallets.
              </Notice>
            ) : null}

            <CampaignPurpose campaign={campaign} milestones={milestones} />

            <section aria-labelledby="story" className={briefFor(campaign.slug) ? 'reveal mt-16' : 'lg:mt-12'}>
              <h2 id="story" className="text-lg font-semibold">The need</h2>
              <Paragraphs text={campaign.problemStatement} className="prose-body mt-4 text-ink" />
              <CampaignFacts campaign={campaign} />
              <Paragraphs text={campaign.description} className="prose-body mt-8" />
            </section>

            <CampaignHow campaign={campaign} />
            <CampaignLifecycle campaign={campaign} milestones={milestones} />

            <section aria-labelledby="who" className="reveal mt-16">
              <h2 id="who" className="text-lg font-semibold">Who sees what</h2>
              <div className="mt-5">
                <WhoSeesWhat variant="campaign" />
              </div>
            </section>

            <section aria-labelledby="milestones" className="reveal mt-16">
              <h2 id="milestones" className="text-lg font-semibold">Milestones</h2>
              <p className="mt-2 max-w-prose text-base text-ink-2">
                Named reviewers attest to each milestone&apos;s evidence in public. They vouch for the work; they never hold the money.
              </p>
              <div className="mt-6">
                <MilestonePlan milestones={milestones} />
              </div>
            </section>

            {campaign.budget.length ? (
              <section aria-labelledby="budget" className="reveal mt-16">
                <h2 id="budget" className="text-lg font-semibold">Budget</h2>
                <div className="mt-5">
                  <BudgetTable lines={campaign.budget} target={campaign.targetAmount} />
                </div>
              </section>
            ) : null}

            <section aria-labelledby="evidence" className="reveal mt-16">
              <h2 id="evidence" className="text-lg font-semibold">Evidence</h2>
              <p className="mt-2 max-w-prose text-base text-ink-2">Files stay private to reviewers. Their fingerprints (SHA-256) are committed on chain so nobody can swap them later.</p>
              <div className="mt-6">
                <EvidenceSlot evidence={evidence} milestones={milestones} />
              </div>
            </section>

            <CampaignRecordSection campaign={campaign} />

            <section aria-labelledby="activity" className="reveal mt-16">
              <h2 id="activity" className="text-lg font-semibold">Recorded transactions</h2>
              <div className="mt-5">
                <TxHistory transactions={transactions} />
              </div>
            </section>

            {campaign.faq.length ? (
              <section aria-labelledby="faq" className="reveal mt-16">
                <h2 id="faq" className="text-lg font-semibold">Questions</h2>
                <dl className="mt-5 divide-y divide-line border-y border-line">
                  {campaign.faq.map((f) => (
                    <div key={f.question} className="py-5">
                      <dt className="text-base font-semibold text-ink">{f.question}</dt>
                      <dd className="mt-1.5 max-w-prose text-base text-ink-2">{f.answer}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </div>

          <aside className="order-2 lg:sticky lg:top-24 lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" aria-label="Pledges and progress">
            <div className="enter rounded-xl bg-surface p-6 shadow-[0_0_0_1px_var(--line),var(--shadow)]">
              <PledgeFigures campaignId={campaign.id} verifyHref={verifyHref} boardHref={`/offers?campaign=${encodeURIComponent(campaign.id)}`} />
            </div>
            {campaign.appStatus === 'live' ? (
              <div className="mt-4 rounded-xl bg-surface p-6 shadow-[0_0_0_1px_var(--line)]">
                <h2 className="sr-only">Pledge to this campaign</h2>
                <PledgePanel campaign={{ id: campaign.id, chainCampaignId: campaign.chainCampaignId, slug: campaign.slug, title: campaign.title }} terms={null} />
              </div>
            ) : null}
            <div className="mt-6 space-y-5 px-1">
              {named.length ? (
                <section aria-labelledby="reviewers">
                  <h2 id="reviewers" className="label">Named reviewers</h2>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {named.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-ink">{r.reviewerName}</span>
                        <span className="text-ink-3">{r.reviewerCommitment ? 'Key registered' : 'Invited'}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <Link href={verifyHref} className="flex w-fit items-center gap-2 rounded-sm text-sm font-semibold text-accent-ink">
                <ShieldCheck className="size-4" aria-hidden /> <span className="link-u">Open the public record</span>
              </Link>
              <p className="text-xs text-ink-3">{TUSD_DISCLAIMER}</p>
            </div>
          </aside>
        </div>
      </Container>
    </CampaignChainProvider>
  );
}
