import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex flex-col gap-6 border-b border-line pb-8 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="rise min-w-0">
        <h1 className="text-[clamp(1.75rem,3.6vw,2.75rem)] leading-tight font-semibold text-heading">{title}</h1>
        {description ? <p className="mt-3 max-w-2xl text-md text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function SectionHeading({ id, children, description, className }: { id?: string; children: ReactNode; description?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-5', className)}>
      <h2 id={id} className="text-lg font-semibold text-heading">
        {children}
      </h2>
      {description ? <p className="mt-1 max-w-2xl text-base text-ink-2">{description}</p> : null}
    </div>
  );
}
