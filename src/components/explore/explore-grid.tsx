'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

/*
 * Campaign grid that animates when a filter changes the server-rendered list
 * (MOTION_REFERENCES #8; page-load-animations "filter transitions"):
 *   leaving cards   fade + scale 0.96, 0.16s (exits are faster than entrances)
 *   staying cards   slide to their new cell (layout on the items only, never on the grid too)
 *   new cards       fade up 12px, 0.3s, 40ms apart (capped)
 * Reduced motion: the grid simply updates.
 */
const EASE = [0.23, 1, 0.32, 1] as const;

export function ExploreGrid({ items }: { items: { id: string; node: ReactNode }[] }) {
  const reduce = useReducedMotion();
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      <AnimatePresence mode="popLayout" initial={false}>
        {items.map((it, i) => (
          <motion.div
            key={it.id}
            layout={reduce ? false : 'position'}
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.3, delay: Math.min(i * 0.04, 0.3), ease: EASE } }}
            exit={reduce ? undefined : { opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: EASE } }}
            transition={{ layout: { duration: 0.32, ease: EASE } }}
            className="flex"
          >
            {it.node}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
