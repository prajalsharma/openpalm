'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { cancelFrame, frame, type FrameData } from 'motion/react';

/*
 * Site-wide smooth scrolling (Lenis, MIT), loaded after first paint so it never blocks LCP.
 * Driven from Motion's frame loop (autoRaf off) so Motion scroll values and Lenis share one frame;
 * GSAP scenes sync through `lenis.on('scroll', ScrollTrigger.update)` (see docs/design/MOTION_REFERENCES.md #1).
 * Destroyed under prefers-reduced-motion; not started on touch-first devices (native scrolling is better).
 */
type LenisLike = {
  raf: (t: number) => void;
  destroy: () => void;
  scrollTo: (t: number | string | HTMLElement, o?: { immediate?: boolean; offset?: number }) => void;
  on: (e: 'scroll', cb: () => void) => () => void;
};
declare global {
  interface Window {
    __lenis?: LenisLike;
  }
}

export function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    let lenis: LenisLike | null = null;
    let cancelled = false;
    const tick = ({ timestamp }: FrameData) => lenis?.raf(timestamp);

    async function start() {
      if (reduce.matches || coarse.matches || lenis) return;
      const { default: Lenis } = await import('lenis');
      if (cancelled || reduce.matches) return;
      lenis = new Lenis({
        autoRaf: false,
        lerp: 0.1,
        smoothWheel: true,
        wheelMultiplier: 1,
        touchMultiplier: 1,
        anchors: { offset: -80 },
        prevent: (node: HTMLElement) => node.closest('[data-lenis-prevent]') !== null,
      }) as unknown as LenisLike;
      frame.update(tick, true);
      window.__lenis = lenis;
      window.dispatchEvent(new Event('lenis:ready'));
    }
    function stop() {
      cancelFrame(tick);
      lenis?.destroy();
      lenis = null;
      window.__lenis = undefined;
    }
    const onChange = () => (reduce.matches ? stop() : void start());

    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200));
    idle(() => void start());
    reduce.addEventListener('change', onChange);
    return () => {
      cancelled = true;
      reduce.removeEventListener('change', onChange);
      stop();
    };
  }, []);

  // A new route starts at the top, without gliding from the old position.
  useEffect(() => {
    if (!window.location.hash) window.__lenis?.scrollTo(0, { immediate: true });
  }, [pathname]);

  return null;
}
