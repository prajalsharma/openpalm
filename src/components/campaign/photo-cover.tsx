import Image from 'next/image';
import { cn } from '@/lib/ui/cn';
import { DEMO_LABEL } from '@/lib/ui/campaign-meta';
import { PHOTO_CAPTION, type CampaignPhoto } from '@/lib/ui/campaign-photos';
import { contourRings } from './region-cover';

/*
 * Photo cover for a demonstration campaign: the region photo, a Deep Forest scrim rising from the
 * bottom for the label, and the brand contour lines over the scrim so it still reads as OpenPalm.
 * The "Test-network demonstration" label and the "Illustrative photo of the region" caption are
 * always visible. Credits render outside the image (PhotoCredit).
 */
export function PhotoCover({
  photo,
  seed,
  region,
  category,
  size = 'card',
  sizes,
  priority,
  className,
}: {
  photo: CampaignPhoto;
  seed: string;
  region: string | null;
  category: string;
  size?: 'card' | 'page';
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  const { rings } = contourRings(seed, 7);
  return (
    <div className={cn('relative h-full w-full overflow-hidden bg-brand-surface', className)}>
      <Image
        src={photo.src}
        alt={photo.alt}
        fill
        sizes={sizes}
        priority={priority}
        placeholder="blur"
        blurDataURL={photo.blur}
        className="cover-photo object-cover"
      />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,color-mix(in_oklab,var(--deep)_92%,transparent)_0%,color-mix(in_oklab,var(--deep)_55%,transparent)_38%,transparent_70%)]" />
      <svg aria-hidden viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" className="cover-contours absolute -inset-2 h-[calc(100%+1rem)] w-[calc(100%+1rem)] [mask-image:linear-gradient(to_top,black,transparent_60%)]">
        <g fill="none" stroke="var(--sage)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          {rings.map((d, i) => (
            <path key={i} d={d} opacity={i % 3 === 2 ? 0.35 : 0.18} />
          ))}
        </g>
      </svg>
      <div className={cn('relative flex h-full flex-col justify-between', size === 'page' ? 'p-6 sm:p-8' : 'p-4 sm:p-5')}>
        <p className="w-fit rounded-full bg-[color-mix(in_oklab,var(--deep)_78%,transparent)] px-2.5 py-1 text-[0.6875rem] leading-none font-semibold tracking-[0.06em] text-sage shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--sage)_40%,transparent)]">
          {DEMO_LABEL}
        </p>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div>
            <p className={cn('font-semibold tracking-[-0.02em] text-warm', size === 'page' ? 'text-xl sm:text-2xl' : 'text-md')}>{region ?? category}</p>
            <p className="mt-1 text-xs font-semibold tracking-[0.12em] text-sage uppercase">{category}</p>
          </div>
          <p className="text-[0.6875rem] font-medium text-warm/80">{PHOTO_CAPTION}</p>
        </div>
      </div>
    </div>
  );
}

/** "Photo: Author, Licence, via Source", each part linked. Required by CC BY / BY-SA. */
export function PhotoCredit({ photo, className }: { photo: CampaignPhoto; className?: string }) {
  const c = photo.credit;
  return (
    <p className={cn('text-xs text-ink-3', className)}>
      Photo:{' '}
      <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="link-u relative z-[2] font-medium text-ink-2">
        {c.author}
      </a>
      ,{' '}
      <a href={c.licenceUrl} target="_blank" rel="noopener noreferrer license" className="link-u relative z-[2] font-medium text-ink-2">
        {c.licence}
      </a>
      , via{' '}
      <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="link-u relative z-[2] font-medium text-ink-2">
        {c.source}
      </a>
    </p>
  );
}
