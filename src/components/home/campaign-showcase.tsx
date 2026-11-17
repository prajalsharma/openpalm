import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Campaign } from '@/types/domain';
import { CampaignCard } from '@/components/campaign/campaign-card';
import { RegionCover } from '@/components/campaign/region-cover';
import { PhotoCover, PhotoCredit } from '@/components/campaign/photo-cover';
import { photoFor } from '@/lib/ui/campaign-photos';
import { Reveal } from '@/components/motion/reveal';
import { CoverParallax } from './cover-parallax';
import { cn } from '@/lib/ui/cn';

/*
 * Campaigns on the home page. When published campaigns exist, they are shown from the database.
 * Until the three demonstration campaigns are published, they are previewed here from their
 * written plan only: no figures, no progress, no transactions, and "Not open for pledges yet".
 * Every cover carries the "Test-network demonstration" label (RegionCover).
 */
const DEMOS = [
  {
    seed: 'demo-nepal-trishuli-footbridge',
    region: 'Trishuli corridor, Nepal',
    category: 'Community',
    title: 'Footbridge, Trishuli corridor',
    line: 'Rebuild one pedestrian footbridge after the August 2026 flash flood, in three reviewed stages: survey, materials, construction.',
  },
  {
    seed: 'demo-bhutan-haa-shelter-water',
    region: 'Haa, Bhutan',
    category: 'Emergency',
    title: 'Flood shelter and water supply, Haa',
    line: 'Temporary shelter and a restored drinking-water supply for families after the October 2025 flash floods.',
  },
  {
    seed: 'demo-aceh-clean-water',
    region: 'Aceh and North Sumatra, Indonesia',
    category: 'Humanitarian',
    title: 'Clean water for displaced families, Aceh',
    line: 'Water filters, storage and hygiene kits for families displaced by the Sumatra floods, with independent water testing.',
  },
];

export function CampaignShowcase({ campaigns }: { campaigns: Campaign[] }) {
  return (
    <section aria-labelledby="causes" className="border-t border-line">
      <div className="mx-auto w-full max-w-6xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <Reveal className="max-w-xl">
            <h2 id="causes" className="text-[clamp(1.75rem,3vw,2.5rem)] leading-tight font-semibold">
              Causes on OpenPalm
            </h2>
            <p className="mt-4 text-base text-ink-2">
              Three demonstration campaigns on the test network, built from real flood responses in Nepal, Bhutan and Indonesia. They are not real appeals.
            </p>
          </Reveal>
          <Link href="/explore" className="group inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-accent-ink">
            <span className="link-u">Discover causes</span>
            <ArrowRight className="size-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>

        {campaigns.length ? (
          <Reveal stagger className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.slice(0, 6).map((c) => (
              <CampaignCard key={c.id} campaign={c} />
            ))}
          </Reveal>
        ) : (
          <DemoCampaignCards className="mt-12" />
        )}
      </div>
    </section>
  );
}

/** The three demonstration campaigns as previews (photo of the region, labelled, credited). Home and /explore. */
export function DemoCampaignCards({ className, layout = 'feature' }: { className?: string; layout?: 'feature' | 'row' }) {
  const feature = layout === 'feature';
  return (
    <Reveal stagger className={cn('grid grid-cols-1 gap-6', feature ? 'lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:grid-rows-2' : 'sm:grid-cols-2 lg:grid-cols-3', className)}>
      {DEMOS.map((d, i) => {
        const big = feature && i === 0;
        const photo = photoFor(d.seed);
        return (
          <article key={d.seed} className={cn('card-hover group relative flex flex-col overflow-hidden rounded-xl border bg-surface', big && 'lg:row-span-2')}>
            <div className={cn('relative overflow-hidden', big ? 'aspect-[4/3] lg:aspect-auto lg:min-h-[22rem] lg:flex-1' : feature ? 'aspect-[21/9]' : 'aspect-[3/2]')}>
              <CoverParallax>
                {photo ? (
                  <PhotoCover
                    photo={photo}
                    seed={d.seed}
                    region={d.region}
                    category={d.category}
                    size={big ? 'page' : 'card'}
                    sizes={big ? '(min-width: 1024px) 640px, 100vw' : '(min-width: 1024px) 460px, (min-width: 640px) 50vw, 100vw'}
                  />
                ) : (
                  <RegionCover seed={d.seed} region={d.region} category={d.category} size={big ? 'page' : 'card'} />
                )}
              </CoverParallax>
            </div>
            <div className={cn('flex flex-col p-6', !big && 'flex-1')}>
              <h3 className={cn('font-semibold', big ? 'text-lg sm:text-xl' : 'text-md')}>
                <Link href="/explore" className="rounded-sm after:absolute after:inset-0">
                  {d.title}
                </Link>
              </h3>
              <p className="mt-2 text-sm text-ink-2">{d.line}</p>
              <p className="mt-4 text-sm font-semibold text-ink-3">Not open for pledges yet</p>
              {photo ? <PhotoCredit photo={photo} className="mt-auto pt-4" /> : null}
            </div>
          </article>
        );
      })}
    </Reveal>
  );
}
