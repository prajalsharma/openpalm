import { ArrowUpRight } from 'lucide-react';
import { CopyButton } from '@/components/ui/copy-button';
import { CONTRACTS, DEPLOYED_ON, NETWORK_LABEL, OTHER_EXPLORERS, TEST_MINTS, explorer, shortHex } from '@/lib/ui/deployments';

/** The deployed contracts as a calm document: what exists on chain today, with explorer links. */
export function ContractsRecord() {
  const date = new Date(`${DEPLOYED_ON}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <section id="contracts" aria-labelledby="contracts-h" className="scroll-mt-28">
      <h2 id="contracts-h" className="text-lg font-semibold">
        Contracts
      </h2>
      <p className="mt-2 max-w-2xl text-base text-ink-2">
        Test network. Campaign registrations and settlements will appear here as they are confirmed. tUSD has no monetary value.
      </p>

      <div className="mt-6 space-y-5">
        {CONTRACTS.map((c) => (
          <article key={c.id} aria-labelledby={`c-${c.id}`} className="rounded-xl bg-surface p-5 shadow-[0_0_0_1px_var(--line)] sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 id={`c-${c.id}`} className="text-md font-semibold">
                  {c.name}
                </h3>
                <p className="mt-0.5 text-sm text-ink-3">{c.role}</p>
              </div>
              <span className="inline-flex items-center rounded-full bg-verified-soft px-2.5 py-1 text-xs font-semibold text-verified-ink">Confirmed</span>
            </div>
            <dl className="mt-4 grid gap-x-6 text-sm sm:grid-cols-[9.5rem_minmax(0,1fr)]">
              <dt className="border-t border-line pt-3 font-semibold text-ink-3 sm:pb-3">Address</dt>
              <dd className="pb-3 sm:border-t sm:border-line sm:pt-3">
                <span className="flex items-start gap-1">
                  <code className="min-w-0 font-mono text-xs leading-5 break-all text-ink">{c.address}</code>
                  <CopyButton value={c.address} label={`Copy ${c.name} address`} className="-mt-1" />
                </span>
                <a href={explorer.contract(c.address)} target="_blank" rel="noopener noreferrer" className="link-u mt-1 inline-flex items-center gap-0.5 text-xs font-semibold text-accent-ink">
                  View on explorer <ArrowUpRight className="size-3" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </dd>
              <dt className="border-t border-line pt-3 font-semibold text-ink-3 sm:pb-3">Deploy transaction</dt>
              <dd className="pb-3 sm:border-t sm:border-line sm:pt-3">
                <a href={explorer.tx(c.deployTx)} target="_blank" rel="noopener noreferrer" className="link-u inline-flex items-center gap-0.5 font-mono text-xs text-accent-ink" title={c.deployTx}>
                  {shortHex(c.deployTx)} <ArrowUpRight className="size-3" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </dd>
              <dt className="border-t border-line pt-3 font-semibold text-ink-3 sm:pb-3">Block</dt>
              <dd className="pb-3 sm:border-t sm:border-line sm:pt-3">
                <a href={explorer.block(c.block)} target="_blank" rel="noopener noreferrer" className="link-u figure text-ink">
                  {c.block.toLocaleString('en-GB')}
                </a>
              </dd>
              <dt className="border-t border-line pt-3 font-semibold text-ink-3 sm:pb-0">Date</dt>
              <dd className="sm:border-t sm:border-line sm:pt-3">{date}</dd>
            </dl>
          </article>
        ))}
      </div>

      <h3 className="mt-10 text-md font-semibold">Test tUSD mints</h3>
      <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
        {TEST_MINTS.map((m) => (
          <li key={m.tx} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
            <span className="figure font-semibold text-ink">{m.amount}</span>
            <a href={explorer.tx(m.tx)} target="_blank" rel="noopener noreferrer" className="link-u inline-flex items-center gap-0.5 font-mono text-xs text-accent-ink" title={m.tx}>
              {shortHex(m.tx)} <ArrowUpRight className="size-3" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            <span className="text-ink-3">
              Block{' '}
              <a href={explorer.block(m.block)} target="_blank" rel="noopener noreferrer" className="link-u figure text-ink-2">
                {m.block.toLocaleString('en-GB')}
              </a>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-ink-3">
        Network: {NETWORK_LABEL}. Also browsable on{' '}
        {OTHER_EXPLORERS.map((e, i) => (
          <span key={e.name}>
            <a href={e.href} target="_blank" rel="noopener noreferrer" className="link-u font-semibold text-accent-ink">
              {e.name}
            </a>
            {i < OTHER_EXPLORERS.length - 1 ? ' and ' : '.'}
          </span>
        ))}
      </p>
    </section>
  );
}
