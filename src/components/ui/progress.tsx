import { cn } from '@/lib/ui/cn';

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
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-out-quart)]"
        style={{ width: `${v}%` }}
      />
    </div>
  );
}
