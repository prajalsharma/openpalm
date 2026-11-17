import type { Metadata } from 'next';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { OfferBoard } from '@/components/pledge/offer-board';
import { listPublicCampaignRefs } from '@/lib/ui/public-campaigns';

export const metadata: Metadata = {
  title: 'Pledge board',
  description: 'Every pledge across every campaign in one shared place. Gross pledged, unique backing, overlapping and settled, kept apart.',
  alternates: { canonical: '/offers' },
};

export default async function OffersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const campaign = typeof sp.campaign === 'string' ? sp.campaign.slice(0, 80) : null;
  const campaigns = await listPublicCampaignRefs();
  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader title="Pledge board" description="Every pledge to every campaign, in one shared place. Money stays in givers' wallets until a campaign settles." />
      <div className="mt-12">
        <OfferBoard campaigns={campaigns} campaignFilter={campaign} />
      </div>
    </Container>
  );
}
