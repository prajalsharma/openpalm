import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { SearchForm } from '@/components/explore/search-form';
import { CampaignCard, CampaignGrid, FeaturedCampaign } from '@/components/campaign/campaign-card';
import { EmptyState } from '@/components/ui/empty';
import { CATEGORIES } from '@/lib/ui/labels';

export function HomeView({ lead, rest, total }: { lead: Campaign | null; rest: Campaign[]; total: number }) {
  return (
    <>
      <HomeHero />

      {lead ? (
        <section aria-labelledby="featured" className="border-t border-line">
          <Container className="py-14">
            <h2 id="featured" className="sr-only">Featured campaign</h2>
            <FeaturedCampaign campaign={lead} />
          </Container>
        </section>
      ) : null}

      <section aria-labelledby="recent" className="border-t border-line">
        <Container className="py-14">
          <div className="mb-8 flex items-baseline justify-between gap-4">
            <h2 id="recent" className="text-xl font-semibold text-ink">Recently approved</h2>
            {total > 0 ? (
              <Link href="/explore?sort=newest" className="inline-flex items-center gap-1 text-base font-medium text-accent-ink underline-offset-4 hover:underline">
                See all <ArrowRight className="size-4" aria-hidden />
              </Link>
            ) : null}
          </div>
          {rest.length ? (
            <CampaignGrid>
              {rest.map((c) => (
                <CampaignCard key={c.id} campaign={c} />
              ))}
            </CampaignGrid>
          ) : (
            <EmptyState title={lead ? 'No other campaigns yet' : 'No live campaigns yet'} action={<ButtonLink href="/create">Start a campaign</ButtonLink>}>
              Campaigns appear here once an admin approves them and their escrow is live on Midnight.
            </EmptyState>
          )}
        </Container>
      </section>

      <section aria-labelledby="categories" className="border-t border-line">
        <Container className="py-14">
          <h2 id="categories" className="text-xl font-semibold text-ink">Browse by cause</h2>
          <ul className="mt-8 grid border-t border-line sm:grid-cols-2 lg:grid-cols-4">
            {CATEGORIES.map((c, i) => (
              <li key={c.value} className={i > 0 ? 'border-line max-sm:border-t sm:border-l lg:border-l' : ''}>
                <Link href={`/explore?category=${c.value}`} className="group block h-full px-0 py-6 transition-colors sm:px-6 sm:first:pl-0 hover:bg-sunken/60">
                  <span className="flex items-center justify-between text-md font-semibold text-ink">
                    {c.label}
                    <ArrowRight className="size-4 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                  </span>
                  <span className="mt-1 block text-base text-ink-2">{c.blurb}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section id="how-it-works" aria-labelledby="how" className="scroll-mt-20 border-t border-line bg-surface">
        <Container className="py-16">
          <h2 id="how" className="text-xl font-semibold text-ink">How escrow works</h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            {[
              ['Campaigns are checked', 'An admin verifies the organizer and the plan, then assigns three independent reviewers.'],
              ['You give to a milestone', 'Your gift goes into a contract on Midnight, not to the organizer. Nobody can move it early.'],
              ['Evidence is reviewed', 'The organizer posts receipts or reports. Two of three reviewers must approve before money moves.'],
              ['Payout or refund', 'Approved funds go straight to the named recipient. If the target is missed, you refund with your receipt.'],
            ].map(([title, body], i) => (
              <li key={title}>
                <span aria-hidden className="flex size-8 items-center justify-center rounded-full border border-line-strong text-sm font-semibold tabular-nums text-ink">{i + 1}</span>
                <h3 className="mt-4 text-md font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-base text-ink-2">{body}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section id="privacy" aria-labelledby="privacy-h" className="scroll-mt-20 border-t border-line">
        <Container className="py-16">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <h2 id="privacy-h" className="text-xl font-semibold text-ink">What stays private, and what doesn't</h2>
              <p className="mt-3 max-w-md text-md text-ink-2">
                OpenPalm runs on Midnight, a blockchain built for data protection. Here is exactly where the line sits.
              </p>
            </div>
            <div className="grid gap-8 sm:grid-cols-2">
              <div>
                <h3 className="text-base font-semibold text-ink">Private</h3>
                <ul className="mt-3 space-y-2.5 text-base text-ink-2">
                  <li>Who gave. There is no donor list, on chain or in our database.</li>
                  <li>Your receipt and refund key. They stay in your browser unless you download a backup.</li>
                  <li>Evidence files. Only reviewers and admins can open them.</li>
                </ul>
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink">Public</h3>
                <ul className="mt-3 space-y-2.5 text-base text-ink-2">
                  <li>The amount of each contribution, as an escrow coin on the ledger.</li>
                  <li>Totals raised, released and refunded.</li>
                  <li>Evidence fingerprints and every reviewer vote, by reviewer seat.</li>
                </ul>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}

export function HomeHero() {
  return (
    <Container className="pb-16 pt-12 sm:pt-20">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-semibold text-ink sm:text-3xl">Fund verified causes, one proven milestone at a time.</h1>
        <p className="mt-5 max-w-2xl text-md text-ink-2 sm:text-lg sm:leading-8">
          Gifts wait in escrow until two of three independent reviewers approve each milestone. No donor list is ever published.
        </p>
        <SearchForm size="lg" className="mt-8 max-w-xl" />
        <p className="mt-4 text-base text-ink-2">
          Raising for someone?{' '}
          <Link href="/create" className="font-medium text-accent-ink underline-offset-4 hover:underline">
            Start a campaign
          </Link>
        </p>
      </div>
    </Container>
  );
}
