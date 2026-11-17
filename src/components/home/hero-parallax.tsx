'use client';

import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/*
 * Hero scene host.
 *  - Replay: the scene is a one-shot CSS timeline; re-keying the subtree restarts it. No infinite loop.
 *  - Depth: a very small pointer parallax (max 6px on the nearest layer) written as --tx/--ty on .flow;
 *    each layer translates by its own factor in CSS, so React never re-renders on pointer move.
 * Fine pointers only; parallax and replay are hidden under reduced motion (the scene shows its outcome).
 */
export function HeroParallax({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const host = ref.current;
    const zone = host?.closest('section') ?? host;
    if (!host || !zone) return;
    const ok = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    let raf = 0;
    let pt = { x: 0, y: 0 };
    const write = () => {
      raf = 0;
      const flow = host.querySelector<HTMLElement>('.flow');
      flow?.style.setProperty('--tx', pt.x.toFixed(3));
      flow?.style.setProperty('--ty', pt.y.toFixed(3));
    };
    const onMove = (e: PointerEvent) => {
      if (!ok.matches) return;
      const r = host.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2);
      const y = (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2);
      pt = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
      if (!raf) raf = requestAnimationFrame(write);
    };
    const onLeave = () => {
      pt = { x: 0, y: 0 };
      if (!raf) raf = requestAnimationFrame(write);
    };
    zone.addEventListener('pointermove', onMove as EventListener, { passive: true });
    zone.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      zone.removeEventListener('pointermove', onMove as EventListener);
      zone.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div ref={ref} className={`flex flex-col ${className ?? ''}`}>
      <div key={run}>{children}</div>
      <button
        type="button"
        onClick={() => setRun((n) => n + 1)}
        className="mt-3 ml-auto flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-ink-2 shadow-[0_0_0_1px_var(--line)] transition-[color,transform] duration-200 ease-[var(--ease-out)] hover:text-accent-ink active:scale-[0.97] motion-reduce:hidden"
        aria-label="Replay the illustration"
      >
        <RotateCcw className="size-3.5" aria-hidden /> Replay
      </button>
    </div>
  );
}
