'use client';

import { Check, Loader2 } from 'lucide-react';
import type { TxStage } from '@/lib/chain/types';
import { TX_STAGES, TX_STAGE_HINT } from '@/lib/ui/labels';
import { cn } from '@/lib/ui/cn';

/** Six-stage transaction progress. `stage` null = starting. */
export function TxProgress({ stage, className }: { stage: TxStage | null; className?: string }) {
  const current = stage ? TX_STAGES.findIndex((s) => s.stage === stage) : -1;
  const hint = stage ? TX_STAGE_HINT[stage] : 'Starting…';
  return (
    <div className={cn('rounded-md border border-line bg-surface p-4', className)} role="status" aria-live="polite">
      <ol className="grid grid-cols-6 gap-1.5" aria-label="Transaction progress">
        {TX_STAGES.map((s, i) => {
          const done = i < current || stage === 'finalized';
          const active = i === current && stage !== 'finalized';
          return (
            <li key={s.stage} className="flex min-w-0 flex-col gap-2">
              <span
                className={cn(
                  'h-1 rounded-full transition-colors duration-300',
                  done ? 'bg-accent' : active ? 'bg-pending' : 'bg-sunken',
                )}
                aria-hidden
              />
              <span
                className={cn(
                  'truncate text-sm',
                  done ? 'text-accent-ink' : active ? 'font-medium text-ink' : 'text-ink-3',
                )}
              >
                <span className="sr-only">{done ? 'Done: ' : active ? 'Current: ' : 'Pending: '}</span>
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 flex items-center gap-2 text-base text-ink-2">
        {stage === 'finalized' ? (
          <Check className="size-4 text-accent-ink" aria-hidden />
        ) : (
          <Loader2 className="size-4 animate-spin text-ink-3" aria-hidden />
        )}
        {hint}
      </p>
    </div>
  );
}
