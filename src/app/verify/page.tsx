import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { VerifyLookup } from '@/components/verify/verify-lookup';
import { listPublicCampaignRefs } from '@/lib/ui/public-campaigns';

export const metadata: Metadata = {
  title: 'Verify',
  description: 'Check any campaign or pledge yourself. Figures are read from the chain. No wallet or account needed.',
  alternates: { canonical: '/verify' },
};

export default async function VerifyIndexPage() {
  const campaigns = await listPublicCampaignRefs(50);
  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader title="Verify" description="Check a campaign or a pledge yourself. Figures are read from the chain, not from us. No wallet or account needed." />
      <div className="mt-12 grid gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="lookup" className="rounded-lg border border-line bg-surface p-6 sm:p-8">
          <h2 id="lookup" className="sr-only">Look up an ID</h2>
          <VerifyLookup />
        </section>
        <section aria-labelledby="by-campaign">
          <h2 id="by-campaign" className="text-lg font-semibold">Campaign records</h2>
          {campaigns.length ? (
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <Link href={`/verify/campaign/${c.chainCampaignId}`} className="group flex items-center justify-between gap-4 py-4">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink group-hover:text-accent-ink">{c.title}</span>
                      <span className="block text-sm text-ink-3">{c.organizerName}</span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-accent-ink" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-base text-ink-2">No published campaigns yet. Their records appear here once they are.</p>
          )}
        </section>
      </div>
    </Container>
  );
}
