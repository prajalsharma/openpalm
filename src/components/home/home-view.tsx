import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { CampaignCard, CampaignGrid, FeaturedCampaign } from '@/components/campaign/campaign-card';
import { EmptyState } from '@/components/ui/empty';
import { LogoSymbol } from '@/components/site/logo';
import { CATEGORIES } from '@/lib/ui/labels';
import { PledgeFlow } from './pledge-flow';
import { WhoSeesWhat } from '@/components/campaign/who-sees-what';

export function HomeView({ lead, rest, total }: { lead: Campaign | null; rest: Campaign[]; total: number }) {
  return (
    <>
      <HomeHero />
      <Rules />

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
  { title: 'Nothing moves until it is earned.', body: 'Funds settle only when three named reviewers attest and the target is met. A copycat appeal has nothing to collect.' },
  { title: 'Your money stays in your wallet.', body: 'A pledge is a signed promise, not a transfer. Spend the money elsewhere and the pledge ends on its own.' },
  { title: 'Pledging costs you nothing.', body: 'No fee to pledge. The campaign pays the network fee when it settles.' },
  { title: 'Anyone can check the totals.', body: 'Verify pages read straight from the chain. No wallet, no account, no trust in us required.' },
];

export function HomeHero() {
  return (
    <Container className="pb-20 pt-10 sm:pb-24 sm:pt-16">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14">
        <div className="rise">
          <h1 className="text-[2.25rem] leading-[1.06] font-semibold sm:text-[3rem] lg:text-[3.25rem]">
            <span className="block">Proof for every cause.</span>
            <span className="block text-accent-ink">Privacy where it protects people.</span>
          </h1>
          <p className="max-w-xl pt-6 text-md text-ink-2 sm:text-lg sm:leading-8">
            Nothing moves until named reviewers attest and the target is met. Until then your money stays in your wallet, and no donor list exists.
          </p>
          <div className="flex flex-wrap gap-3 pt-8">
            <ButtonLink href="/explore" size="lg">
              Discover causes
            </ButtonLink>
            <ButtonLink href="/verify" size="lg" variant="secondary">
              Verify a campaign
            </ButtonLink>
          </div>
        </div>
        <PledgeFlow className="enter" />
      </div>
    </Container>
  );
}

function Rules() {
  return (
    <section aria-labelledby="rules" className="brand-panel">
      <Container className="py-20 sm:py-24">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)] lg:gap-20">
          <div className="reveal">
            <LogoSymbol size={36} onDark />
            <h2 id="rules" className="mt-6 max-w-[16ch] text-xl font-semibold text-on-brand-surface sm:text-2xl">Why a copycat appeal can&apos;t collect</h2>
            <p className="mt-4 max-w-sm text-base text-on-brand-surface/75">Scams follow every disaster. Here there is nothing to take until the right people sign and the goal is real.</p>
          </div>
          <ol className="reveal-stagger grid gap-x-12 gap-y-10 sm:grid-cols-2">
            {RULES.map((r, i) => (
              <li key={r.title} className="border-t border-on-brand-surface/15 pt-6">
                <span aria-hidden className="figure text-sm font-semibold text-sage">{String(i + 1).padStart(2, '0')}</span>
                <h3 className="mt-3 text-md font-semibold text-on-brand-surface">{r.title}</h3>
                <p className="mt-2 text-sm leading-6 text-on-brand-surface/75">{r.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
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
          <div className="reveal">
            <h2 id="how" className="text-xl font-semibold sm:text-2xl">How a pledge works</h2>
            <p className="mt-4 max-w-sm text-base text-ink-2">A pledge is a signed promise, not a transfer. Nothing leaves your wallet until the campaign settles.</p>
          </div>
          <ol className="reveal-stagger border-t border-line">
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
        <div className="reveal max-w-2xl">
          <h2 id="privacy-h" className="text-xl font-semibold sm:text-2xl">Who sees what</h2>
          <p className="mt-4 text-base text-ink-2">
            Privacy is on for every giver at no cost. It matters most for people giving to causes that are dangerous to support, and for beneficiaries whose need is sensitive.
          </p>
        </div>
        <WhoSeesWhat className="mt-12" />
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
