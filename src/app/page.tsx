import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { HomeHero, HomeView } from '@/components/home/home-view';

export default async function HomePage() {
  const repo = await getRepository();
  if (!isSupabaseConfigured() || !repo.configured)
    return (
      <>
        <HomeHero />
        <NotConfigured />
      </>
    );
  const [featured, recent] = await Promise.all([
    repo.listPublicCampaigns({ sort: 'featured', limit: 1 }),
    repo.listPublicCampaigns({ sort: 'newest', limit: 7 }),
  ]);
  const lead = featured.items[0] ?? null;
  const rest = recent.items.filter((c) => c.id !== lead?.id).slice(0, 6);
  return <HomeView lead={lead} rest={rest} total={recent.total} />;
}
