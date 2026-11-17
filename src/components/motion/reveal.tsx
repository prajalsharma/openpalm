'use client';

import { useEffect, useRef, type ElementType, type ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

/*
 * Reveal once on view, as progressive enhancement:
 *   server HTML is fully visible (no JS, headless renderers, reduced motion all see content).
 *   After hydration, a block that is still below the fold is set to data-reveal="pending";
 *   when 30% of it is in view it flips to "done" and CSS eases it in (see motion.css "Reveal").
 * Variants: up (14px rise, blur <= 4px for text), right (24px slide), scale (0.96).
 * `stagger` reveals direct children 80ms apart, capped at 0.6s.
 */
export function Reveal({
  as: Tag = 'div',
  variant = 'up',
  stagger,
  amount = 0.3,
  className,
  children,
  ...rest
}: {
  as?: ElementType;
  variant?: 'up' | 'right' | 'scale';
  stagger?: boolean;
  amount?: number;
  className?: string;
  children: ReactNode;
} & Record<string, unknown>) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.9) return; // already on screen: leave it be
    el.dataset.reveal = 'pending';
    let done = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        el.dataset.reveal = 'done';
        io.disconnect();
        // Hand transitions back to the element's own styles (hover etc.) once the entrance is over.
        done = window.setTimeout(() => delete el.dataset.reveal, 1300);
      },
      { threshold: amount },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(done);
    };
  }, [amount]);

  return (
    <Tag ref={ref} data-variant={variant} data-stagger={stagger ? '' : undefined} className={cn('rv', className)} {...rest}>
      {children}
    </Tag>
  );
}
