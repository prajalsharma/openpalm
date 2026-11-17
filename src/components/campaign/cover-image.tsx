import { cn } from '@/lib/ui/cn';
import { RegionCover } from './region-cover';
import { CoverParallax } from '@/components/home/cover-parallax';
import { PhotoCover } from './photo-cover';
import { photoFor } from '@/lib/ui/campaign-photos';

/** Campaign cover. Reserves its aspect ratio so nothing shifts on load. Without a photo, a generated region cover. */
export function CoverImage({
  src,
  alt,
  ratio = '3/2',
  priority,
  className,
  cover,
  vtName,
  parallax,
  sizes = '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw',
}: {
  src: string | null;
  alt: string;
  ratio?: '3/2' | '16/9' | '4/3' | '21/9';
  priority?: boolean;
  className?: string;
  /** Facts for the generated cover when there is no photo. */
  cover?: { seed: string; region: string | null; category: string; size?: 'card' | 'page' };
  /** view-transition-name shared between card and page. */
  vtName?: string;
  /** Drift the cover a few px against the scroll (campaign page hero). */
  parallax?: boolean;
  /** next/image sizes for a demonstration photo cover. */
  sizes?: string;
}) {
  const photo = !src ? photoFor(cover?.seed) : null;
  const aspect = { '3/2': 'aspect-[3/2]', '16/9': 'aspect-video', '4/3': 'aspect-[4/3]', '21/9': 'aspect-[21/9]' }[ratio];
  const style = vtName ? ({ viewTransitionName: vtName } as React.CSSProperties) : undefined;
  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-brand-surface', aspect, className)} style={style}>
      {parallax ? (
        <CoverParallax>{renderCover()}</CoverParallax>
      ) : (
        renderCover()
      )}
    </div>
  );

  function renderCover() {
    return src ? (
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
      ) : photo ? (
        <div className="absolute inset-0">
          <PhotoCover photo={photo} seed={cover?.seed ?? alt} region={cover?.region ?? null} category={cover?.category ?? ''} size={cover?.size} sizes={sizes} priority={priority} />
        </div>
      ) : (
        <div className="absolute inset-0" role="img" aria-label={`${alt}${cover?.region ? `, ${cover.region}` : ''}`}>
          <RegionCover seed={cover?.seed ?? alt} region={cover?.region ?? null} category={cover?.category ?? ''} size={cover?.size} />
        </div>
      );
  }
}
