import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

export function EmptyState({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-dashed border-line-strong px-6 py-10 text-center', className)}>
      <p className="text-md font-medium text-ink">{title}</p>
      {children ? <div className="mx-auto mt-1.5 max-w-md text-base text-ink-2">{children}</div> : null}
      {action ? <div className="mt-5 flex justify-center gap-2">{action}</div> : null}
    </div>
  );
}
