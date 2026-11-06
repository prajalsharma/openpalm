import { shortHex } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';
import { CopyButton } from './copy-button';

/** Monospace hash with copy. `full` shows the whole value, wrapping. */
export function Hash({ value, full, className, label }: { value: string; full?: boolean; className?: string; label?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      <code className={cn('font-mono text-sm text-ink', full ? 'break-all' : 'truncate')} title={value}>
        {full ? value : shortHex(value, 8, 6)}
      </code>
      <CopyButton value={value} label={label ? `Copy ${label}` : 'Copy'} />
    </span>
  );
}
