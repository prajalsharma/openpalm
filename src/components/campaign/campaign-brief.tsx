import type { Campaign, Milestone } from '@/types/domain';
import { briefFor, sourceHost, WITHDRAW_FEE_BPS } from '@/lib/ui/campaign-briefs';
import { CAMPAIGN_RECORDS, CONTRACTS, NETWORK_LABEL, explorer, shortHex } from '@/lib/ui/deployments';
import { formatAmount, formatDate, toBigInt, TUSD_SYMBOL } from '@/lib/ui/format';

const ext = { target: '_blank', rel: 'noreferrer' } as const;

/** Why the campaign exists and what it is meant to show. Sits above the organiser's own story. */
export function CampaignPurpose({ campaign, milestones }: { campaign: Campaign; milestones: Milestone[] }) {
  const b = briefFor(campaign.slug);
  if (!b) return null;
  const terms = [
    { k: 'Target', v: `${formatAmount(campaign.targetAmount)} ${TUSD_SYMBOL}` },
    { k: 'Smallest pledge', v: `1 ${TUSD_SYMBOL}` },
    { k: 'Open until', v: formatDate(campaign.deadline) },
    { k: 'Reported in', v: `${milestones.length} ${milestones.length === 1 ? 'stage' : 'stages'}` },
  ];
  return (
    <section aria-labelledby="purpose" className="lg:mt-12">
      <h2 id="purpose" className="text-lg font-semibold">What this campaign is for</h2>
      <p className="mt-4 max-w-prose text-md text-ink">{b.purpose}</p>
      <p className="mt-3 max-w-prose text-base text-ink-2">{b.outcome}</p>
      <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-line py-5 sm:grid-cols-4">
        {terms.map((t) => (
          <div key={t.k}>
            <dt className="label">{t.k}</dt>
            <dd className="figure mt-1 text-base font-semibold text-ink">{t.v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Reported facts behind the need, with the sources they come from. */
export function CampaignFacts({ campaign }: { campaign: Campaign }) {
  const b = briefFor(campaign.slug);
  const sources = campaign.sourceUrls ?? [];
  if (!b && !sources.length) return null;
  return (
    <div className="mt-8">
      {b ? (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            {b.facts.map((f) => (
              <div key={f.label} className="border-t border-line-strong pt-3">
                <dd className="figure text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] text-ink">{f.value}</dd>
                <dt className="mt-1 text-sm text-ink-2">{f.label}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-4 max-w-prose text-sm text-ink-3">{b.factsAsOf}</p>
        </>
      ) : null}
      {sources.length ? (
        <p className="mt-3 text-sm text-ink-2">
          <span className="font-semibold text-ink">{sources.length === 1 ? 'Source' : 'Sources'}: </span>
          {sources.map((u, i) => (
            <span key={u}>
              {i ? ', ' : ''}
              <a href={u} {...ext} className="font-semibold text-accent-ink">
                <span className="link-u">{sourceHost(u)}</span>
              </a>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** What the campaign is meant to show about giving this way, and what a giver does, step by step. */
export function CampaignHow({ campaign }: { campaign: Campaign }) {
  const b = briefFor(campaign.slug);
  if (!b) return null;
  return (
    <>
      <section aria-labelledby="why-here" className="reveal mt-16">
        <h2 id="why-here" className="text-lg font-semibold">Why it is run this way</h2>
        <div className="mt-5 divide-y divide-line border-y border-line">
          {b.shows.map((s) => (
            <div key={s.title} className="grid gap-x-8 gap-y-1.5 py-5 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <h3 className="text-base font-semibold text-ink">{s.title}</h3>
              <p className="max-w-prose text-base text-ink-2">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="giving" className="reveal mt-16">
        <h2 id="giving" className="text-lg font-semibold">What happens when you pledge</h2>
        <ol className="mt-5 space-y-4">
          {b.forAGiver.map((step, i) => (
            <li key={step} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4">
              <span aria-hidden className="figure mt-0.5 text-sm font-semibold text-accent-ink">{String(i + 1).padStart(2, '0')}</span>
              <p className="max-w-prose text-base text-ink-2">{step}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** The campaign's confirmed transactions on the registry, and a plain statement of what is and is not real. */
export function CampaignRecordSection({ campaign }: { campaign: Campaign }) {
  const rec = CAMPAIGN_RECORDS[campaign.slug];
  if (!rec) return null;
  const registry = CONTRACTS.find((c) => c.id === 'registry')!;
  const rows = [
    { what: 'Campaign registered', who: 'Terms fixed on the registry', tx: rec.registerTx, block: rec.registerBlock },
    ...rec.approvals.map((a) => ({ what: 'Campaign approved', who: a.reviewer, tx: a.tx, block: a.block })),
    ...(rec.settlements ?? []).map((x) => ({ what: `Settled ${x.amount}`, who: 'Pledges moved to the campaign vault', tx: x.tx, block: x.block })),
  ];
  return (
    <section aria-labelledby="record" className="reveal mt-16">
      <h2 id="record" className="text-lg font-semibold">On-chain record</h2>
      <p className="mt-2 max-w-prose text-base text-ink-2">
        This campaign is registered on the{' '}
        <a href={explorer.contract(registry.address)} {...ext} className="font-semibold text-accent-ink">
          <span className="link-u">OpenPalm registry</span>
        </a>{' '}
        on Midnight&apos;s {NETWORK_LABEL}. Two of its three reviewers have approved it, which is the number needed.
      </p>
      <ul className="mt-5 divide-y divide-line border-y border-line">
        {rows.map((r) => (
          <li key={r.tx} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3.5 text-sm">
            <span>
              <span className="font-semibold text-ink">{r.what}</span>
              <span className="text-ink-3"> · {r.who}</span>
            </span>
            <span className="figure text-ink-2">
              <a href={explorer.tx(r.tx)} {...ext} className="font-semibold text-accent-ink">
                <span className="link-u">{shortHex(r.tx)}</span>
              </a>
              <span className="text-ink-3"> · block {r.block.toLocaleString('en-US')}</span>
            </span>
          </li>
        ))}
      </ul>
      {rec.settlements?.length ? <p className="mt-4 max-w-prose text-sm text-ink-2">{rec.settlements[0]!.note}</p> : null}
      <div className="mt-6 grid gap-x-10 gap-y-5 sm:grid-cols-2">
        <div>
          <h3 className="label">Real</h3>
          <p className="mt-2 text-base text-ink-2">The registry contract, this campaign&apos;s terms on it, and every transaction listed above. Anyone can read them.</p>
        </div>
        <div>
          <h3 className="label">Not real</h3>
          <p className="mt-2 text-base text-ink-2">The appeal, the organiser and the reviewers are test accounts. tUSD has no value and no money reaches anyone.</p>
        </div>
      </div>
    </section>
  );
}

/** When the campaign ends, where the money is at each point, and how the organiser receives it. Mirrors the registry contract's rules. */
export function CampaignLifecycle({ campaign, milestones }: { campaign: Campaign; milestones: Milestone[] }) {
  if (!briefFor(campaign.slug)) return null;
  const target = toBigInt(campaign.targetAmount);
  const fee = (target * WITHDRAW_FEE_BPS) / 10000n;
  const amt = (v: bigint) => `${formatAmount(v, { precise: true })} ${TUSD_SYMBOL}`;
  const end = new Date(campaign.deadline);
  const endLabel = `${formatDate(campaign.deadline)}, ${end.toISOString().slice(11, 16)} UTC`;
  const stages = milestones.length;

  const endings = [
    {
      title: `It reaches ${amt(target)}`,
      body: `The moment settled pledges equal the target, the registry locks the campaign. No further pledges are accepted, refunds close, and the organiser can withdraw. The registry will not accept more than the target.`,
    },
    {
      title: `${endLabel} arrives first`,
      body: 'Settlement stops at the deadline and anyone can mark the campaign expired. Pledges that were never settled are still in their givers\u2019 wallets, so there is nothing to claim. Givers whose pledges were already settled hand back their receipt and are refunded in full, with no time limit.',
    },
    {
      title: 'OpenPalm pauses it',
      body: 'OpenPalm can pause a campaign while it is checked. Settlement and payout stop until it is resumed. Refunds stay open the whole time, and OpenPalm cannot move the funds.',
    },
  ];

  const path = [
    { where: 'In your wallet', when: 'After you pledge', body: 'Nothing has moved. You can cancel by spending the tokens elsewhere.' },
    {
      where: 'In the campaign vault',
      when: 'After your pledge is settled',
      body: 'The tokens sit in a vault inside the registry contract, kept apart from every other campaign. Neither the organiser nor OpenPalm can take them out while the target is unmet. You hold a private receipt and can return it for a full refund.',
    },
    {
      where: 'With the organiser',
      when: 'After the target is reached',
      body: `The organiser withdraws the whole vault in one public transaction, to a wallet they name. A 1% platform fee is kept back at that moment: of ${amt(target)}, the organiser receives ${amt(target - fee)} and the fee is ${amt(fee)}. Both figures are recorded on the registry.`,
    },
    {
      where: 'Accounted for in public',
      when: 'After the payout',
      body: `The organiser reports on ${stages === 1 ? 'the work' : `each of the ${stages} stages`} with evidence. Two of the three reviewers must approve a stage, and each decision is public. The money is not held back stage by stage: the reviews are a public record of whether the work was done, not a lock on the funds.`,
    },
  ];

  return (
    <>
      <section aria-labelledby="ends" className="reveal mt-16">
        <h2 id="ends" className="text-lg font-semibold">When this campaign ends</h2>
        <p className="mt-2 max-w-prose text-base text-ink-2">Whichever of these happens first.</p>
        <div className="mt-5 divide-y divide-line border-y border-line">
          {endings.map((e) => (
            <div key={e.title} className="grid gap-x-8 gap-y-1.5 py-5 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <h3 className="text-base font-semibold text-ink">{e.title}</h3>
              <p className="max-w-prose text-base text-ink-2">{e.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="money" className="reveal mt-16">
        <h2 id="money" className="text-lg font-semibold">How the money reaches the organiser</h2>
        <ol className="mt-5">
          {path.map((s, i) => (
            <li key={s.where} className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4 pb-7 last:pb-0">
              {i < path.length - 1 ? <span aria-hidden className="absolute top-6 bottom-0 left-[0.4375rem] w-px bg-line-strong" /> : null}
              <span aria-hidden className="relative mt-1.5 size-[0.9375rem] rounded-full bg-surface shadow-[inset_0_0_0_1.5px_var(--accent)]" />
              <div>
                <p className="label">{s.when}</p>
                <h3 className="mt-1 text-base font-semibold text-ink">{s.where}</h3>
                <p className="mt-1.5 max-w-prose text-base text-ink-2">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
