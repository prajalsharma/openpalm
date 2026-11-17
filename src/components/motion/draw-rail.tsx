'use client';

import { motion, useReducedMotion, useScroll, useSpring } from 'motion/react';
import { useRef, type ReactNode } from 'react';

/*
 * A timeline rail that draws itself as the list scrolls through the middle of the viewport
 * (scroll-linked scaleY, lightly smoothed). The faint track is always there; the forest line is
 * progress. Reduced motion: the rail is drawn in full.
 */
export function DrawRail({ children, className, left = '1.0625rem' }: { children: ReactNode; className?: string; left?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 70%', 'end 55%'] });
  const scaleY = useSpring(scrollYProgress, { stiffness: 220, damping: 40, restDelta: 0.001 });
  return (
    <div ref={ref} className={`relative ${className ?? ''}`}>
      <span aria-hidden className="absolute top-2 bottom-2 w-px bg-line" style={{ left }} />
      <motion.span aria-hidden className="absolute top-2 bottom-2 w-px origin-top bg-accent" style={{ left, scaleY: reduce ? 1 : scaleY }} />
      {children}
    </div>
  );
}
