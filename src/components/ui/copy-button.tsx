'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/ui/cn';

export function CopyButton({ value, label = 'Copy', className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked; nothing to do */
        }
      }}
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-ink-3 transition-colors hover:bg-sunken hover:text-ink',
        className,
      )}
      aria-label={done ? 'Copied' : label}
      title={done ? 'Copied' : label}
    >
      {done ? <Check className="size-3.5 text-accent-ink" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  );
}
