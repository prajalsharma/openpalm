'use client';

import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

/*
 * "Why it holds up": the four rules, each with a line icon drawn in the logo's language
 * (single stroke weight, round caps and joins). Icons draw themselves once in view:
 * pathLength 0 -> 1, 0.9s, ease-calm, 0.12s between strokes and between icons (MOTION_REFERENCES #13).
 * Reduced motion: icons are drawn from the start.
 */
const EASE_CALM = [0.22, 1, 0.36, 1] as const;
const DRAW = { duration: 0.9, stagger: 0.12 } as const;

type Stroke = { d?: string; circle?: [number, number, number]; ellipse?: [number, number, number, number] };

const RULES: { title: string; body: string; strokes: Stroke[] }[] = [
  {
    title: 'Nothing moves until it is earned.',
    body: 'Funds settle only when three named reviewers attest and the target is met. A copycat appeal has nothing to collect.',
    strokes: [{ d: 'M4.5 12.5a7.5 7.5 0 0 0 15 0' }, { d: 'M12 15.5V5' }, { d: 'M8.6 16 7.2 8.6' }, { d: 'M15.4 16l1.4-7.4' }],
  },
  {
    title: 'Your money stays in your wallet.',
    body: 'A pledge is a signed promise, not a transfer. Spend the money elsewhere and the pledge ends on its own.',
    strokes: [{ d: 'M17 6.5H6.5a2.5 2.5 0 0 0-2.5 2.5v8a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-6a2.5 2.5 0 0 0-2.5-2.5H4.5' }, { circle: [15.5, 13.5, 1.5] }],
  },
  {
    title: 'Pledging costs you nothing.',
    body: 'No fee to pledge. The campaign pays the network fee when it settles.',
    strokes: [{ circle: [12, 12, 8] }, { ellipse: [12, 12, 2.6, 3.8] }],
  },
  {
    title: 'Anyone can check the totals.',
    body: 'Verify pages read straight from the chain. No wallet, no account, no trust in us required.',
    strokes: [{ circle: [10.5, 10.5, 6.5] }, { d: 'M15.5 15.5 20 20' }, { d: 'M8 12.5v-1.5M10.5 12.5V8.5M13 12.5V10' }],
  },
];

function DrawnIcon({ strokes, index }: { strokes: Stroke[]; index: number }) {
  const reduce = useReducedMotion();
  // Same initial props on server and client (hydration-stable); reduced motion just draws instantly.
  const anim = (k: number) => {
    const delay = reduce ? 0 : Math.min(0.6, index * DRAW.stagger + k * DRAW.stagger);
    return {
      initial: { pathLength: 0, opacity: 0 },
      whileInView: { pathLength: 1, opacity: 1 },
      viewport: { once: true, amount: 0.6 },
      transition: {
        pathLength: { duration: reduce ? 0 : DRAW.duration, ease: EASE_CALM, delay },
        opacity: { duration: reduce ? 0 : 0.15, delay },
      },
    };
  };
  return (
    <svg viewBox="0 0 24 24" className="size-11 shrink-0 text-accent-ink" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {strokes.map((s, k) =>
        s.circle ? (
          <motion.circle key={k} cx={s.circle[0]} cy={s.circle[1]} r={s.circle[2]} {...anim(k)} />
        ) : s.ellipse ? (
          <motion.ellipse key={k} cx={s.ellipse[0]} cy={s.ellipse[1]} rx={s.ellipse[2]} ry={s.ellipse[3]} {...anim(k)} />
        ) : (
          <motion.path key={k} d={s.d} {...anim(k)} />
        ),
      )}
    </svg>
  );
}

export function TrustBand({ intro }: { intro: ReactNode }) {
  return (
    <section aria-labelledby="holds" className="border-t border-line">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-14 px-4 py-24 sm:px-6 sm:py-32 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20 lg:px-8">
        <div className="lg:sticky lg:top-32 lg:self-start">{intro}</div>
        <ul className="grid gap-x-12 sm:grid-cols-2">
          {RULES.map((r, i) => (
            <li key={r.title} className={`border-t border-line py-8 ${i % 2 === 1 ? 'sm:translate-y-12' : ''}`}>
              <DrawnIcon strokes={r.strokes} index={i} />
              <h3 className="mt-5 text-lg leading-snug font-semibold">{r.title}</h3>
              <p className="mt-2 text-base text-ink-2">{r.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
