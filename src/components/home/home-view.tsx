import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { SearchForm } from '@/components/explore/search-form';
import { CampaignCard, CampaignGrid, FeaturedCampaign } from '@/components/campaign/campaign-card';
import { EmptyState } from '@/components/ui/empty';
import { LogoSymbol } from '@/components/site/logo';
import { CATEGORIES } from '@/lib/ui/labels';

export function HomeView({ lead, rest, total }: { lead: Campaign | null; rest: Campaign[]; total: number }) {
  return (
    <>
      <HomeHero />

      {lead ? (
        <section aria-labelledby="featured" className="border-t border-line">
          <Container className="py-16 sm:py-20">
            <h2 id="featured" className="sr-only">Featured campaign</h2>
            <FeaturedCampaign campaign={lead} />
          </Container>
        </section>
      ) : null}

      <section aria-labelledby="recent" className="border-t border-line">
        <Container className="py-16 sm:py-20">
          <div className="mb-10 flex items-baseline justify-between gap-4">
            <h2 id="recent" className="text-xl font-semibold">Causes open for pledges</h2>
            {total > 0 ? (
              <Link href="/explore?sort=newest" className="inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-accent-ink underline-offset-4 hover:underline">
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
            <EmptyState title={lead ? 'No other campaigns yet' : 'No campaigns are open yet'} action={<ButtonLink href="/create">Start a campaign</ButtonLink>}>
              Campaigns appear here after an admin checks the organiser and three named reviewers sign off on publication.
            </EmptyState>
          )}
        </Container>
      </section>

      <HowItWorks />
      <PrivacyLine />
      <Causes />
    </>
  );
}

const RULES: { title: string; body: string }[] = [
  { title: 'Nothing moves until it is earned.', body: 'Funds settle only when named reviewers attest and the target is met. A copycat appeal has nothing to collect.' },
  { title: 'Your money stays in your wallet.', body: 'Spend it elsewhere at any time and your pledge ends on its own. No refund step.' },
  { title: 'Pledging costs you no fee.', body: 'The campaign pays the network fee when it settles.' },
  { title: 'Anyone can check the totals.', body: 'Verify pages read straight from the chain. No wallet or account needed.' },
];

export function HomeHero() {
  return (
    <Container className="pb-16 pt-12 sm:pb-20 sm:pt-20">
      <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
        <div className="enter">
          <h1 className="max-w-[15ch] text-[2.5rem] leading-[1.05] font-semibold sm:text-[3.25rem] lg:text-[3.75rem]">
            Back the causes you trust. Stay unnamed. Prove it happened.
          </h1>
          <p className="mt-6 max-w-xl text-md text-ink-2 sm:text-lg sm:leading-8">Your money stays with you until the cause is verified and funded.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/explore" size="lg">
              Discover causes
            </ButtonLink>
            <ButtonLink href="/verify" size="lg" variant="secondary">
              Verify a campaign
            </ButtonLink>
          </div>
          <SearchForm className="mt-10 max-w-lg" />
        </div>

        <section aria-labelledby="rules" className="enter rounded-xl bg-brand-surface p-6 text-on-brand-surface sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <h2 id="rules" className="text-lg font-semibold text-on-brand-surface">How your money is protected</h2>
            <LogoSymbol size={32} onDark />
          </div>
          <ol className="mt-6 divide-y divide-on-brand-surface/12">
            {RULES.map((r) => (
              <li key={r.title} className="py-4 first:pt-0 last:pb-0">
                <p className="text-base font-semibold text-on-brand-surface">{r.title}</p>
                <p className="mt-1 text-sm leading-6 text-on-brand-surface/75">{r.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Container>
  );
}

const STEPS: { title: string; body: string }[] = [
  { title: 'Pledge', body: 'You sign a pledge for an amount in tUSD. The money stays in your wallet and your name is not attached.' },
  { title: 'Back more than one cause', body: 'The same funds can be pledged to several campaigns. Whichever settles first uses them, and the other pledges end on their own.' },
  { title: 'Settle', body: 'When the target is met and reviewers have attested, one public transaction moves the pledged funds to the campaign.' },
  { title: 'Prove it', body: 'Settled totals, reviewer attestations and evidence fingerprints are on chain for anyone to check.' },
];

function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how" className="scroll-mt-20 border-t border-line bg-surface">
      <Container className="py-20 sm:py-24">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-20">
          <div>
            <h2 id="how" className="text-xl font-semibold sm:text-2xl">How a pledge works</h2>
            <p className="mt-4 max-w-sm text-base text-ink-2">A pledge is a signed promise, not a transfer. Nothing leaves your wallet until the campaign settles.</p>
          </div>
          <ol className="border-t border-line">
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4 border-b border-line py-6 sm:grid-cols-[3rem_14rem_minmax(0,1fr)] sm:gap-x-6">
                <span aria-hidden className="pt-0.5 text-sm font-semibold text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
                <h3 className="text-md font-semibold">{s.title}</h3>
                <p className="col-start-2 mt-1 text-base text-ink-2 sm:col-start-3 sm:mt-0">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  );
}

function PrivacyLine() {
  return (
    <section id="privacy" aria-labelledby="privacy-h" className="scroll-mt-20 border-t border-line">
      <Container className="py-20 sm:py-24">
        <h2 id="privacy-h" className="max-w-2xl text-xl font-semibold sm:text-2xl">Givers stay private. Causes and outcomes are public.</h2>
        <div className="mt-12 grid gap-10 md:grid-cols-2 md:gap-16">
          <div>
            <h3 className="label !text-accent-ink">Private</h3>
            <ul className="mt-4 space-y-3 text-base text-ink-2">
              <li>Who gave. The chain sees a shielded coin, not a person. There is no donor list.</li>
              <li>Your pledge receipts. They stay on this device unless you download a backup.</li>
              <li>Evidence files. Only the campaign&apos;s reviewers and admins can open them.</li>
            </ul>
          </div>
          <div>
            <h3 className="label !text-accent-ink">Public</h3>
            <ul className="mt-4 space-y-3 text-base text-ink-2">
              <li>Organisers and reviewers, by name.</li>
              <li>Pledge amounts on the shared board, and every settled total.</li>
              <li>Reviewer attestations and evidence fingerprints, on chain.</li>
            </ul>
          </div>
        </div>
      </Container>
    </section>
  );
}

function Causes() {
  return (
    <section aria-labelledby="categories" className="border-t border-line">
      <Container className="py-16 sm:py-20">
        <h2 id="categories" className="text-lg font-semibold">Browse by cause</h2>
        <ul className="mt-6 flex flex-wrap gap-3">
          {CATEGORIES.map((c) => (
            <li key={c.value}>
              <Link
                href={`/explore?category=${c.value}`}
                title={c.blurb}
                className="group inline-flex h-11 items-center gap-2 rounded-full border border-line-strong px-5 text-sm font-semibold text-ink transition-colors duration-150 hover:border-accent hover:text-accent-ink"
              >
                {c.label}
                <ArrowRight className="size-4 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-accent-ink" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
