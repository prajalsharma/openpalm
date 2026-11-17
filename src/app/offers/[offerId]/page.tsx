import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Container } from '@/components/ui/container';
import { Hash } from '@/components/ui/hash';
import { OfferDetail } from '@/components/pledge/offer-detail';
import { listPublicCampaignRefs } from '@/lib/ui/public-campaigns';
import { HEX64 } from '@/lib/ui/offers';

type Params = { params: Promise<{ offerId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { offerId } = await params;
  return { title: `Pledge ${offerId.slice(0, 8)}`, description: 'A pledge on the OpenPalm board: what it gives, what it wants, and whether its funds are still unspent.', robots: { index: false } };
}

export default async function OfferPage({ params }: Params) {
  const { offerId: raw } = await params;
  const offerId = raw.toLowerCase().replace(/^0x/, '');
  if (!HEX64.test(offerId)) notFound();
  const campaigns = await listPublicCampaignRefs();
  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm font-medium text-ink-3">
        <Link href="/offers" className="rounded-sm hover:text-accent-ink">Pledge board</Link>
      </p>
      <header className="mt-3 border-b border-line pb-8">
        <h1 className="text-xl font-semibold sm:text-2xl">Pledge</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-3">
          <span>ID</span>
          <Hash value={offerId} label="pledge ID" />
        </div>
      </header>
      <div className="mt-10">
        <OfferDetail offerId={offerId} campaigns={campaigns} mode="board" />
      </div>
    </Container>
  );
}
