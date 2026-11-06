import { cn } from '@/lib/ui/cn';

/** Mark: a coin held in an open cupped hand. Simple geometry, one colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-7', className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <circle cx="16" cy="12.5" r="4.25" fill="var(--on-accent)" />
      <path d="M7.5 17.5c2.2 4.4 5.2 6.5 8.5 6.5s6.3-2.1 8.5-6.5" fill="none" stroke="var(--on-accent)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-md font-semibold tracking-tight text-ink', className)}>
      <LogoMark />
      OpenPalm
    </span>
  );
}
