import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';
import type { Tone } from '@/lib/ui/labels';

const DOT: Record<Tone, string> = {
  neutral: 'bg-ink-2',
  accent: 'bg-accent',
  pending: 'bg-pending',
  danger: 'bg-danger',
  muted: 'bg-line-strong',
};

const TEXT: Record<Tone, string> = {
  neutral: 'text-ink',
  accent: 'text-accent-ink',
  pending: 'text-pending-ink',
  danger: 'text-danger-ink',
  muted: 'text-ink-2',
};

/** Dot-and-word status. Colour is never the only signal: the word carries the meaning. */
export function Status({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', TEXT[tone], className)}>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />
      {children}
    </span>
  );
}

/** Flat tag for categories. */
export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-sm bg-sunken px-1.5 py-0.5 text-sm text-ink-2', className)}>{children}</span>;
}
