import type { MetadataRoute } from 'next';
import { getRepository } from '@/server/repository';
import { siteUrl } from '@/lib/ui/site';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const pages: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${base}/explore`, changeFrequency: 'daily', priority: 0.8 },
  ];
  try {
    const repo = await getRepository();
    const { items } = await repo.listPublicCampaigns({ sort: 'newest', limit: 500 });
    for (const c of items) pages.push({ url: `${base}/campaign/${c.slug}`, lastModified: c.createdAt, changeFrequency: 'daily', priority: 0.7 });
  } catch {
    // Database unavailable: still serve the static pages.
  }
  return pages;
}
