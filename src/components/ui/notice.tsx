import { AlertTriangle, CheckCircle2, Clock, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

type NoticeTone = 'info' | 'pending' | 'danger' | 'success';

const STYLES: Record<NoticeTone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: 'bg-sunken border-line', icon: 'text-ink-2', Icon: Info },
  pending: { box: 'bg-pending-soft border-pending/30', icon: 'text-pending-ink', Icon: Clock },
  danger: { box: 'bg-danger-soft border-danger/30', icon: 'text-danger-ink', Icon: AlertTriangle },
  success: { box: 'bg-verified-soft border-verified/25', icon: 'text-verified-ink', Icon: CheckCircle2 },
};

export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
  role,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}) {
  const s = STYLES[tone];
  return (
    <div className={cn('flex gap-3 rounded-md border p-4 text-sm', s.box, className)} role={role}>
      <s.Icon className={cn('mt-0.5 size-4 shrink-0', s.icon)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold text-ink">{title}</p> : null}
        {children ? <div className={cn('text-ink-2', title ? 'mt-0.5' : '')}>{children}</div> : null}
        {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
