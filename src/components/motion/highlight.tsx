'use client';

import { useEffect, useRef } from 'react';

/*
 * One phrase gets a sage marker sweep, word by word, once in view
 * (Codrops OnScrollTextHighlight pattern, MIT: 0.8s, 0.04s between words; MOTION_REFERENCES #12).
 * Server HTML shows the highlight already drawn; JS only resets it below the fold first.
 */
export function Highlight({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.85) return;
    el.dataset.hl = 'off';
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        el.dataset.hl = 'on';
        io.disconnect();
      },
      { threshold: 1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const words = text.split(' ');
  return (
    <span ref={ref} className="hl">
      {words.map((w, i) => (
        <span key={i} className="hl-word" style={{ ['--w' as string]: i }}>
          {w}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </span>
  );
}
