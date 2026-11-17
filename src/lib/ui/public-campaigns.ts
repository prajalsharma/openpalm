import 'server-only';
import type { Campaign } from '@/types/domain';
import { getRepository } from '@/server/repository';
import { isSupabaseConfigured } from '@/lib/supabase/env';

export interface PublicCampaignRef {
  id: string;
  chainCampaignId: string;
  slug: string;
  title: string;
  organizerName: string;
}

const ref = (c: Campaign): PublicCampaignRef => ({ id: c.id, chainCampaignId: c.chainCampaignId, slug: c.slug, title: c.title, organizerName: c.organizerName });

/** Public campaigns for pickers and lookups. Empty (never an error page) when the database is unavailable. */
export async function listPublicCampaignRefs(limit = 200): Promise<PublicCampaignRef[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const repo = getRepository();
    if (!repo.configured) return [];
    const { items } = await repo.listPublicCampaigns({ sort: 'newest', limit });
    return items.map(ref);
  } catch {
    return [];
  }
}

/** Resolve a campaign by chain campaign id (64 hex), app id, or slug. */
export async function findPublicCampaign(key: string): Promise<PublicCampaignRef | null> {
  const k = key.toLowerCase().replace(/^0x/, '');
  const list = await listPublicCampaignRefs(500);
  const hit = list.find((c) => c.chainCampaignId.toLowerCase() === k || c.id === key || c.slug === key);
  if (hit) return hit;
  if (!isSupabaseConfigured()) return null;
  try {
    const repo = getRepository();
    const b = repo.configured ? await repo.getCampaignBySlug(key) : null;
    return b ? ref(b.campaign) : null;
  } catch {
    return null;
  }
}
