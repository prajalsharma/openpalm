'use client';

import NumberFlow from '@number-flow/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CHAPTERS, NUMBERED_SOURCES, sourceLine, sourceNumbers, type Chapter } from '@/lib/ui/story';
import { Container } from '@/components/ui/container';
import { LogoSymbol } from '@/components/site/logo';
import { Reveal } from '@/components/motion/reveal';
import { ScrollWords } from '@/components/motion/scroll-words';
import { StatFlow, FLOW_TIMING } from '@/components/motion/stat-flow';
import { cn } from '@/lib/ui/cn';

/*
 * "The problem": six real cases, told as a sticky scrollytelling stage (Pudding sticky pattern +
 * Scrollama-style offset 0.5; MOTION_REFERENCES #4). Natural scrolling, no scroll-jacking:
 *
 *   left (lg+, sticky)   chapter rail + the active chapter's sourced figure (NumberFlow, one change per step)
 *   right (scrolls)      per chapter: title, sentence (scroll-linked word reveal, #3), OWID-style source
 *                        line with footnote markers (#5), then "How OpenPalm changes this" sliding in
 *   below                numbered sources list with back-links
 *
 * Under lg the figure sits inline in each chapter. Reduced motion: everything static and complete.
 */
const ACTIVE_MARGIN = '-50% 0px -50% 0px';

export function ProblemChapters() {
  const [active, setActive] = useState(0);
  const steps = useRef<(HTMLElement | null)[]>([]);
  const reduce = useReducedMotion();

  useEffect(() => {
    const els = steps.current.filter(Boolean) as HTMLElement[];
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { rootMargin: ACTIVE_MARGIN },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const goTo = (i: number) => {
    const el = steps.current[i];
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3;
    if (window.__lenis) window.__lenis.scrollTo(top);
    else window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
  };

  const ch = CHAPTERS[active]!;

  return (
    <section id="why" aria-labelledby="why-h" className="story scroll-mt-16">
      <Container className="pt-24 pb-10 sm:pt-32">
        <Reveal className="max-w-3xl">
          <h2 id="why-h" className="text-[clamp(2rem,4.2vw,3.25rem)] leading-[1.08] font-semibold text-warm">
            Giving should not make you a record.
          </h2>
          <p className="mt-6 max-w-2xl text-md leading-8 text-sage">
            Crowdfunding is how the world answers a crisis. It is also where donors get named, funds get ordered to hand over lists, and copycats collect. Six real cases, each with its source.
          </p>
        </Reveal>
      </Container>

      <Container>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          {/* Sticky stage (lg+) */}
          <div className="hidden lg:block">
            <div className="sticky top-0 flex h-dvh flex-col justify-center py-24">
              <ol className="space-y-2.5" aria-label="Chapters">
                {CHAPTERS.map((c, i) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => goTo(i)}
                      data-active={i === active}
                      aria-current={i === active ? 'step' : undefined}
                      className="story-rail-item group flex w-full items-center gap-4 rounded-sm text-left text-sm font-semibold text-sage"
                    >
                      <span aria-hidden className="story-rail-tick block h-px w-10 shrink-0" />
                      <span className="truncate group-hover:text-warm">{c.title}</span>
                    </button>
                  </li>
                ))}
              </ol>

              <div className="mt-14 min-h-[13rem]" aria-live="polite">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={ch.stat ? 'n' : 'w'}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? undefined : { opacity: 0, y: -8 }}
                    transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
                  >
                    {ch.stat ? (
                      <p className="text-[clamp(3.75rem,6.6vw,6.25rem)] leading-none font-semibold tracking-[-0.035em] text-warm">
                        {ch.stat.prefix === 'At least ' ? <span className="mb-3 block text-[0.24em] font-medium tracking-normal text-sage">At least</span> : null}
                        <NumberFlow
                          value={ch.stat.value}
                          prefix={ch.stat.prefix === 'At least ' ? undefined : ch.stat.prefix}
                          suffix={ch.stat.suffix}
                          locales="en-GB"
                          transformTiming={FLOW_TIMING.transform}
                          spinTiming={FLOW_TIMING.spin}
                          opacityTiming={FLOW_TIMING.opacity}
                          respectMotionPreference
                        />
                      </p>
                    ) : (
                      <p className="text-[clamp(2.75rem,4.8vw,4.5rem)] leading-[1.02] font-semibold tracking-[-0.03em] text-warm">{ch.statWord?.text}</p>
                    )}
                  </motion.div>
                </AnimatePresence>
                <p className="mt-4 text-md font-medium text-sage">{ch.stat?.caption ?? ch.statWord?.caption}</p>
                <SourceLine chapter={ch} compact />
              </div>
            </div>
          </div>

          {/* Chapters */}
          <div>
            {CHAPTERS.map((c, i) => (
              <article
                key={c.id}
                ref={(el) => {
                  steps.current[i] = el;
                }}
                data-index={i}
                aria-labelledby={`ch-${c.id}`}
                className={cn(
                  'flex flex-col justify-center border-t border-sage/15 py-14 lg:min-h-[88vh] lg:border-t-0 lg:py-20',
                  i === 0 && 'border-t-0',
                )}
              >
                <div className="lg:hidden">
                  {c.stat ? (
                    <p className="text-[clamp(3rem,14vw,4.5rem)] leading-none font-semibold tracking-[-0.035em] text-warm">
                      {c.stat.prefix === 'At least ' ? <span className="mb-2 block text-[0.3em] font-medium tracking-normal text-sage">At least</span> : null}
                      <StatFlow value={c.stat.value} prefix={c.stat.prefix === 'At least ' ? undefined : c.stat.prefix} suffix={c.stat.suffix} />
                    </p>
                  ) : (
                    <p className="text-[clamp(2.25rem,10vw,3.25rem)] leading-[1.05] font-semibold tracking-[-0.03em] text-warm">{c.statWord?.text}</p>
                  )}
                  <p className="mt-3 text-base font-medium text-sage">{c.stat?.caption ?? c.statWord?.caption}</p>
                </div>

                <h3 id={`ch-${c.id}`} className="mt-8 text-[clamp(1.5rem,2.4vw,2rem)] leading-tight font-semibold text-warm lg:mt-0">
                  {c.title}
                </h3>
                <ScrollWords text={c.line} className="mt-5 max-w-[34rem] text-md leading-8 text-warm/90 sm:text-lg sm:leading-9" />
                <SourceLine chapter={c} />

                <Reveal variant="right" amount={0.6} className="mt-10 max-w-[34rem]">
                  <div className="rounded-xl bg-[var(--story-raise)] p-6 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--sage)_18%,transparent)] sm:p-7">
                    <p className="flex items-center gap-2.5 text-sm font-semibold text-sage">
                      <LogoSymbol size={20} onDark /> How OpenPalm changes this
                    </p>
                    <p className="mt-3 text-md leading-7 font-semibold text-warm sm:text-lg sm:leading-8">{c.answer}</p>
                  </div>
                </Reveal>
              </article>
            ))}
          </div>
        </div>

        <SourcesList className="border-t border-sage/15 pt-12 pb-24 sm:pb-32" />
      </Container>
    </section>
  );
}

/** "Source: Org (Year) ↗" with footnote markers into the numbered list (OWID line + Pudding markers). */
function SourceLine({ chapter, compact }: { chapter: Chapter; compact?: boolean }) {
  const nums = sourceNumbers(chapter.id);
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm text-sage', compact ? 'mt-5' : 'mt-6')}>
      <span className="font-semibold">Source:</span>
      {nums.map((s, i) => (
        <span key={s.n} className="inline-flex items-baseline">
          <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-u inline-flex items-baseline gap-0.5 rounded-sm font-medium text-warm/90 hover:text-warm">
            {sourceLine(s)}
            <ArrowUpRight className="size-3.5 self-center" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          {compact ? null : (
            <sup className="ml-0.5">
              <a id={`fn-${s.n}`} href={`#src-${s.n}`} className="rounded-sm px-0.5 text-xs font-semibold text-sage hover:text-warm" aria-label={`Source note ${s.n}`}>
                [{s.n}]
              </a>
            </sup>
          )}
          {i < nums.length - 1 ? <span aria-hidden className="ml-1.5">·</span> : null}
        </span>
      ))}
    </p>
  );
}

export function SourcesList({ className, tone = 'dark' }: { className?: string; tone?: 'dark' | 'light' }) {
  const dark = tone === 'dark';
  return (
    <div className={className}>
      <h3 id="sources" className={cn('text-md font-semibold', dark ? 'text-warm' : 'text-heading')}>
        Sources
      </h3>
      <ol className={cn('mt-5 grid gap-x-12 gap-y-3 text-sm sm:grid-cols-2', dark ? 'text-sage' : 'text-ink-2')}>
        {NUMBERED_SOURCES.map((s) => (
          <li key={s.n} id={`src-${s.n}`} className="flex scroll-mt-28 gap-3">
            <span className={cn('figure w-6 shrink-0 font-semibold', dark ? 'text-warm/70' : 'text-ink-3')}>{s.n}.</span>
            <span className="min-w-0">
              <a href={s.href} target="_blank" rel="noopener noreferrer" className={cn('link-u rounded-sm font-medium', dark ? 'text-warm/90 hover:text-warm' : 'text-accent-ink')}>
                {s.label}
                {s.year ? ` (${s.year})` : ''} ↗<span className="sr-only">(opens in a new tab)</span>
              </a>{' '}
              <a href={`#fn-${s.n}`} className="rounded-sm px-1 font-semibold" aria-label={`Back to note ${s.n}`}>
                ⏎
              </a>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
