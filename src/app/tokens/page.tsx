import type { Metadata } from 'next';
import Link from 'next/link';
import { Container } from '@/components/ui/container';
import { FUNDING_TOKENS, STATUS_LABEL, type TokenStatus } from '@/lib/ui/funding-tokens';

export const metadata: Metadata = {
  title: 'Funding tokens',
  description: 'Which tokens a campaign can be funded in, how public tokens become private pledges, and what is live today.',
  alternates: { canonical: '/tokens' },
};

const TONE: Record<TokenStatus, string> = {
  live: 'border-accent/40 bg-accent-soft text-accent-ink',
  built: 'border-pending/40 bg-pending-soft text-pending-ink',
  waiting: 'border-line-strong bg-surface text-ink-2',
};

const STEPS = [
  { title: 'Pay in', body: 'You send a public token, NIGHT or USDM, to the gateway contract. The amount is public at this point, like any transfer of a public token.' },
  { title: 'Receive the shielded token', body: 'In the same transaction the gateway mints the same amount of its shielded token to your wallet. From here on, who holds it and what it is pledged to is private.' },
  { title: 'Pledge as usual', body: 'The shielded token works like any other funding token: one coin can back several campaigns, and it stays in your wallet until one settles.' },
  { title: 'Cash out', body: 'Whoever ends up with the shielded token, an organiser after payout or a giver after a refund, hands it back to the gateway and receives the same amount of the public token.' },
];

/** What a campaign can be funded in, stated exactly: live, built, or waiting. */
export default function TokensPage() {
  return (
    <Container size="narrow" className="pt-12 sm:pt-20">
      <header className="border-b border-line pb-10">
        <h1 className="text-[clamp(2rem,4vw,2.75rem)] leading-tight font-semibold">Funding tokens</h1>
        <p className="mt-4 max-w-2xl text-md text-ink-2 sm:text-lg sm:leading-8">
          Private pledges need a shielded token. The tokens people hold on Midnight today, NIGHT and the USDM stablecoin, are public. This page says what a campaign can be funded in, and how a public token becomes a private pledge.
        </p>
      </header>

      <section aria-labelledby="tokens" className="mt-12">
        <h2 id="tokens" className="text-lg font-semibold">What a campaign can take</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">
          Each campaign names one funding token when it is registered. The registry contract takes any shielded token, so a new one is a setting, not a new contract.
        </p>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {FUNDING_TOKENS.map((t) => (
            <li key={t.id} className="grid gap-x-8 gap-y-3 py-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
              <div>
                <p className="figure text-md font-semibold text-ink">{t.symbol}</p>
                <p className="mt-1 text-sm text-ink-3">{t.route === 'gateway' ? 'Through the gateway' : 'Taken directly'}</p>
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-ink">{t.name}</h3>
                <p className="mt-1.5 max-w-prose text-base text-ink-2">{t.body}</p>
                <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                  <span className="text-ink-3">{t.statusNote}</span>
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="gateway" className="mt-16">
        <h2 id="gateway" className="text-lg font-semibold">How a public token becomes a private pledge</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">
          Midnight has no built-in way to move a token between its public and shielded sides. The gateway is a small contract that does it one for one. One gateway is deployed per token.
        </p>
        <ol className="mt-6 space-y-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4">
              <span aria-hidden className="figure mt-0.5 text-sm font-semibold text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h3 className="text-base font-semibold text-ink">{s.title}</h3>
                <p className="mt-1 max-w-prose text-base text-ink-2">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="rules" className="mt-16">
        <h2 id="rules" className="text-lg font-semibold">What the gateway can and cannot do</h2>
        <dl className="mt-5 divide-y divide-line border-y border-line">
          {[
            ['Backed one for one', 'The contract records how much of the public token it holds. That figure always equals the shielded tokens in circulation: paying in adds the same amount to both, cashing out removes the same amount from both.'],
            ['Nobody in charge', 'It has two actions, pay in and cash out. There is no owner, no pause, no fee and no way for anyone, including OpenPalm, to take the reserve.'],
            ['Only its own token redeems', 'Cashing out accepts the gateway’s shielded token and nothing else, so a worthless token cannot be exchanged for the reserve.'],
            ['What stays public', 'The amount paid in, the amount cashed out and the address it is cashed out to. Paying in and cashing out the same amount straight away can be linked. The privacy is in what happens between.'],
            ['Not reviewed yet', 'The gateway is new and has not had an outside security review. It is for the test network only.'],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-x-8 gap-y-1.5 py-5 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <dt className="text-base font-semibold text-ink">{k}</dt>
              <dd className="max-w-prose text-base text-ink-2">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-8 text-base text-ink-2">
          The contract is{' '}
          <a href="https://github.com/prajalsharma/openpalm/blob/main/contracts/ShieldGateway.compact" target="_blank" rel="noreferrer" className="font-semibold text-accent-ink">
            <span className="link-u">ShieldGateway.compact</span>
          </a>
          . To check what is on chain today, open{' '}
          <Link href="/verify" className="font-semibold text-accent-ink">
            <span className="link-u">Verify</span>
          </Link>
          .
        </p>
      </section>
    </Container>
  );
}
