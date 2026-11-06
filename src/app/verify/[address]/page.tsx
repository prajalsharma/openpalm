import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getRepository } from '@/server/repository';
import { Container } from '@/components/ui/container';
import { Hash } from '@/components/ui/hash';
import { TrustCenterLive, type TrustContext } from '@/components/verify/trust-center';
import { TxHistory } from '@/components/campaign/tx-history';

type Params = { params: Promise<{ address: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { address } = await params;
  return {
    title: 'Public trust record',
    description: `On-chain record of OpenPalm escrow ${address.slice(0, 10)}: funds, milestones, evidence hashes and reviewer votes.`,
    robots: { index: false },
  };
}

export default async function VerifyPage({ params }: Params) {
  const { address: raw } = await params;
  const address = raw.toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(address)) notFound();

  const repo = await getRepository();
  const bundle = await repo.getCampaignByAddress(address).catch(() => null);
  const context: TrustContext | null = bundle
    ? {
        campaign: { title: bundle.campaign.title, slug: bundle.campaign.slug, metadataHash: bundle.campaign.metadataHash },
        milestones: bundle.milestones.map((m) => ({ position: m.position, title: m.title, beneficiaryLabel: m.beneficiaryLabel })),
        reviewers: bundle.reviewers.map((r) => ({ slot: r.slot, reviewerName: r.reviewerName })),
      }
    : null;

  return (
    <Container className="pt-10 sm:pt-14">
      <header className="border-b border-line pb-8">
        <h1 className="text-2xl font-semibold text-ink">Public trust record</h1>
        {bundle ? <p className="mt-2 text-md text-ink">{bundle.campaign.title}</p> : null}
        <p className="mt-3 max-w-2xl text-md text-ink-2">
          Everything on this page is read directly from the escrow contract on Midnight. OpenPalm cannot edit it.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>Contract</span>
          <Hash value={address} label="contract address" />
        </div>
      </header>
      <div className="mt-10">
        <TrustCenterLive address={address} context={context} />
      </div>
      {bundle ? (
        <section aria-labelledby="indexed" className="mt-14">
          <h2 id="indexed" className="text-lg font-semibold text-ink">Indexed transactions</h2>
          <p className="mt-1 max-w-prose text-base text-ink-2">Recorded by the OpenPalm indexer. Shown as confirmed only once seen on chain.</p>
          <div className="mt-5">
            <TxHistory transactions={bundle.transactions} />
          </div>
        </section>
      ) : null}
    </Container>
  );
}
