'use client';

import { motion, useMotionValue, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Cover drifts 16px against the scroll while its card crosses the viewport. Never on body text. */
export function CoverParallax({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], [-8, 8]);
  const still = useMotionValue(0);
  // Static until mounted, so server and client markup match; never moves under reduced motion.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div ref={ref} className="absolute -inset-y-3 inset-x-0">
      <motion.div style={{ y: reduce || !ready ? still : y }} className="h-full w-full">
        {children}
      </motion.div>
    </div>
  );
}
