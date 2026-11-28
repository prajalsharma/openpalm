import { TransitionLink } from '@/components/motion/view-transition';
import { vtName } from '@/lib/ui/vt-name';
import { coverFacts } from '@/lib/ui/campaign-meta';
import type { ReactNode } from 'react';
import type { Campaign } from '@/types/domain';
import { CoverImage } from './cover-image';
import { PhotoCredit } from './photo-cover';
import { photoFor } from '@/lib/ui/campaign-photos';
import { CardProgress } from '@/components/pledge/card-progress';
import { Status } from '@/components/ui/status';
import { categoryLabel, VERIFICATION } from '@/lib/ui/labels';
import { deadlineLabel } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';

/** Grid item for campaign lists. The whole card is one link; progress comes from the pledge summary. */
export function CampaignCard({ campaign, progress, className }: { campaign: Campaign; progress?: ReactNode; className?: string }) {
  return (
    <article className={cn('card-hover group relative flex flex-col overflow-hidden rounded-lg border bg-surface', className)}>
      <CoverImage src={campaign.coverImageUrl} alt={campaign.title} className="rounded-none" cover={coverFacts(campaign)} vtName={vtName('cover', campaign.slug)} />
      <div className="flex flex-1 flex-col p-5">
        <p className="text-sm text-ink-3">
          <span className="font-semibold text-accent-ink">{categoryLabel(campaign.category)}</span>
          <span aria-hidden className="mx-1.5">·</span>
          <span>{deadlineLabel(campaign.deadline)}</span>
        </p>
        <h3 className="mt-2 text-md leading-snug font-semibold">
          <TransitionLink href={`/campaign/${campaign.slug}`} className="rounded-sm after:absolute after:inset-0 after:rounded-lg">
            <span style={{ viewTransitionName: vtName('title', campaign.slug) }}>{campaign.title}</span>
          </TransitionLink>
        </h3>
        <p className="mt-2 line-clamp-2 text-sm text-ink-2">{campaign.summary}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold text-ink">{campaign.organizerName}</span>
          <Status tone={VERIFICATION[campaign.organizerVerification].tone}>{VERIFICATION[campaign.organizerVerification].label}</Status>
        </p>
        <div className="mt-auto pt-5">{progress ?? <CardProgress campaignId={campaign.id} target={campaign.targetAmount} />}</div>
        {photoFor(campaign.slug) && !campaign.coverImageUrl ? <PhotoCredit photo={photoFor(campaign.slug)!} className="mt-4" /> : null}
      </div>
    </article>
  );
}

/** Large editorial feature for the home page. */
export function FeaturedCampaign({ campaign, progress }: { campaign: Campaign; progress?: ReactNode }) {
  return (
    <article className="group relative grid gap-8 md:grid-cols-[1.3fr_1fr] md:items-center md:gap-12">
      <CoverImage src={campaign.coverImageUrl} alt={campaign.title} ratio="4/3" priority cover={{ ...coverFacts(campaign), size: 'page' }} vtName={vtName('cover', campaign.slug)} className="lift" />
      <div>
        <p className="text-sm text-ink-3">
          <span className="font-semibold text-accent-ink">{categoryLabel(campaign.category)}</span>
          <span aria-hidden className="mx-1.5">·</span>
          <span>{deadlineLabel(campaign.deadline)}</span>
        </p>
        <h3 className="mt-3 text-xl font-semibold">
          <TransitionLink href={`/campaign/${campaign.slug}`} className="rounded-sm after:absolute after:inset-0 after:rounded-lg group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
            <span style={{ viewTransitionName: vtName('title', campaign.slug) }}>{campaign.title}</span>
          </TransitionLink>
        </h3>
        <p className="mt-3 line-clamp-4 text-base text-ink-2">{campaign.summary}</p>
        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold text-ink">{campaign.organizerName}</span>
          <Status tone={VERIFICATION[campaign.organizerVerification].tone}>{VERIFICATION[campaign.organizerVerification].label}</Status>
        </p>
        <div className="mt-6 max-w-sm">{progress ?? <CardProgress campaignId={campaign.id} target={campaign.targetAmount} />}</div>
      </div>
    </article>
  );
}

export function CampaignGrid({ children }: { children: ReactNode }) {
  return <div className="reveal-stagger grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}
