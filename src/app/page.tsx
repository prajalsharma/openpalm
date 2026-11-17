import { getRepository } from '@/server/repository';
import { isSupabaseConfigured } from '@/lib/supabase/env';
import { HomeView } from '@/components/home/home-view';

export default async function HomePage() {
  const repo = await getRepository();
  // Without a database the story still renders; the causes section previews the demonstrations.
  if (!isSupabaseConfigured() || !repo.configured) return <HomeView campaigns={[]} />;
  const recent = await repo.listPublicCampaigns({ sort: 'featured', limit: 6 });
  return <HomeView campaigns={recent.items} />;
}
