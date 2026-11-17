'use client';

import { useEffect, useRef, useState } from 'react';
import { PledgeFlow, type FlowStage } from './pledge-flow';
import { cn } from '@/lib/ui/cn';

/*
 * How a pledge works: the hero scene reused, held at one step at a time.
 *
 * lg+ with motion: GSAP ScrollTrigger pins the section for 200vh (scrub 0.8, anticipatePin 1, snaps to
 *   the four steps; MOTION_REFERENCES #2). Scroll progress picks the step; the scene transitions
 *   between steps in CSS, and a rail fills with progress (scaleY, ease none while scrubbed).
 * Otherwise: steps scroll naturally beside a sticky scene; the step at the middle of the viewport
 *   is the active one (Scrollama offset 0.5, #4). Reduced motion: no pin, instant step changes.
 * GSAP loads only when the pinned layout applies, so mobile never downloads it.
 */
const STEPS: { title: string; body: string }[] = [
  { title: 'Pledge', body: 'You sign a pledge for an amount in tUSD. The money stays in your wallet and your name is not attached.' },
  { title: 'Back more than one cause', body: 'The same funds can be pledged to several campaigns. Whichever is funded first uses them; the other pledges end on their own.' },
  { title: 'Settle', body: 'When the target is met and the reviewers have attested, one public transaction moves the pledged funds to the campaign.' },
  { title: 'Prove it', body: 'Settled totals, reviewer attestations and evidence fingerprints are on chain for anyone to check, with no account.' },
];
const PIN = { length: '+=200%', scrub: 0.8 } as const;

export function HowItWorks() {
  const [stage, setStage] = useState<FlowStage>(1);
  const section = useRef<HTMLElement>(null);
  const rail = useRef<HTMLSpanElement>(null);
  const railBox = useRef<HTMLDivElement>(null);

  // Keep the rail ending at the last circle's centre (1.5625rem below the last step's top) at any height.
  useEffect(() => {
    const box = railBox.current;
    const last = stepEls.current[STEPS.length - 1];
    if (!box || !last) return;
    const fit = () => {
      const centre = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5625;
      box.style.setProperty('--rail-end', `${Math.max(0, last.offsetHeight - centre)}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(last);
    return () => ro.disconnect();
  }, []);
  const stepEls = useRef<(HTMLLIElement | null)[]>([]);

  // Natural-scroll mode: middle-of-viewport step is active.
  useEffect(() => {
    const els = stepEls.current.filter(Boolean) as HTMLElement[];
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (section.current?.dataset.pinned === 'true') return;
        for (const e of entries) if (e.isIntersecting) setStage((Number((e.target as HTMLElement).dataset.step) + 1) as FlowStage);
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Pinned mode (lg+, motion allowed).
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const mq = window.matchMedia('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
    let revert: (() => void) | null = null;
    let cancelled = false;

    async function setup() {
      if (!mq.matches || revert || !el) return;
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
      if (cancelled || !mq.matches) return;
      gsap.registerPlugin(ScrollTrigger);
      const stopLenis = window.__lenis?.on('scroll', ScrollTrigger.update);
      el.dataset.pinned = 'true';
      const ctx = gsap.context(() => {
        ScrollTrigger.create({
          trigger: el,
          start: 'top top',
          end: PIN.length,
          pin: true,
          scrub: PIN.scrub,
          anticipatePin: 1,
          snap: { snapTo: [0, 1 / 3, 2 / 3, 1], duration: { min: 0.2, max: 0.6 }, ease: 'power2.out', delay: 0.05 },
          onUpdate: (self) => {
            const p = self.progress;
            rail.current?.style.setProperty('--p', p.toFixed(3));
            setStage((Math.min(3, Math.floor(p * 3 + 0.5)) + 1) as FlowStage);
          },
        });
      }, el);
      revert = () => {
        ctx.revert();
        stopLenis?.();
        el.dataset.pinned = 'false';
        revert = null;
      };
    }
    const onChange = () => (mq.matches ? void setup() : revert?.());
    void setup();
    mq.addEventListener('change', onChange);
    return () => {
      cancelled = true;
      mq.removeEventListener('change', onChange);
      revert?.();
    };
  }, []);

  return (
    <section ref={section} id="how-it-works" aria-labelledby="how" data-pinned="false" className="scroll-mt-20 border-t border-line bg-surface">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-x-16 gap-y-8 px-4 py-24 sm:px-6 sm:py-28 lg:min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:content-center lg:px-8 lg:py-16">
        <div className="lg:col-start-1 lg:row-start-1">
          <h2 id="how" className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold">
            How a pledge works
          </h2>
          <p className="mt-4 max-w-sm text-base text-ink-2">A pledge is a signed promise, not a transfer. Nothing leaves your wallet until the campaign settles.</p>
        </div>

        <div className="z-[2] -mx-1 bg-surface px-1 pt-2 pb-4 max-lg:sticky max-lg:top-16 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center lg:p-0">
          <PledgeFlow stage={stage} caption={false} />
        </div>

        <div className="lg:col-start-1 lg:row-start-2">
          <div ref={railBox} className="relative" style={{ ['--rail-end' as string]: '1.5625rem' }}>
            {/* Rail runs from the centre of circle 1 to the centre of the last circle, behind the circles. */}
            <span aria-hidden className="absolute top-[1.5625rem] bottom-[var(--rail-end)] left-[0.6875rem] hidden w-px bg-line lg:block" />
            <span
              ref={rail}
              aria-hidden
              className="absolute top-[1.5625rem] bottom-[var(--rail-end)] left-[0.6875rem] hidden w-px origin-top bg-accent lg:block"
              style={{ transform: 'scaleY(var(--p, 0))' }}
            />
            <ol className="space-y-2 lg:space-y-1">
              {STEPS.map((s, i) => {
                const on = stage === i + 1;
                return (
                  <li
                    key={s.title}
                    ref={(el) => {
                      stepEls.current[i] = el;
                    }}
                    data-step={i}
                    aria-current={on ? 'step' : undefined}
                    className={cn(
                      'relative grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-4 py-3 max-lg:min-h-[40vh] max-lg:content-center',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'relative z-[1] mt-0.5 flex size-[1.375rem] items-center justify-center rounded-full text-[0.6875rem] font-bold transition-colors duration-[260ms]',
                        on ? 'bg-accent text-on-accent' : 'bg-surface text-ink-3 shadow-[inset_0_0_0_1px_var(--line-strong)]',
                      )}
                    >
                      {i + 1}
                    </span>
                    <div className={cn('transition-opacity duration-[260ms] ease-[var(--ease-out)]', on ? 'opacity-100' : 'opacity-45')}>
                      <h3 className="text-md font-semibold">{s.title}</h3>
                      <p className="mt-1 max-w-md text-base text-ink-2">{s.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
