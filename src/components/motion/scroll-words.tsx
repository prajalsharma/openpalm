'use client';

import { motion, useMotionValue, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

/*
 * Scroll-linked word reveal (pattern from motion.dev "text scroll word reveal", rebuilt; see
 * docs/design/MOTION_REFERENCES.md #3): each word's opacity runs 0.15 -> 1 as the paragraph moves
 * from 85% to 40% of the viewport. Words start across the first 80% of the range (SPREAD), each
 * taking 20% (WORD). Opacity only, no blur on body text. Reduced motion: plain text.
 */
const SPREAD = 0.8;
const WORD = 0.2;

export function ScrollWords({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'start 40%'] });
  const words = text.split(' ');
  // Server HTML and the first client render show full text (readable without JS, hydration-stable);
  // the scroll-linked reveal takes over after mount, and never under reduced motion.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  // Same markup on server and client (no reduced-motion branch in the tree, so hydration matches);
  // under reduced motion every word simply maps to full opacity.
  return (
    <p ref={ref} className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((w, i) => (
          <Word key={i} progress={scrollYProgress} start={(i / words.length) * SPREAD} still={Boolean(reduce) || !ready}>
            {w}
            {i < words.length - 1 ? ' ' : ''}
          </Word>
        ))}
      </span>
    </p>
  );
}

function Word({ progress, start, still, children }: { progress: MotionValue<number>; start: number; still: boolean; children: React.ReactNode }) {
  const opacity = useTransform(progress, [start, start + WORD], [0.15, 1]);
  const full = useMotionValue(1);
  // Always a motion value, so Motion (not hydration) owns the style and reduced motion shows full text.
  return <motion.span style={{ opacity: still ? full : opacity }}>{children}</motion.span>;
}
