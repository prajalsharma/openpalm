'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { LogoSymbol } from '@/components/site/logo';
import { cn } from '@/lib/ui/cn';

/*
 * "What a breach would expose": the same breach, two platforms. (MOTION_REFERENCES #8, #9, #16)
 *
 * Typical platform -> OpenPalm:
 *     0ms  every name, email, amount and place scrambles to dots (GSAP ScrambleText, 0.5s, rows 30ms apart)
 *   ~650ms  rows leave (Motion popLayout: opacity 0, y -4, blur 2px, 0.24s, 40ms apart)
 *  ~1150ms  the table gives way to one line: "No donor list exists." (mode="wait")
 * OpenPalm -> Typical: the table returns, rows 40ms apart.
 * It flips once on its own the first time it is seen (unless the visitor has already used the toggle).
 * Reduced motion: an instant swap. Every row is a placeholder; the whole panel is labelled Illustration.
 */
const TIMING = { scramble: 0.5, scrambleStagger: 0.03, rowExit: 0.24, rowStagger: 0.04, autoFlip: 1800 } as const;
const EASE = [0.23, 1, 0.32, 1] as const;

const ROWS = [
  { name: 'Sample Donor A', email: 'donor.a@example.org', amount: '€25', place: 'Town A' },
  { name: 'Sample Donor B', email: 'donor.b@example.org', amount: '€16', place: 'Town B' },
  { name: 'Sample Donor C', email: 'donor.c@example.org', amount: '€120', place: 'City C' },
  { name: 'Sample Donor D', email: 'donor.d@example.org', amount: '€38', place: 'Village D' },
  { name: 'Sample Donor E', email: 'donor.e@example.org', amount: '€50', place: 'City E' },
  { name: 'Sample Donor F', email: 'donor.f@example.org', amount: '€10', place: 'Town F' },
];

type Mode = 'typical' | 'openpalm';
type Phase = 'table' | 'scrambling' | 'clearing' | 'empty';

export function BreachCompare() {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>('typical');
  const [phase, setPhase] = useState<Phase>('table');
  const [cycle, setCycle] = useState(0);
  const touched = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  async function toOpenPalm() {
    if (mode === 'openpalm') return;
    setMode('openpalm');
    if (reduce) return setPhase('empty');
    setPhase('scrambling');
    const [{ gsap }, { ScrambleTextPlugin }] = await Promise.all([import('gsap'), import('gsap/ScrambleTextPlugin')]);
    gsap.registerPlugin(ScrambleTextPlugin);
    const rows = Array.from(tableRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []);
    const tl = gsap.timeline({ onComplete: () => setPhase('clearing') });
    rows.forEach((row, i) => {
      row.querySelectorAll<HTMLElement>('[data-scramble]').forEach((cell) => {
        const n = Math.max(3, Math.min(12, (cell.textContent ?? '').length));
        tl.to(cell, { duration: TIMING.scramble, scrambleText: { text: '•'.repeat(n), chars: '•', speed: 0.3, revealDelay: 0.1 }, ease: 'none' }, i * TIMING.scrambleStagger);
      });
    });
  }
  function toTypical() {
    if (mode === 'typical') return;
    setMode('typical');
    setCycle((c) => c + 1);
    setPhase('table');
  }
  const choose = (m: Mode) => {
    touched.current = true;
    if (m === 'openpalm') void toOpenPalm();
    else toTypical();
  };

  // One automatic flip the first time the panel is properly in view.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || reduce || typeof IntersectionObserver === 'undefined') return;
    let t = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        t = window.setTimeout(() => {
          if (!touched.current) void toOpenPalm();
        }, TIMING.autoFlip);
      },
      { threshold: 0.7 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);

  const showRows = phase === 'table' || phase === 'scrambling';

  return (
    <div ref={rootRef}>
      <div role="radiogroup" aria-label="Which platform is breached" className="relative inline-grid grid-cols-2 rounded-full bg-sunken p-1 shadow-[inset_0_0_0_1px_var(--line)]">
        {(['typical', 'openpalm'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => choose(m)}
            className={cn(
              'relative h-10 rounded-full px-5 text-sm font-semibold transition-colors duration-200 ease-[var(--ease-out)] active:scale-[0.97] sm:px-6',
              mode === m ? 'text-on-accent' : 'text-ink-2 hover:text-ink',
            )}
          >
            {mode === m ? (
              <motion.span layoutId="breach-thumb" className="absolute inset-0 rounded-full bg-accent" transition={{ duration: reduce ? 0 : 0.24, ease: EASE }} />
            ) : null}
            <span className="relative">{m === 'typical' ? 'A typical platform' : 'OpenPalm'}</span>
          </button>
        ))}
      </div>

      <div className="mt-6 overflow-hidden rounded-xl bg-surface shadow-[0_0_0_1px_var(--line),var(--shadow)]">
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3 sm:px-6">
          <p className="text-sm font-semibold text-heading">{mode === 'typical' ? 'Donor records, as stored' : 'Donor records: none kept'}</p>
          <span className="label !text-[0.6875rem]">Illustration</span>
        </div>

        <div className="relative min-h-[23rem]" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {phase === 'empty' ? (
              <motion.div
                key="empty"
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -6, transition: { duration: 0.16 } }}
                transition={{ duration: 0.5, ease: EASE }}
                className="absolute inset-0 grid place-items-center px-6 text-center"
              >
                <div>
                  <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-accent-soft">
                    <LogoSymbol size={30} />
                  </div>
                  <p className="mt-6 text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-semibold text-heading">No donor list exists.</p>
                  <p className="mx-auto mt-3 max-w-sm text-base text-ink-2">OpenPalm cannot leak, sell or hand over a list it never kept.</p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={`table-${cycle}`}
                ref={tableRef}
                initial={reduce || cycle === 0 ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduce ? undefined : { opacity: 0, transition: { duration: 0.12 } }}
                className="overflow-x-auto overscroll-x-contain"
              >
                <table className="w-full min-w-[34rem] text-left text-sm">
                  <caption className="sr-only">Illustration: placeholder donor records a typical platform stores. No real people.</caption>
                  <thead>
                    <tr className="text-ink-3">
                      {['Name', 'Email', 'Amount', 'Location'].map((h) => (
                        <th key={h} scope="col" className="px-5 py-3 font-semibold first:pl-5 sm:first:pl-6">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <AnimatePresence mode="popLayout" onExitComplete={() => setPhase((p) => (p === 'clearing' ? 'empty' : p))}>
                      {showRows
                        ? ROWS.map((r, i) => (
                            <motion.tr
                              key={`${cycle}-${r.email}`}
                              data-row
                              layout={!reduce}
                              initial={reduce || cycle === 0 ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0, transition: { duration: 0.3, delay: i * TIMING.rowStagger, ease: EASE } }}
                              exit={{ opacity: 0, y: -4, filter: 'blur(2px)', transition: { duration: TIMING.rowExit, delay: i * TIMING.rowStagger, ease: EASE } }}
                              className="border-t border-line"
                            >
                              <td className="px-5 py-3.5 font-semibold text-ink sm:pl-6">
                                <span data-scramble>{r.name}</span>
                              </td>
                              <td className="px-5 py-3.5 text-ink-2">
                                <span data-scramble className="redact">
                                  {r.email}
                                </span>
                              </td>
                              <td className="figure px-5 py-3.5 text-ink">
                                <span data-scramble>{r.amount}</span>
                              </td>
                              <td className="px-5 py-3.5 text-ink-2">
                                <span data-scramble className="redact">
                                  {r.place}
                                </span>
                              </td>
                            </motion.tr>
                          ))
                        : null}
                    </AnimatePresence>
                  </tbody>
                </table>
                {showRows ? <p className="border-t border-line px-5 py-3 text-xs text-ink-3 sm:px-6">Placeholder rows. A real export holds one row for every person who ever gave.</p> : null}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/** Yes/no evidence table beside the toggle (pattern: Apple's comparison tables, own wording). */
export function BreachEvidence({ className }: { className?: string }) {
  const rows = [
    ['Names of givers', 'Stored', 'Never collected'],
    ['Email addresses', 'Stored', 'Never collected'],
    ['Who gave which amount', 'Stored', 'Not linked to anyone'],
    ['Where givers live', 'Often stored', 'Never collected'],
  ];
  return (
    <table className={cn('w-full text-left text-sm', className)}>
      <caption className="sr-only">What each platform holds about givers</caption>
      <thead>
        <tr className="text-ink-3">
          <th scope="col" className="py-2 pr-4 font-semibold">
            <span className="sr-only">Record</span>
          </th>
          <th scope="col" className="py-2 pr-4 font-semibold">Typical platform</th>
          <th scope="col" className="py-2 font-semibold">OpenPalm</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([what, typical, op]) => (
          <tr key={what} className="border-t border-line">
            <th scope="row" className="py-3 pr-4 font-semibold text-ink">
              {what}
            </th>
            <td className="py-3 pr-4 text-pending-ink">{typical}</td>
            <td className="py-3 font-semibold text-verified-ink">{op}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
