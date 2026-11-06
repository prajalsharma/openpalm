'use client';

import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { Milestone } from '@/types/domain';
import type { CampaignOnChainState, ContributionReceipt, TxRef } from '@/lib/chain/types';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { Button } from '@/components/ui/button';
import { Field, Input, describedBy } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { Hash } from '@/components/ui/hash';
import { BackupKeysButton } from '@/components/keys/backup-keys';
import { PrivacyPoints } from './privacy-explainer';
import { formatAmount, formatTusd, parseTusd, TUSD_SYMBOL, formatDate } from '@/lib/ui/format';
import { remainingFor } from '@/lib/ui/chain-state';
import { recordTx } from '@/lib/ui/record-tx';
import { cn } from '@/lib/ui/cn';

interface Props {
  campaignId: string;
  campaignSlug: string;
  address: string;
  milestones: Milestone[];
  state: CampaignOnChainState;
  onChanged: () => void;
}

export function ContributionPanel({ campaignId, campaignSlug, address, milestones, state, onChanged }: Props) {
  const now = Date.now();
  const deadlinePassed = now >= state.deadline * 1000;

  if (state.status !== 'FUNDING') return <ClosedPanel state={state} />;
  if (state.totalRaised >= state.fundingTarget || deadlinePassed)
    return <FinalizePanel campaignId={campaignId} address={address} state={state} reached={state.totalRaised >= state.fundingTarget} onChanged={onChanged} />;
  return <OpenPanel campaignId={campaignId} campaignSlug={campaignSlug} address={address} milestones={milestones} state={state} onChanged={onChanged} />;
}

function OpenPanel({ campaignId, campaignSlug, address, milestones, state, onChanged }: Props) {
  const ids = useId();
  const { session, adapter } = useWallet();
  const tx = useTx<{ tx: TxRef; receipt: ContributionReceipt }>();
  const sorted = useMemo(() => [...milestones].sort((a, b) => a.position - b.position), [milestones]);
  const firstOpen = state.milestones.find((m) => remainingFor(m) > 0n)?.index ?? 0;
  const [milestone, setMilestone] = useState<0 | 1 | 2>(firstOpen);
  const [amountText, setAmountText] = useState('');
  const [touched, setTouched] = useState(false);

  const remaining = remainingFor(state.milestones[milestone]!);
  const amount = parseTusd(amountText);
  const amountError = !touched
    ? null
    : amount === null || amount <= 0n
      ? `Enter an amount in ${TUSD_SYMBOL}, up to 6 decimal places.`
      : amount > remaining
        ? `This milestone needs only ${formatTusd(remaining)} more.`
        : session && amount > session.tusdBalance
          ? `Your wallet holds ${formatTusd(session.tusdBalance)}.`
          : null;
  const valid = amount !== null && amount > 0n && amount <= remaining;

  if (tx.state.phase === 'done') {
    const { tx: ref, receipt } = tx.state.value;
    return (
      <div className="enter space-y-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden />
          <div>
            <p className="text-md font-semibold text-ink">Contribution confirmed</p>
            <p className="mt-0.5 text-base text-ink-2">
              {formatTusd(receipt.value)} is in escrow for {sorted.find((m) => m.position === receipt.milestone)?.title ?? `milestone ${receipt.milestone + 1}`}.
            </p>
          </div>
        </div>
        <dl className="space-y-1.5 rounded-md bg-sunken px-3.5 py-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-ink-2">Transaction</dt>
            <dd><Hash value={ref.txHash} label="transaction hash" /></dd>
          </div>
          {ref.blockHeight !== null ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-2">Block</dt>
              <dd className="tabular-nums text-ink">{ref.blockHeight.toLocaleString('en-US')}</dd>
            </div>
          ) : null}
        </dl>
        <Notice tone="pending" title="Save your receipt now.">
          It is stored only in this browser and is the only way to refund this gift.
          <div className="mt-3">
            <BackupKeysButton variant="primary" size="sm" />
          </div>
        </Notice>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-base">
          <Link href="/dashboard" className="font-medium text-accent-ink underline-offset-4 hover:underline">Your receipts</Link>
          <Link href={`/verify/${address}`} className="font-medium text-accent-ink underline-offset-4 hover:underline">See it on the ledger</Link>
          <button type="button" className="text-ink-2 underline-offset-4 hover:text-ink hover:underline" onClick={tx.reset}>
            Give again
          </button>
        </div>
      </div>
    );
  }

  async function submit() {
    setTouched(true);
    if (!valid || amount === null) return;
    const r = await tx.run(async (onStage) => (await adapter()).contribute({ address, campaignSlug, milestone, amount }, onStage));
    if (r.ok) {
      void recordTx(campaignId, r.value.tx, milestone);
      onChanged();
    }
  }

  const running = tx.state.phase === 'running';

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <fieldset disabled={running}>
        <legend className="text-sm font-medium text-ink">Choose a milestone</legend>
        <p className="mt-0.5 text-sm text-ink-2">Your gift is held for that milestone and released only when it is approved.</p>
        <div className="mt-3 space-y-2" role="radiogroup">
          {sorted.map((m) => {
            const chain = state.milestones[m.position]!;
            const left = remainingFor(chain);
            const full = left === 0n;
            const checked = milestone === m.position;
            return (
              <label
                key={m.id}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-md border px-3.5 py-3 transition-colors',
                  checked ? 'border-accent bg-accent-soft/60' : 'border-line hover:border-line-strong',
                  full && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name={`${ids}-milestone`}
                  value={m.position}
                  checked={checked}
                  disabled={full}
                  onChange={() => setMilestone(m.position)}
                  className="mt-1 size-4 accent-[var(--accent)]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-ink">
                    {m.position + 1}. {m.title}
                  </span>
                  <span className="block text-sm tabular-nums text-ink-2">
                    {full ? 'Fully funded' : `${formatAmount(left)} ${TUSD_SYMBOL} still needed`}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Field
        id={`${ids}-amount`}
        label="Amount"
        error={amountError}
        aside={
          remaining > 0n ? (
            <button type="button" className="text-sm text-accent-ink underline-offset-4 hover:underline" onClick={() => setAmountText(formatAmount(remaining, { precise: true }).replace(/,/g, ''))} disabled={running}>
              Fill remaining
            </button>
          ) : null
        }
      >
        <div className="relative">
          <Input
            id={`${ids}-amount`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            onBlur={() => amountText && setTouched(true)}
            aria-invalid={amountError ? true : undefined}
            aria-describedby={describedBy(`${ids}-amount`, { error: amountError })}
            className="pr-16 text-md tabular-nums"
            disabled={running}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-2">{TUSD_SYMBOL}</span>
        </div>
      </Field>

      <div className="rounded-md border border-line p-4">
        <p className="mb-3 text-sm font-medium text-ink">Before you confirm</p>
        <PrivacyPoints compact />
      </div>

      <div className="space-y-3">
        <WalletPanel need={amount ?? undefined} compact />
        {running ? <TxProgress stage={tx.state.phase === 'running' ? tx.state.stage : null} /> : null}
        {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={state.network} /> : null}
        {session ? (
          <Button type="submit" size="lg" className="w-full" loading={running} disabled={!session.canPayFees}>
            {running ? 'Contributing…' : valid && amount ? `Contribute ${formatTusd(amount)}` : 'Contribute'}
            {!running ? <ArrowRight aria-hidden /> : null}
          </Button>
        ) : null}
        <p className="text-sm text-ink-2">Funding closes {formatDate(state.deadline * 1000)}. If the target is missed, every contribution can be refunded.</p>
      </div>
    </form>
  );
}

function ClosedPanel({ state }: { state: CampaignOnChainState }) {
  if (state.status === 'FAILED_REFUNDABLE' || state.status === 'CANCELLED')
    return (
      <Notice tone="danger" title={state.status === 'CANCELLED' ? 'This campaign was cancelled.' : 'This campaign missed its target.'}>
        Contributions to milestones that were not approved can be refunded with the receipt saved in your browser.
        <div className="mt-3">
          <Link href="/dashboard" className="font-medium text-accent-ink underline-offset-4 hover:underline">
            Go to your receipts
          </Link>
        </div>
      </Notice>
    );
  if (state.status === 'COMPLETED')
    return <Notice tone="success" title="Completed.">Every milestone was approved and paid out.</Notice>;
  return (
    <Notice tone="success" title="Fully funded.">
      Funding is closed. Money is released milestone by milestone as reviewers approve the evidence.
    </Notice>
  );
}

export function FinalizePanel({
  campaignId,
  address,
  state,
  reached,
  onChanged,
}: {
  campaignId: string;
  address: string;
  state: CampaignOnChainState;
  reached: boolean;
  onChanged: () => void;
}) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  return (
    <div className="space-y-4">
      <Notice tone="pending" title={reached ? 'The target is reached.' : `Funding closed on ${formatDate(state.deadline * 1000)}.`}>
        {reached
          ? 'Anyone can finalize funding so the organizer can start submitting evidence.'
          : 'The target was not reached. Anyone can finalize the campaign to open refunds.'}
      </Notice>
      {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={state.network} /> : null}
      {tx.state.phase === 'done' ? (
        <Notice tone="success" role="status">Funding finalized on chain.</Notice>
      ) : (
        <>
          <WalletPanel compact />
          {session ? (
            <Button
              className="w-full"
              loading={tx.running}
              onClick={async () => {
                const r = await tx.run(async (onStage) => (await adapter()).finalizeFunding(address, onStage));
                if (r.ok) {
                  void recordTx(campaignId, r.value);
                  onChanged();
                }
              }}
            >
              {reached ? 'Finalize funding' : 'Finalize and open refunds'}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
