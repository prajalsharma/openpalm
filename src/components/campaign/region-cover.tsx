import { cn } from '@/lib/ui/cn';
import { DEMO_LABEL } from '@/lib/ui/campaign-meta';

// Typographic cover with seeded map-style contour lines (no photography). Deterministic per seed,
// so server and client render the same SVG. Deep Forest ground, Muted Sage lines: brand colours only.

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return ((a >>> 0) % 10_000) / 10_000;
  };
}

/** Closed smooth contour through N jittered points (Catmull-Rom → cubic Bézier). */
function contour(cx: number, cy: number, r: number, phases: number[], amp: number, n = 14): string {
  const pts = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const wobble = phases.reduce((acc, ph, k) => acc + Math.sin(t * (k + 2) + ph) * (amp / (k + 1)), 0);
    const rr = r + wobble;
    return [cx + Math.cos(t) * rr * 1.35, cy + Math.sin(t) * rr] as const;
  });
  const p = (i: number) => pts[(i + n) % n]!;
  let d = `M${p(0)[0].toFixed(1)} ${p(0)[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = p(i - 1);
    const [x1, y1] = p(i);
    const [x2, y2] = p(i + 1);
    const [x3, y3] = p(i + 2);
    d += ` C${(x1 + (x2 - x0) / 6).toFixed(1)} ${(y1 + (y2 - y0) / 6).toFixed(1)} ${(x2 - (x3 - x1) / 6).toFixed(1)} ${(y2 - (y3 - y1) / 6).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  return `${d}Z`;
}

/** Contour rings for a seed, in a 600x300 box. Shared by covers and the home hero backdrop. */
export function contourRings(seed: string, count = 11) {
  const r = rng(hash(seed));
  const cx = 180 + r() * 240;
  const cy = 90 + r() * 140;
  const phases = [r() * 6.28, r() * 6.28, r() * 6.28];
  return {
    cx,
    cy,
    rings: Array.from({ length: count }, (_, i) => contour(cx, cy, 14 + i * 19, phases.map((p) => p + i * 0.18), 7 + i * 1.4)),
  };
}

export function RegionCover({
  seed,
  region,
  category,
  size = 'card',
  className,
  style,
}: {
  seed: string;
  region: string | null;
  category: string;
  size?: 'card' | 'page';
  className?: string;
  style?: React.CSSProperties;
}) {
  const r = rng(hash(seed));
  const cx = 180 + r() * 240;
  const cy = 90 + r() * 140;
  const phases = [r() * 6.28, r() * 6.28, r() * 6.28];
  const rings = Array.from({ length: 11 }, (_, i) => contour(cx, cy, 14 + i * 19, phases.map((p) => p + i * 0.18), 7 + i * 1.4));
  const second = { x: (cx + 300) % 600, y: (cy + 120) % 300 };
  const rings2 = Array.from({ length: 5 }, (_, i) => contour(second.x, second.y, 10 + i * 17, phases.map((p) => p + 2 + i * 0.2), 6 + i));

  return (
    <div className={cn('brand-panel relative h-full w-full', className)} style={style}>
      <svg viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" className="cover-contours absolute -inset-2 h-[calc(100%+1rem)] w-[calc(100%+1rem)]" aria-hidden>
        <g fill="none" stroke="var(--sage)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {rings.map((d, i) => (
            <path key={i} d={d} opacity={i % 4 === 3 ? 0.5 : 0.22} />
          ))}
          {rings2.map((d, i) => (
            <path key={`b${i}`} d={d} opacity={0.16} />
          ))}
        </g>
        <circle cx={cx} cy={cy} r="3.5" fill="var(--sage)" />
        <circle cx={cx} cy={cy} r="9" fill="none" stroke="var(--sage)" strokeWidth="1" opacity="0.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className={cn('relative flex h-full flex-col justify-between', size === 'page' ? 'p-6 sm:p-8' : 'p-4 sm:p-5')}>
        <p className="w-fit rounded-full border border-sage/40 px-2.5 py-1 text-[0.6875rem] leading-none font-semibold tracking-[0.06em] text-sage">
          {DEMO_LABEL}
        </p>
        <div>
          <p className={cn('font-semibold tracking-[-0.02em] text-on-brand-surface', size === 'page' ? 'text-xl sm:text-2xl' : 'text-md')}>
            {region ?? category}
          </p>
          <p className="mt-1 text-xs font-semibold tracking-[0.12em] text-sage uppercase">{region ? category : 'Location not stated'}</p>
        </div>
      </div>
    </div>
  );
}
