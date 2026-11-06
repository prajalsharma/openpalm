import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getRepository } from '@/server/repository';
import { CampaignView } from '@/components/campaign/campaign-view';

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const repo = await getRepository();
  if (!repo.configured) notFound();
  const bundle = await repo.getCampaignBySlug(slug);
  if (!bundle) notFound();
  return {
    title: bundle.campaign.title,
    description: bundle.campaign.summary,
    alternates: { canonical: `/campaign/${slug}` },
    openGraph: { title: bundle.campaign.title, description: bundle.campaign.summary, type: 'article' },
  };
}

export default async function CampaignPage({ params }: Params) {
  const { slug } = await params;
  const repo = await getRepository();
  // Without a database no campaign can be resolved: answer with a real 404.
  if (!repo.configured) notFound();
  const bundle = await repo.getCampaignBySlug(slug);
  if (!bundle) notFound();
  return <CampaignView bundle={bundle} />;
}
