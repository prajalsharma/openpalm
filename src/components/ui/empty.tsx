import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';
import { contourRings } from '@/components/campaign/region-cover';
import { LogoSymbol } from '@/components/site/logo';

const RINGS = contourRings('openpalm-empty-state', 8);

/** Empty or unavailable state: says what is missing and what to do next. A quiet contour field sits behind it. */
export function EmptyState({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('relative isolate overflow-hidden rounded-xl bg-surface px-6 py-10 shadow-[0_0_0_1px_var(--line)] sm:px-10', className)}>
      <svg aria-hidden viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" className="absolute inset-y-0 right-0 -z-10 hidden h-full w-1/2 text-sage opacity-60 sm:block">
        <g fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {RINGS.rings.map((d, i) => (
            <path key={i} d={d} opacity={i % 3 === 2 ? 0.6 : 0.3} />
          ))}
        </g>
      </svg>
      <span className="inline-flex size-11 items-center justify-center rounded-full bg-accent-soft">
        <LogoSymbol size={22} />
      </span>
      <p className="mt-5 text-md font-semibold text-heading">{title}</p>
      {children ? <div className="mt-2 max-w-xl text-base text-ink-2">{children}</div> : null}
      {action ? <div className="mt-6 flex flex-wrap gap-3">{action}</div> : null}
    </div>
  );
}
