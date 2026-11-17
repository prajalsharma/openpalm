import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

/** Empty or unavailable state: says what is missing and what to do next. */
export function EmptyState({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-line bg-surface px-6 py-10 sm:px-10', className)}>
      <p className="text-md font-semibold text-heading">{title}</p>
      {children ? <div className="mt-2 max-w-xl text-base text-ink-2">{children}</div> : null}
      {action ? <div className="mt-6 flex flex-wrap gap-3">{action}</div> : null}
    </div>
  );
}
