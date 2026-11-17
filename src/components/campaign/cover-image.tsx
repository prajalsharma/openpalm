import { cn } from '@/lib/ui/cn';
import { LogoSymbol } from '@/components/site/logo';

/** Campaign cover. Reserves its aspect ratio so nothing shifts on load. */
export function CoverImage({
  src,
  alt,
  ratio = '3/2',
  priority,
  className,
}: {
  src: string | null;
  alt: string;
  ratio?: '3/2' | '16/9' | '4/3' | '21/9';
  priority?: boolean;
  className?: string;
}) {
  const aspect = { '3/2': 'aspect-[3/2]', '16/9': 'aspect-video', '4/3': 'aspect-[4/3]', '21/9': 'aspect-[21/9]' }[ratio];
  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-accent-soft', aspect, className)}>
      {src ? (
        // Covers are organizer-supplied URLs on arbitrary hosts, so a plain <img> is used.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center" role="img" aria-label={`${alt} (no cover image)`}>
          <LogoSymbol size={40} className="opacity-60" />
        </div>
      )}
    </div>
  );
}
