import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getRepository } from '@/server/repository';
import { Container } from '@/components/ui/container';
import { Hash } from '@/components/ui/hash';
import { TrustCenterLive, type TrustContext } from '@/components/verify/trust-center';
import { TxHistory } from '@/components/campaign/tx-history';
import { OfferDetail } from '@/components/pledge/offer-detail';
import { listPublicCampaignRefs } from '@/lib/ui/public-campaigns';

// One 64-hex route serves two records: a pledge (offer ID) and, for campaigns created
// before the pledge model, a legacy campaign contract address.
type Params = { params: Promise<{ address: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { address } = await params;
  return {
    title: 'Public record',
    description: `Public record ${address.slice(0, 10)}: chain-derived facts only. No wallet or account needed.`,
    robots: { index: false },
  };
}

export default async function VerifyPage({ params }: Params) {
  const { address: raw } = await params;
  const id = raw.toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(id)) notFound();

  let legacy = null;
  try {
    const repo = getRepository();
    legacy = repo.configured ? await repo.getCampaignByAddress(id) : null;
  } catch {
    legacy = null;
  }

  if (legacy) {
    const context: TrustContext = {
      campaign: { title: legacy.campaign.title, slug: legacy.campaign.slug, metadataHash: legacy.campaign.metadataHash },
      milestones: legacy.milestones.map((m) => ({ position: m.position, title: m.title, beneficiaryLabel: m.beneficiaryLabel })),
      reviewers: legacy.reviewers.map((r) => ({ slot: r.slot, reviewerName: r.reviewerName })),
    };
    return (
      <Container className="pt-10 sm:pt-14">
        <header className="border-b border-line pb-8">
          <h1 className="text-xl font-semibold sm:text-2xl">Everything on this page is read from the chain.</h1>
          <p className="mt-4 max-w-2xl text-md text-ink-2">
            Contract record for <Link href={`/campaign/${legacy.campaign.slug}`} className="rounded-sm font-semibold text-ink underline-offset-4 hover:underline">{legacy.campaign.title}</Link>, a campaign created before pledges. OpenPalm cannot edit it.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-3">
            <span>Contract</span>
            <Hash value={id} label="contract address" />
          </div>
        </header>
        <div className="mt-10">
          <TrustCenterLive address={id} context={context} />
        </div>
        <section aria-labelledby="indexed" className="mt-16">
          <h2 id="indexed" className="text-lg font-semibold">Recorded transactions</h2>
          <p className="mt-2 max-w-prose text-base text-ink-2">Shown as confirmed only once seen on chain.</p>
          <div className="mt-5">
            <TxHistory transactions={legacy.transactions} />
          </div>
        </section>
      </Container>
    );
  }

  const campaigns = await listPublicCampaignRefs();
  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm font-medium text-ink-3">
        <Link href="/verify" className="rounded-sm hover:text-accent-ink">Verify</Link>
      </p>
      <header className="mt-3 border-b border-line pb-8">
        <h1 className="text-xl font-semibold sm:text-2xl">Public record of a pledge</h1>
        <p className="mt-4 max-w-2xl text-md text-ink-2">
          Read from the signed pledge itself and checked against the chain. The giver is not shown because the chain does not know them. No wallet or account needed.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-3">
          <span>Pledge ID</span>
          <Hash value={id} label="pledge ID" />
        </div>
      </header>
      <div className="mt-10">
        <OfferDetail offerId={id} campaigns={campaigns} mode="verify" />
      </div>
    </Container>
  );
}
