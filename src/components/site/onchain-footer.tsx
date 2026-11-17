import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { CONTRACTS, NETWORK_LABEL, explorer, shortHex } from '@/lib/ui/deployments';

/** Footer transparency block: the two deployed contracts, each with copy and an explorer link. */
export function OnchainFooter() {
  return (
    <section aria-labelledby="onchain-h" className="border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 md:grid-cols-[1.5fr_3fr] md:items-start lg:px-8">
        <div>
          <h2 id="onchain-h" className="label">
            On-chain contracts
          </h2>
          <p className="mt-2 text-sm text-ink-3">Network: {NETWORK_LABEL}</p>
        </div>
        <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
          {CONTRACTS.map((c) => (
            <div key={c.id} className="min-w-0">
              <p className="text-sm font-semibold text-ink">{c.name}</p>
              <p className="mt-1 flex items-center gap-1 text-sm">
                <code className="font-mono text-xs text-ink-2" title={c.address}>
                  {shortHex(c.address)}
                </code>
                <CopyButton value={c.address} label={`Copy ${c.name} address`} />
                <a href={explorer.contract(c.address)} target="_blank" rel="noopener noreferrer" className="link-u ml-1 inline-flex items-center gap-0.5 font-semibold text-accent-ink">
                  Explorer <ArrowUpRight className="size-3.5" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </p>
            </div>
          ))}
          <Link href="/verify#contracts" className="link-u inline-flex w-fit items-center gap-1 text-sm font-semibold text-accent-ink sm:col-span-2">
            All deployments and transactions <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
