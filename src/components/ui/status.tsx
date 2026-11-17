import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';
import type { Tone } from '@/lib/ui/labels';

const DOT: Record<Tone, string> = {
  neutral: 'bg-ink-2',
  accent: 'bg-accent',
  verified: 'bg-verified',
  pending: 'bg-pending',
  danger: 'bg-danger',
  muted: 'bg-line-strong',
};

const TEXT: Record<Tone, string> = {
  neutral: 'text-ink',
  accent: 'text-accent-ink',
  verified: 'text-verified-ink',
  pending: 'text-pending-ink',
  danger: 'text-danger-ink',
  muted: 'text-ink-3',
};

/** Dot-and-word status for real states only. The word carries the meaning; colour supports it. */
export function Status({ tone, children, className, pulse }: { tone: Tone; children: ReactNode; className?: string; pulse?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm font-semibold', TEXT[tone], pulse && 'pulse-once', className)}>
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />
      {children}
    </span>
  );
}
