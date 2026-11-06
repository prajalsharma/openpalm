import { getRepository } from '@/server/repository';
import { brandOg, campaignOg, OG_SIZE } from '@/lib/ui/og';
import { categoryLabel } from '@/lib/ui/labels';

export const alt = 'OpenPalm campaign';
export const size = OG_SIZE;
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const repo = await getRepository();
    const b = await repo.getCampaignBySlug(slug);
    if (!b) return brandOg();
    const cover = b.campaign.coverImageUrl && /^https:\/\//.test(b.campaign.coverImageUrl) ? b.campaign.coverImageUrl : null;
    return campaignOg({ title: b.campaign.title, category: categoryLabel(b.campaign.category), organizerName: b.campaign.organizerName, coverImageUrl: cover });
  } catch {
    return brandOg();
  }
}
