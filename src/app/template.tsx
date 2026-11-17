'use client';

import { motion, useReducedMotion } from 'motion/react';
import { useEffect, type ReactNode } from 'react';

/*
 * Route enter transition. A template re-mounts on every navigation.
 *    0ms  new route at opacity 0, 10px low
 *  420ms  in place (ease-out-expo)
 * The first page load is not animated: server HTML is visible immediately (no LCP delay, no blank page
 * without JS). The final style is `transform: none` so fixed and pinned descendants are never trapped.
 */
const TIMING = { enter: 0.42 } as const;
let firstLoad = true;

export default function Template({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  // Flipped in an effect, so the server (which never runs effects) always renders the static page.
  const animate = !firstLoad && !reduce;
  useEffect(() => {
    firstLoad = false;
  }, []);
  return (
    <motion.div
      initial={animate ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
      transition={{ duration: TIMING.enter, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
