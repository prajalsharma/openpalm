import { ArrowRight } from 'lucide-react';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { LogoSymbol } from '@/components/site/logo';
import { Reveal } from '@/components/motion/reveal';
import { Highlight } from '@/components/motion/highlight';
import { PledgeFlow } from './pledge-flow';
import { HeroParallax } from './hero-parallax';
import { ProblemChapters } from './problem-chapters';
import { BreachCompare, BreachEvidence } from './breach-compare';
import { DonorReviewer } from './donor-reviewer';
import { HowItWorks } from './how-it-works';
import { TrustBand } from './trust-band';
import { CampaignShowcase } from './campaign-showcase';

/*
 * Home, told as a story (docs/design/MOTION_REFERENCES.md has the per-section references):
 *   hero            proof first, privacy second; the shared-pledge scene plays once
 *   the problem     six real cases with sources, each answered (sticky stage)
 *   breach          what a leak would expose: typical platform vs OpenPalm
 *   who sees what   a sensitive campaign, donor view vs reviewer view
 *   how it works    the hero scene, step by step (pinned on desktop)
 *   why it holds up the four rules, icons drawn on view
 *   causes          the three demonstrations
 *   close           Deep Forest band, tagline in Sage
 */
export function HomeView({ campaigns }: { campaigns: Campaign[] }) {
  return (
    <div className="ends-on-band overflow-x-clip">
      <HomeHero />
      <ProblemChapters />
      <Breach />
      <SeesWhat />
      <HowItWorks />
      <TrustBand
        intro={
          <Reveal>
            <h2 id="holds" className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold">
              Why it holds up
            </h2>
            <p className="mt-4 max-w-sm text-base text-ink-2">Four rules, enforced by the contract rather than by our good intentions.</p>
          </Reveal>
        }
      />
      <CampaignShowcase campaigns={campaigns} />
      <ClosingBand />
    </div>
  );
}

/*
 * Hero entrance (CSS, runs before hydration):
 *     60ms  line 1 rises out of its mask        (700ms, ease-calm)
 *    140ms  line 2
 *    280ms  paragraph fades in, blur 4px -> 0  (600ms)
 *    360ms  actions
 *      0ms  scene plays its 2.4s one-shot story
 */
export function HomeHero() {
  return (
    <section aria-labelledby="hero-h" className="relative">
      <Container className="pt-12 pb-24 sm:pt-20 sm:pb-28 lg:pt-24 lg:pb-32">
        <div className="grid items-center gap-14 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
          <div>
            <h1 id="hero-h" className="text-[clamp(2.4rem,4.5vw,3.75rem)] leading-[1.05] font-semibold tracking-[-0.035em]">
              <span className="mask-line" style={{ ['--i' as string]: 0 }}>
                <span>Proof for every cause.</span>
              </span>
              <span className="mask-line text-accent-ink" style={{ ['--i' as string]: 1 }}>
                <span>Privacy where it protects people.</span>
              </span>
            </h1>
            <p className="fade-in max-w-xl pt-7 text-md text-ink-2 sm:text-lg sm:leading-8" style={{ ['--i' as string]: 1 }}>
              Nothing moves until named reviewers attest and the target is met. Until then your money stays in your wallet, and no donor list exists.
            </p>
            <div className="fade-in flex flex-wrap gap-3 pt-9" style={{ ['--i' as string]: 2 }}>
              <ButtonLink href="/explore" size="lg" className="group pr-2.5">
                Discover causes
                <span className="btn-orb" aria-hidden>
                  <ArrowRight />
                </span>
              </ButtonLink>
              <ButtonLink href="/verify" size="lg" variant="secondary">
                Verify a campaign
              </ButtonLink>
            </div>
          </div>
          <HeroParallax className="fade-in">
            <PledgeFlow />
          </HeroParallax>
        </div>
      </Container>
    </section>
  );
}

function Breach() {
  return (
    <section aria-labelledby="breach-h" className="border-b border-line">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-12 px-4 py-24 sm:px-6 sm:py-32 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16 lg:px-8">
        <Reveal>
          <h2 id="breach-h" className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold">
            What a breach would expose
          </h2>
          <p className="mt-4 max-w-md text-base text-ink-2">
            Every platform gets breached or asked for its records sooner or later. What matters is what it kept. Flip the switch.
          </p>
          <BreachEvidence className="mt-10 max-w-md" />
        </Reveal>
        <Reveal variant="scale">
          <BreachCompare />
        </Reveal>
      </div>
    </section>
  );
}

function SeesWhat() {
  return (
    <section id="privacy" aria-labelledby="sees-h" className="scroll-mt-20">
      <div className="mx-auto w-full max-w-6xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
        <Reveal className="max-w-2xl">
          <h2 id="sees-h" className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold">
            Donors know it was checked, not who it helps.
          </h2>
          <p className="mt-4 text-base text-ink-2">
            For a sensitive campaign, such as a fund to help someone leave an abusive home, the evidence stays with three named reviewers. Donors and the public see their attestations and a fingerprint of each file. Nobody can follow the person through campaign updates.
          </p>
        </Reveal>
        <Reveal className="mt-12">
          <DonorReviewer />
        </Reveal>
      </div>
    </section>
  );
}

function ClosingBand() {
  return (
    <section aria-labelledby="close-h" className="brand-panel">
      <div className="mx-auto w-full max-w-6xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
        <Reveal className="max-w-3xl">
          <LogoSymbol size={40} onDark />
          <h2 id="close-h" className="mt-8 text-[clamp(2rem,4.4vw,3.5rem)] leading-[1.06] font-semibold text-warm">
            Back a cause <Highlight text="without becoming a record." />
          </h2>
          <p className="mt-6 text-lg font-medium text-sage sm:text-xl">Private giving. Public proof.</p>
          <div className="mt-10 flex flex-wrap gap-3">
            <ButtonLink href="/explore" size="lg" className="group bg-sage pr-2.5 text-dark hover:bg-warm">
              Discover causes
              <span className="btn-orb" aria-hidden>
                <ArrowRight />
              </span>
            </ButtonLink>
            <ButtonLink href="/create" size="lg" variant="secondary" className="border-sage/60 text-warm hover:border-sage hover:bg-warm/10">
              Start a campaign
            </ButtonLink>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
