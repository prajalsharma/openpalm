'use client';

import NumberFlow from '@number-flow/react';
import { useEffect, useRef, useState } from 'react';

/*
 * A sourced figure that rolls to its value once, when it scrolls into view (NumberFlow, MIT).
 * One value change per step, never scrubbed digits. Server HTML and reduced motion show the value.
 */
const TIMING = {
  transform: { duration: 750, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
  spin: { duration: 750, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
  opacity: { duration: 350, easing: 'ease-out' },
} as const;

export const FLOW_TIMING = TIMING;

export function StatFlow({ value, prefix, suffix, className }: { value: number; prefix?: string; suffix?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    setShown(0);
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        setShown(value);
        io.disconnect();
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [value]);

  return (
    <span ref={ref} className={className}>
      <NumberFlow
        value={shown}
        prefix={prefix}
        suffix={suffix}
        locales="en-GB"
        transformTiming={TIMING.transform}
        spinTiming={TIMING.spin}
        opacityTiming={TIMING.opacity}
        respectMotionPreference
      />
    </span>
  );
}
