'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Hex } from '@/lib/chain/types';
import type { CampaignTerms, PledgeReceipt } from '@/types/offers';
import { useWallet } from '@/components/chain/wallet-provider';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button } from '@/components/ui/button';
import { Field, Input, describedBy } from '@/components/ui/field';
import NumberFlow from '@number-flow/react';
import { motion, useReducedMotion } from 'motion/react';
import { DrawCheck } from '@/components/motion/draw-check';
import { FLOW_TIMING } from '@/components/motion/stat-flow';
import { Notice } from '@/components/ui/notice';
import { Hash } from '@/components/ui/hash';
import { BackupKeysButton } from '@/components/keys/backup-keys';
import { formatAmount, formatTusd, parseTusd, TUSD_SYMBOL } from '@/lib/ui/format';
import { adapterLoadError } from '@/lib/ui/chain';
import { allocationFor, fundingFor, offers, siblingPledges, supportsOffers, NOT_AVAILABLE } from '@/lib/ui/offers';
import { cn } from '@/lib/ui/cn';
import type { ChainError } from '@/lib/chain/types';

const QUICK = ['25', '50', '100', '250'];

export const PLEDGE_PROMISE = 'Your money stays in your wallet until this campaign is funded. Spend it elsewhere and this pledge ends on its own.';

interface Props {
  campaign: { id: string; chainCampaignId: Hex; slug: string; title: string };
  /** Immutable on-chain terms. Null until they can be read: pledging stays closed rather than guessing a price. */
  terms: CampaignTerms | null;
}

type Phase =
  | { k: 'idle' }
  | { k: 'building' }
  | { k: 'publishing' }
  | { k: 'done'; offerId: Hex; receipt: PledgeReceipt; siblings: number }
  | { k: 'failed'; error: ChainError };

/** Pledge = a signed Offer File (give tUSD, want this campaign's allocation). Nothing leaves the wallet now. */
export function PledgePanel({ campaign, terms }: Props) {
  const ids = useId();
  const reduce = useReducedMotion();
  const { session, adapter } = useWallet();
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  // Existing pledges from this device to this campaign whose funds also back other campaigns.
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void (async () => {
      try {
        const r = await offers.listPledgeReceipts(await adapter());
        if (cancelled || !r.ok) return;
        const mine = r.value.filter((x) => x.campaignId === campaign.chainCampaignId);
        const others = new Set(mine.flatMap((m) => siblingPledges(m, r.value).map((x) => x.campaignId)));
        setOverlap(others.size);
      } catch {
        /* receipts unavailable: show nothing rather than a guess */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, adapter, campaign.chainCampaignId]);

  const raw = parseTusd(text);
  // Round down to an amount that buys whole allocation units, so nothing is left over.
  const units = raw !== null && terms ? allocationFor(raw, terms) : null;
  const amount = units !== null && terms ? fundingFor(units, terms) : raw;
  const min = terms?.minPledge ?? 0n;
  const max = terms?.maxPledge ?? 0n;

  const error = !touched
    ? null
    : raw === null || raw <= 0n
      ? `Enter an amount in ${TUSD_SYMBOL}, up to 6 decimal places.`
      : terms && units === 0n
        ? 'This amount is too small for one allocation unit.'
        : terms && min > 0n && (amount ?? 0n) < min
          ? `The smallest pledge is ${formatTusd(min)}.`
          : terms && max > 0n && (amount ?? 0n) > max
            ? `The largest pledge is ${formatTusd(max)}.`
            : session && (amount ?? 0n) > session.tusdBalance
              ? `Your wallet holds ${formatTusd(session.tusdBalance)}.`
              : null;
  const valid = Boolean(terms) && amount !== null && amount > 0n && (units ?? 0n) > 0n && !error;
  const busy = phase.k === 'building' || phase.k === 'publishing';

  async function submit() {
    setTouched(true);
    if (!terms || !valid || amount === null || units === null) return;
    setPhase({ k: 'building' });
    try {
      const a = await adapter();
      if (!supportsOffers(a, 'buildPledgeOffer', 'publishOffer')) return setPhase({ k: 'failed', error: NOT_AVAILABLE });
      const built = await offers.buildPledgeOffer(a, { terms, giveAmount: amount, wantAmount: units, campaignSlug: campaign.slug });
      if (!built.ok) return setPhase({ k: 'failed', error: built.error });
      setPhase({ k: 'publishing' });
      const pub = await offers.publishOffer(a, built.value.bech32);
      if (!pub.ok) return setPhase({ k: 'failed', error: pub.error });
      const all = await offers.listPledgeReceipts(a);
      const siblings = all.ok ? new Set(siblingPledges(built.value.receipt, all.value).map((r) => r.campaignId)).size : 0;
      setPhase({ k: 'done', offerId: pub.value.offerId, receipt: built.value.receipt, siblings });
    } catch (e) {
      setPhase({ k: 'failed', error: adapterLoadError(e) });
    }
  }

  if (phase.k === 'done')
    return (
      <div className="enter space-y-5" role="status">
        <div className="flex items-start gap-3">
          <DrawCheck size={28} className="mt-0.5" />
          <div>
            <p className="text-md font-semibold text-heading">Pledge signed and published</p>
            <p className="mt-1 text-sm text-ink-2">
              <span className="figure font-semibold text-ink">{formatTusd(phase.receipt.give.amount)}</span> is still in your wallet. It moves only if this campaign settles.
            </p>
          </div>
        </div>
        {phase.siblings > 0 ? (
          <p className="rounded-md bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-ink">
            Also pledged to {phase.siblings} other campaign{phase.siblings === 1 ? '' : 's'} with the same funds.
          </p>
        ) : null}
        <dl className="rounded-md bg-sunken px-4 py-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-ink-2">Pledge ID</dt>
            <dd><Hash value={phase.offerId} label="pledge ID" /></dd>
          </div>
        </dl>
        <Notice tone="pending" title="Back up your receipt.">
          It is saved only in this browser. You need it to cancel or follow this pledge from another device.
          <div className="mt-3">
            <BackupKeysButton size="sm" />
          </div>
        </Notice>
        <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/my-pledges" className="rounded-sm text-accent-ink underline-offset-4 hover:underline">My pledges</Link>
          <Link href={`/verify/${phase.offerId}`} className="rounded-sm text-accent-ink underline-offset-4 hover:underline">Verify this pledge</Link>
          <button type="button" className="rounded-sm text-ink-3 underline-offset-4 hover:text-ink hover:underline" onClick={() => { setPhase({ k: 'idle' }); setText(''); setTouched(false); }}>
            Pledge again
          </button>
        </p>
      </div>
    );

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div>
        <p className="label">Your pledge</p>
        <p className="mt-2 flex items-baseline gap-2">
          {/* One roll per edit (NumberFlow), never a scrubbed figure. Screen readers get the exact text. */}
          <span className={cn('figure text-[2.75rem] leading-none font-semibold transition-colors duration-200', amount && amount > 0n ? 'text-heading' : 'text-ink-3')}>
            <span aria-hidden>
              <NumberFlow
                value={amount && amount > 0n ? Number(amount) / 1_000_000 : 0}
                format={{ maximumFractionDigits: 6 }}
                locales="en-US"
                transformTiming={FLOW_TIMING.transform}
                spinTiming={FLOW_TIMING.spin}
                opacityTiming={FLOW_TIMING.opacity}
                respectMotionPreference
              />
            </span>
            <span className="sr-only">{amount && amount > 0n ? formatAmount(amount) : '0'}</span>
          </span>
          <span className="text-base font-medium text-ink-2">{TUSD_SYMBOL}</span>
        </p>
      </div>

      <fieldset disabled={busy || !terms}>
        <legend className="sr-only">Quick amounts</legend>
        <div className="grid grid-cols-4 gap-2">
          {QUICK.map((q) => {
            const on = text === q;
            return (
              <button
                key={q}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setText(q);
                  setTouched(true);
                }}
                className={cn(
                  'figure relative h-11 rounded-md border text-sm font-semibold transition-[border-color,color,transform] duration-200 active:scale-[0.97] disabled:opacity-50',
                  on ? 'border-accent text-on-accent' : 'border-line-strong text-ink hover:border-accent hover:text-accent-ink',
                )}
              >
                {on ? <motion.span layoutId={`${ids}-quick`} className="absolute inset-0 rounded-[calc(var(--radius-md)-1px)] bg-accent" transition={{ duration: reduce ? 0 : 0.24, ease: [0.23, 1, 0.32, 1] }} /> : null}
                <span className="relative">{q}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <Field id={`${ids}-amount`} label={`Amount in ${TUSD_SYMBOL}`} error={error}>
        <div className="relative">
          <Input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text && setTouched(true)}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(`${ids}-amount`, { error })}
            className="figure pr-16 text-md"
            disabled={busy || !terms}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-medium text-ink-3">{TUSD_SYMBOL}</span>
        </div>
      </Field>

      <dl className="space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">You receive when it settles</dt>
          <dd className="figure text-right font-semibold text-ink">
            {terms ? (units && units > 0n ? `${units.toLocaleString('en-US')} ${terms.allocation.symbol}` : `0 ${terms.allocation.symbol}`) : 'Shown when terms are published'}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">Fee to pledge</dt>
          <dd className="font-semibold text-ink">None</dd>
        </div>
      </dl>

      <p className="text-sm leading-6 text-ink-2">
        <span className="font-semibold text-ink">{PLEDGE_PROMISE}</span> Your name is not attached to the pledge.
      </p>

      {overlap > 0 ? (
        <p className="rounded-md bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-ink">
          Also pledged to {overlap} other campaign{overlap === 1 ? '' : 's'} with the same funds.
        </p>
      ) : null}

      {!terms ? (
        <Notice title="Pledging opens once this campaign's terms are on chain.">
          The price and limits are read from the chain, never typed in, so the form stays closed until they can be read.
        </Notice>
      ) : (
        <div className="space-y-3">
          <WalletPanel need={amount ?? undefined} compact feeFree />
          {busy ? (
            <p role="status" className="text-sm text-ink-2">{phase.k === 'building' ? 'Building and proving your pledge. This can take a minute.' : 'Publishing your pledge to the shared board.'}</p>
          ) : null}
          {phase.k === 'failed' ? <ChainErrorNotice error={phase.error} network={terms.network} /> : null}
          {session ? (
            <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!valid}>
              {busy ? 'Signing…' : valid && amount ? `Sign pledge for ${formatTusd(amount)}` : 'Sign pledge'}
              {!busy ? <ArrowRight aria-hidden /> : null}
            </Button>
          ) : null}
        </div>
      )}
    </form>
  );
}
