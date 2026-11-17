import { cn } from '@/lib/ui/cn';

/** Single-value bar. Grows from zero on mount (transform only, see .bar-fill). */
export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-accent-soft', className)}
    >
      <div className="bar-fill h-full w-full rounded-full bg-accent" style={{ '--to': v / 100 } as React.CSSProperties} />
    </div>
  );
}

/** Settled (forest) over open backing (sage), both growing from zero. Fractions 0..100. */
export function SplitBar({ settled, open, label, className }: { settled: number; open: number; label: string; className?: string }) {
  const s = Math.max(0, Math.min(100, settled));
  const o = Math.max(0, Math.min(100 - s, open));
  return (
    <div role="img" aria-label={label} className={cn('relative h-2 w-full overflow-hidden rounded-full bg-accent-soft', className)}>
      <div className="bar-fill absolute inset-0 rounded-full bg-sage" style={{ '--to': (s + o) / 100, animationDelay: '120ms' } as React.CSSProperties} />
      <div className="bar-fill absolute inset-0 rounded-full bg-accent" style={{ '--to': s / 100 } as React.CSSProperties} />
    </div>
  );
}
