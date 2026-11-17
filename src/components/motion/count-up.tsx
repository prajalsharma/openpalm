'use client';

import { useEffect, useRef, useState } from 'react';

/*
 * Rolls a money figure up from zero the first time it scrolls into view.
 *   0ms  in view → 0
 * 900ms  exact value (bigint maths, so the final figure is always precise)
 * Reduced motion or no IntersectionObserver: shows the value immediately.
 */
const TIMING = { duration: 900 } as const;
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

export function CountUp({ value, format, className }: { value: bigint; format: (v: bigint) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState<bigint>(value);
  const played = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || played.current) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver === 'undefined' || value <= 0n) return;
    let raf = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || played.current) return;
        played.current = true;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const p = easeOutExpo(Math.min(1, (now - start) / TIMING.duration));
          setShown((value * BigInt(Math.round(p * 10_000))) / 10_000n);
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        setShown(0n);
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  // Screen readers get the exact figure once; the rolling digits are hidden from them.
  return (
    <span ref={ref} className={className}>
      <span aria-hidden className="figure">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
