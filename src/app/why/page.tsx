import type { Metadata } from 'next';
import { ArrowUpRight } from 'lucide-react';
import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { LogoSymbol } from '@/components/site/logo';
import { Reveal } from '@/components/motion/reveal';
import { StatFlow } from '@/components/motion/stat-flow';
import { SourcesList } from '@/components/home/problem-chapters';
import { CHAPTERS, sourceLine, sourceNumbers } from '@/lib/ui/story';

export const metadata: Metadata = {
  title: 'Why OpenPalm',
  description: 'Six real cases where giving put donors, organisers or the people they help at risk, each with its source, and how OpenPalm handles each one.',
  alternates: { canonical: '/why' },
};

/** The long-form case, written to be read calmly. Footnote markers lead to the numbered sources at the end. */
export default function WhyPage() {
  return (
    <article className="overflow-x-clip pb-8">
      <Container size="narrow" className="pt-14 sm:pt-20">
        <header className="border-b border-line pb-12">
          <h1 className="text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.05] font-semibold">
            <span className="mask-line" style={{ ['--i' as string]: 0 }}>
              <span>Why OpenPalm exists</span>
            </span>
          </h1>
          <p className="fade-in mt-6 text-md leading-8 text-ink-2 sm:text-lg sm:leading-9">
            Crowdfunding is how much of the world now answers a crisis. It is fast and generous. It is also built on trust in a platform: the platform holds a list of everyone who gave, totals are whatever the page says, and anyone can open an appeal. Below are six real cases where that went wrong, each with its source, and what OpenPalm does differently.
          </p>
          <nav aria-label="Cases" className="fade-in mt-8" style={{ ['--i' as string]: 1 }}>
            <ol className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              {CHAPTERS.map((c, i) => (
                <li key={c.id}>
                  <a href={`#${c.id}`} className="link-u font-semibold text-accent-ink">
                    {i + 1}. {c.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </header>

        {CHAPTERS.map((c, i) => {
          const nums = sourceNumbers(c.id);
          return (
            <section key={c.id} id={c.id} aria-labelledby={`${c.id}-h`} className="scroll-mt-28 border-b border-line py-16">
              <Reveal>
                <p className="text-sm font-semibold text-ink-3">Case {i + 1} of {CHAPTERS.length}</p>
                <h2 id={`${c.id}-h`} className="mt-2 text-[clamp(1.6rem,3vw,2.25rem)] leading-tight font-semibold">
                  {c.title}
                </h2>
              </Reveal>

              <div className="mt-8 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                {c.stat ? (
                  <p className="text-[clamp(2.75rem,7vw,4rem)] leading-none font-semibold tracking-[-0.035em] text-heading">
                    {c.stat.prefix === 'At least ' ? <span className="mb-2 block text-[0.3em] font-medium tracking-normal text-ink-3">At least</span> : null}
                    <StatFlow value={c.stat.value} prefix={c.stat.prefix === 'At least ' ? undefined : c.stat.prefix} suffix={c.stat.suffix} />
                  </p>
                ) : (
                  <p className="text-[clamp(2rem,5vw,2.75rem)] leading-none font-semibold tracking-[-0.03em] text-heading">{c.statWord?.text}</p>
                )}
                <p className="text-base font-medium text-ink-2">{c.stat?.caption ?? c.statWord?.caption}</p>
              </div>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5 text-sm text-ink-3">
                <span className="font-semibold">Source:</span>
                {nums.map((s, k) => (
                  <span key={s.n}>
                    <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-u inline-flex items-center gap-0.5 font-medium text-accent-ink">
                      {sourceLine(s)} <ArrowUpRight className="size-3.5" aria-hidden />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                    {k < nums.length - 1 ? <span aria-hidden> · </span> : null}
                  </span>
                ))}
              </p>

              <div className="prose-body mt-8 space-y-4 text-ink">
                {c.long.map((p, k) => (
                  <p key={k}>
                    {p}
                    {k === c.long.length - 1
                      ? nums.map((s) => (
                          <sup key={s.n} className="ml-0.5">
                            <a id={`fn-${s.n}`} href={`#src-${s.n}`} className="rounded-sm px-0.5 text-xs font-semibold text-accent-ink" aria-label={`Source note ${s.n}`}>
                              [{s.n}]
                            </a>
                          </sup>
                        ))
                      : null}
                  </p>
                ))}
              </div>

              <Reveal variant="right" className="mt-10 rounded-xl bg-accent-soft p-6 sm:p-7">
                <p className="flex items-center gap-2.5 text-sm font-semibold text-accent-ink">
                  <LogoSymbol size={20} /> How OpenPalm handles it
                </p>
                <p className="mt-3 text-md leading-7 font-semibold text-heading">{c.answer}</p>
                <p className="mt-2 text-base text-ink-2">{c.answerLong}</p>
              </Reveal>
            </section>
          );
        })}

        <section aria-labelledby="methods-h" className="py-16">
          <h2 id="methods-h" className="text-[clamp(1.6rem,3vw,2.25rem)] leading-tight font-semibold">
            Methods and notes
          </h2>
          <div className="mt-8 space-y-10">
            <Note q="Where do these figures come from?">
              Each figure is taken from the source linked beside it, as that source reports it. Nothing is combined, estimated or rounded beyond the source&apos;s own wording. The survivor case has no figure because it describes a risk survivors and their advocates plan around, not a single reported incident. Amounts and names in the illustrations on the home page are placeholders.
            </Note>
            <Note q="What can OpenPalm see?">
              <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-sage">
                <li>Campaign records: the plan, budget, milestones and status of every campaign.</li>
                <li>Who organises and who reviews each campaign, by name.</li>
                <li>Offer data on the shared pledge board: pledge amounts, the campaigns each offer backs, and when offers were published or ended.</li>
                <li>Settled totals and every settlement transaction, like anyone else.</li>
                <li>Evidence files: an OpenPalm administrator can open them, as can the organiser and the three assigned reviewers. They sit in private storage behind short-lived links.</li>
              </ul>
            </Note>
            <Note q="What can OpenPalm not see?">
              Who gave. A pledge is signed in the giver&apos;s own wallet and published as a shielded coin; it carries no name, email or card. There is no donor list on our servers, so there is nothing to leak, sell or hand over. Receipts for &quot;My pledges&quot; stay on the giver&apos;s device.
            </Note>
            <Note q="What does a sensitive campaign hide?">
              When an organiser marks a campaign sensitive, beneficiary details and evidence are shown only to the people listed above. Donors and the public see the reviewers&apos; attestations and a SHA-256 fingerprint of each file on chain, so anyone can tell that a file was checked and has not been swapped since, without seeing it.
            </Note>
            <Note q="What are the limits?">
              <ul className="mt-2 list-disc space-y-1.5 pl-5 marker:text-sage">
                <li>A giver who publishes their own receipt reveals their own pledge.</li>
                <li>A lone pledge made at an unusual time can be linked by its timing.</li>
                <li>Buying the token through an exchange carries that exchange&apos;s own identity checks. Privacy here is from the public, the platform and other donors.</li>
                <li>Indexer, node and proof-server operators can see request metadata such as IP addresses.</li>
                <li>For flood relief, many donors are happy to be public. We do not pretend privacy is the reason they would use OpenPalm; proof and scam resistance are.</li>
              </ul>
            </Note>
            <Note q="Are the campaigns on OpenPalm real?">
              Not yet. OpenPalm is built on Midnight Network and today runs on its Preview test network with a test token (tUSD) that has no monetary value. The three campaigns, in Nepal, Bhutan and Indonesia, are demonstrations built from real flood responses, labelled as such everywhere they appear. The contracts are not audited.
            </Note>
          </div>
        </section>

        <SourcesList tone="light" className="border-t border-line pt-12" />

        <div className="mt-16 flex flex-wrap gap-3">
          <ButtonLink href="/explore" size="lg">
            Discover causes
          </ButtonLink>
          <ButtonLink href="/verify" size="lg" variant="secondary">
            Verify a campaign
          </ButtonLink>
        </div>
      </Container>
    </article>
  );
}

function Note({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-md font-semibold">{q}</h3>
      <div className="mt-2 max-w-prose text-base text-ink-2">{children}</div>
    </div>
  );
}
