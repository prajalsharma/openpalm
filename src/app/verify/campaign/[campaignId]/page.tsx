import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Container } from '@/components/ui/container';
import { CampaignVerify } from '@/components/verify/campaign-verify';
import { findPublicCampaign } from '@/lib/ui/public-campaigns';

type Params = { params: Promise<{ campaignId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { campaignId } = await params;
  const c = await findPublicCampaign(decodeURIComponent(campaignId).slice(0, 120));
  return {
    title: c ? `Public record: ${c.title}` : 'Public campaign record',
    description: 'Settled total, lock state and settlement transactions, read from the chain. No wallet or account needed.',
  };
}

export default async function VerifyCampaignPage({ params }: Params) {
  const { campaignId } = await params;
  const c = await findPublicCampaign(decodeURIComponent(campaignId).slice(0, 120));
  if (!c) notFound();
  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm font-medium text-ink-3">
        <Link href="/verify" className="rounded-sm hover:text-accent-ink">Verify</Link>
      </p>
      <header className="mt-3 border-b border-line pb-8">
        <h1 className="text-xl font-semibold sm:text-2xl">Everything on this page is read from the chain.</h1>
        <p className="mt-4 max-w-2xl text-md text-ink-2">
          Public record for <Link href={`/campaign/${c.slug}`} className="rounded-sm font-semibold text-ink underline-offset-4 hover:underline">{c.title}</Link>, organised by {c.organizerName}.
          No wallet or account is needed to check it. OpenPalm cannot edit it.
        </p>
      </header>
      <div className="mt-10">
        <CampaignVerify campaignId={c.id} chainCampaignId={c.chainCampaignId} />
      </div>
    </Container>
  );
}
