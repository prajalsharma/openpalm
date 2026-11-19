import { Wallet } from 'lucide-react';
import { cn } from '@/lib/ui/cn';

/** A wallet's own icon (https: or data:image/ only, checked in discovery), or a neutral wallet glyph. */
export function WalletIcon({ src, name, className }: { src: string | null | undefined; name: string; className?: string }) {
  if (!src) {
    return (
      <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-ink', className)}>
        <Wallet className="size-[55%]" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- wallet-provided icon (https: or data:image/ only)
  return <img src={src} alt="" aria-hidden width={32} height={32} referrerPolicy="no-referrer" className={cn('shrink-0 rounded-md object-contain', className)} title={name} />;
}
