import Link from 'next/link';
import type { Campaign } from '@/types/domain';
import { CoverImage } from './cover-image';
import { ChainProgress } from './chain-progress';
import { Status } from '@/components/ui/status';
import { categoryLabel, VERIFICATION } from '@/lib/ui/labels';
import { deadlineLabel } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';
import type { ReactNode } from 'react';

/** Grid item for campaign lists. The whole card is one link; progress is read from chain. */
export function CampaignCard({ campaign, progress, className }: { campaign: Campaign; progress?: ReactNode; className?: string }) {
  return (
    <article className={cn('group relative flex flex-col', className)}>
      <CoverImage src={campaign.coverImageUrl} alt="" />
      <div className="mt-4 flex flex-1 flex-col">
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <span>{categoryLabel(campaign.category)}</span>
          <span aria-hidden>·</span>
          <span>{deadlineLabel(campaign.deadline)}</span>
        </p>
        <h3 className="mt-1.5 text-lg font-semibold leading-snug text-ink">
          <Link href={`/campaign/${campaign.slug}`} className="after:absolute after:inset-0 after:rounded-lg group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
            {campaign.title}
          </Link>
        </h3>
        <p className="mt-1.5 line-clamp-2 text-base text-ink-2">{campaign.summary}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
          <span className="text-ink">{campaign.organizerName}</span>
          <Status tone={VERIFICATION[campaign.organizerVerification].tone}>{VERIFICATION[campaign.organizerVerification].label}</Status>
        </p>
        <div className="mt-auto pt-4">{progress ?? <ChainProgress address={campaign.contractAddress} />}</div>
      </div>
    </article>
  );
}

/** Large editorial feature for the home page. */
export function FeaturedCampaign({ campaign, progress }: { campaign: Campaign; progress?: ReactNode }) {
  return (
    <article className="group relative grid gap-6 md:grid-cols-[1.35fr_1fr] md:items-center md:gap-10">
      <CoverImage src={campaign.coverImageUrl} alt="" ratio="4/3" priority />
      <div>
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <span>{categoryLabel(campaign.category)}</span>
          <span aria-hidden>·</span>
          <span>{deadlineLabel(campaign.deadline)}</span>
        </p>
        <h3 className="mt-2 text-xl font-semibold text-ink">
          <Link href={`/campaign/${campaign.slug}`} className="after:absolute after:inset-0 after:rounded-lg group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
            {campaign.title}
          </Link>
        </h3>
        <p className="mt-3 line-clamp-4 text-md text-ink-2">{campaign.summary}</p>
        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="text-ink">{campaign.organizerName}</span>
          <Status tone={VERIFICATION[campaign.organizerVerification].tone}>{VERIFICATION[campaign.organizerVerification].label}</Status>
        </p>
        <div className="mt-6 max-w-sm">{progress ?? <ChainProgress address={campaign.contractAddress} />}</div>
      </div>
    </article>
  );
}

export function CampaignGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}
