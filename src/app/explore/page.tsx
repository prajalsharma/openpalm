import type { Metadata } from 'next';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import type { CampaignCategory } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { SearchForm } from '@/components/explore/search-form';
import { ExploreFilters } from '@/components/explore/filters';
import { CampaignCard } from '@/components/campaign/campaign-card';
import { ExploreGrid } from '@/components/explore/explore-grid';
import { DemoCampaignCards } from '@/components/home/campaign-showcase';
import { EmptyState } from '@/components/ui/empty';
import { ButtonLink } from '@/components/ui/button';
import { CATEGORIES, categoryLabel } from '@/lib/ui/labels';

export const metadata: Metadata = {
  title: 'Explore campaigns',
  description: 'Find verified causes to pledge to. Your money stays in your wallet until the cause is verified and funded.',
  alternates: { canonical: '/explore' },
};

const PAGE = 12;
type Sort = 'featured' | 'newest' | 'ending_soon';

export default async function ExplorePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const q = str('q')?.slice(0, 120) || undefined;
  const categoryRaw = str('category');
  const category = CATEGORIES.some((c) => c.value === categoryRaw) ? (categoryRaw as CampaignCategory) : undefined;
  const sortRaw = str('sort');
  const sort: Sort = sortRaw === 'newest' || sortRaw === 'ending_soon' ? sortRaw : 'featured';
  const page = Math.max(1, Number.parseInt(str('page') ?? '1', 10) || 1);

  const repo = await getRepository();
  if (!isSupabaseConfigured() || !repo.configured) return <NotConfigured page="Explore campaigns" />;
  const { items, total } = await repo.listPublicCampaigns({ q, category, sort, limit: PAGE * page, offset: 0 });

  const heading = q ? `Results for “${q}”` : category ? categoryLabel(category) : 'Explore campaigns';
  const more = items.length < total;
  const nextParams = new URLSearchParams();
  if (q) nextParams.set('q', q);
  if (category) nextParams.set('category', category);
  if (sort !== 'featured') nextParams.set('sort', sort);
  nextParams.set('page', String(page + 1));

  return (
    <Container className="pt-12 sm:pt-20">
      <h1 className="rise text-[clamp(2rem,4vw,2.75rem)] leading-tight font-semibold">{heading}</h1>
      <p className="mt-3 text-md text-ink-2">
        {total === 0 ? 'No live campaigns match.' : `${total} live campaign${total === 1 ? '' : 's'}. Every one is reviewed before it goes live.`}
      </p>
      <SearchForm defaultValue={q} className="mt-6 max-w-xl" hidden={{ category, sort: sort === 'featured' ? undefined : sort }} />
      <div className="mt-8 border-b border-line pb-4">
        <ExploreFilters q={q} category={category} sort={sort} />
      </div>
      <div className="mt-10">
        {items.length ? (
          <>
            <ExploreGrid items={items.map((c) => ({ id: c.id, node: <CampaignCard campaign={c} className="w-full" /> }))} />
            {more ? (
              <div className="mt-14 flex justify-center">
                <ButtonLink href={`/explore?${nextParams.toString()}`} variant="secondary" scroll={false}>
                  Show more
                </ButtonLink>
              </div>
            ) : null}
          </>
        ) : (
          <EmptyState
            title={q || category ? 'Nothing matches that search' : 'No live campaigns yet'}
            action={q || category ? <ButtonLink href="/explore" variant="secondary">Clear filters</ButtonLink> : <ButtonLink href="/create">Start a campaign</ButtonLink>}
          >
            {q || category ? 'Try a broader word, or browse all categories.' : 'Campaigns appear here once they pass review and three named reviewers sign off.'}
          </EmptyState>
        )}
        {!items.length && !q && !category ? (
          <section aria-labelledby="demos-h" className="mt-16">
            <h2 id="demos-h" className="text-lg font-semibold">
              Demonstration campaigns
            </h2>
            <p className="mt-2 max-w-2xl text-base text-ink-2">
              Previews of the three test-network demonstrations, built from real flood responses. They open for pledges once reviewers sign off. They are not real appeals.
            </p>
            <DemoCampaignCards layout="row" className="mt-8" />
          </section>
        ) : null}
      </div>
    </Container>
  );
}
