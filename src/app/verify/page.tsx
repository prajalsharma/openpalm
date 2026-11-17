import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Container } from '@/components/ui/container';
import { VerifyLookup } from '@/components/verify/verify-lookup';
import { ContractsRecord } from '@/components/verify/contracts-record';
import { DrawCheck } from '@/components/motion/draw-check';
import { listPublicCampaignRefs } from '@/lib/ui/public-campaigns';

export const metadata: Metadata = {
  title: 'Verify',
  description: 'Check any campaign or pledge yourself. Figures are read from the chain. No wallet or account needed.',
  alternates: { canonical: '/verify' },
};

/** A calm, document-like proof record: one column, plain headings, every figure from the chain. */
export default async function VerifyIndexPage() {
  const campaigns = await listPublicCampaignRefs(50);
  return (
    <Container size="narrow" className="pt-12 sm:pt-20">
      <header className="border-b border-line pb-10">
        <DrawCheck size={48} />
        <h1 className="mt-6 text-[clamp(2rem,4vw,2.75rem)] leading-tight font-semibold">Verify it yourself</h1>
        <p className="mt-4 max-w-2xl text-md text-ink-2 sm:text-lg sm:leading-8">
          Check a campaign or a pledge without trusting us. Everything on these pages is read from the chain. No wallet or account needed.
        </p>
      </header>

      <section aria-labelledby="lookup" className="mt-12">
        <h2 id="lookup" className="text-lg font-semibold">
          Look up an ID
        </h2>
        <div className="mt-5 rounded-xl bg-surface p-6 shadow-[0_0_0_1px_var(--line)] sm:p-8">
          <VerifyLookup />
        </div>
      </section>

      <section aria-labelledby="by-campaign" className="mt-16">
        <h2 id="by-campaign" className="text-lg font-semibold">
          Campaign records
        </h2>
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
          <p className="mt-4 border-y border-line py-5 text-base text-ink-2">No published campaigns yet. Their records appear here once they are registered on chain.</p>
        )}
      </section>

      <div className="mt-16">
        <ContractsRecord />
      </div>
    </Container>
  );
}
