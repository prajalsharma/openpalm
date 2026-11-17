'use client';

import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/ui/cn';

/*
 * A check mark in a ring that draws itself once (ring 0.9s, then the tick 0.5s; ease-calm).
 * Same stroke language as the logo: one weight, round caps and joins. Reduced motion: drawn.
 */
const EASE_CALM = [0.22, 1, 0.36, 1] as const;

export function DrawCheck({ className, size = 44 }: { className?: string; size?: number }) {
  const reduce = useReducedMotion();
  // Same initial props on server and client (hydration-stable); reduced motion just draws instantly.
  const draw = (delay: number, duration: number) => ({
    initial: { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: reduce ? { duration: 0 } : { pathLength: { delay, duration, ease: EASE_CALM }, opacity: { delay, duration: 0.15 } },
  });
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={cn('shrink-0 text-verified', className)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <motion.circle cx="12" cy="12" r="9.25" {...draw(0.1, 0.9)} />
      <motion.path d="M8 12.4l2.7 2.6L16.2 9.4" {...draw(0.75, 0.5)} />
    </svg>
  );
}
