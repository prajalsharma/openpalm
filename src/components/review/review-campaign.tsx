'use client';

import { ExternalLink, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ChainTransaction, EvidenceRecord, EvidenceSummaryResult, Milestone } from '@/types/domain';
import type { CampaignOnChainState, TxRef } from '@/lib/chain/types';
import { useChainState } from '@/components/chain/use-chain-state';
import { ChainLoading, ChainUnavailable } from '@/components/chain/campaign-chain';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Status } from '@/components/ui/status';
import { Hash } from '@/components/ui/hash';
import { apiFetch } from '@/lib/ui/api';
import { recordTx } from '@/lib/ui/record-tx';
import { formatBytes, formatDateTime } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';

interface Props {
  campaignId: string;
  address: string;
  slot: 0 | 1 | 2;
  milestones: Milestone[];
  evidence: EvidenceRecord[];
  transactions: ChainTransaction[];
}

export function ReviewCampaign(props: Props) {
  const r = useChainState(props.address);
  if (r.status === 'loading') return <ChainLoading />;
  if (r.status === 'error') return <ChainUnavailable message={r.error.message} onRetry={r.refresh} />;
  const s = r.state;
  const open = s.milestones.filter((m) => m.status === 'EVIDENCE_SUBMITTED');
  const myVotes = s.votes.filter((v) => v.slot === props.slot).sort((a, b) => a.milestone - b.milestone || a.round - b.round);
  const voteTxs = props.transactions.filter((t) => t.circuitName === 'approveMilestone' || t.circuitName === 'rejectMilestone');

  return (
    <div className="space-y-8">
      {open.length ? (
        <>
          <div className="max-w-sm">
            <WalletPanel compact />
          </div>
          {open.map((m) => (
            <MilestoneReview key={m.index} {...props} state={s} index={m.index} onVoted={r.refresh} />
          ))}
        </>
      ) : (
        <p className="text-base text-ink-2">Nothing waiting for your review. You&apos;ll see milestones here once the organizer commits evidence.</p>
      )}

      <div>
        <h4 className="text-sm font-medium text-ink">Your past decisions</h4>
        {myVotes.length ? (
          <ul className="mt-2 divide-y divide-line border-y border-line text-base">
            {myVotes.map((v) => (
              <li key={`${v.milestone}-${v.round}`} className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-ink">
                  Milestone {v.milestone + 1} <span className="text-ink-2">· round {v.round}</span>
                </span>
                <Status tone={v.approve ? 'accent' : 'danger'}>{v.approve ? 'Approved' : 'Rejected'}</Status>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-ink-2">No votes from your seat yet.</p>
        )}
        {voteTxs.length ? (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-ink-2 hover:text-ink">Review transactions on this campaign ({voteTxs.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {voteTxs.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-ink">{t.circuitName === 'approveMilestone' ? 'Approval' : 'Rejection'}{t.milestonePosition !== null ? `, milestone ${t.milestonePosition + 1}` : ''}</span>
                  <Hash value={t.txHash} label="transaction hash" />
                  <span className="text-ink-2">{formatDateTime(t.createdAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </div>
  );
}

function MilestoneReview({
  campaignId,
  address,
  slot,
  milestones,
  evidence,
  state,
  index,
  onVoted,
}: Props & { state: CampaignOnChainState; index: number; onVoted: () => void }) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  const [confirm, setConfirm] = useState<'approve' | 'reject' | null>(null);
  const chain = state.milestones[index]!;
  const m = milestones.find((x) => x.position === index);
  const files = evidence.filter((e) => e.position === index && e.submissionStatus !== 'superseded');
  const current = files.find((e) => e.sha256.toLowerCase() === chain.evidenceHash?.toLowerCase());
  const myVote = state.votes.find((v) => v.milestone === index && v.round === chain.evidenceRound && v.slot === slot);

  async function vote(approve: boolean) {
    setConfirm(null);
    const r = await tx.run(async (onStage) => {
      const a = await adapter();
      return approve ? a.approveMilestone({ address, milestone: index as 0 | 1 | 2 }, onStage) : a.rejectMilestone({ address, milestone: index as 0 | 1 | 2 }, onStage);
    });
    if (r.ok) {
      void recordTx(campaignId, r.value, index);
      onVoted();
    }
  }

  return (
    <section className="rounded-lg border border-line bg-surface p-5" aria-label={`Milestone ${index + 1} review`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-md font-semibold text-ink">
          {index + 1}. {m?.title ?? `Milestone ${index + 1}`}
        </h4>
        <span className="text-sm tabular-nums text-ink-2">
          Round {chain.evidenceRound} · {chain.approvals} of 2 approvals
        </span>
      </div>
      {m?.evidenceRequirements.length ? (
        <div className="mt-3">
          <p className="text-sm font-medium text-ink">Required</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-base text-ink-2">
            {m.evidenceRequirements.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-5 divide-y divide-line border-y border-line">
        {current ? (
          <EvidenceFile record={current} matches />
        ) : (
          <Notice tone="danger" className="my-3" title="No uploaded file matches the hash on chain.">Don&apos;t approve. Ask the organizer to upload the exact file they committed.</Notice>
        )}
        {files.filter((f) => f.id !== current?.id).map((f) => (
          <EvidenceFile key={f.id} record={f} matches={false} />
        ))}
      </div>

      <div className="mt-6 border-t border-line pt-5">
        {myVote ? (
          <p className="text-base text-ink-2">
            You {myVote.approve ? 'approved' : 'rejected'} this round. <Status tone={myVote.approve ? 'accent' : 'danger'}>{myVote.approve ? 'Approved' : 'Rejected'}</Status>
          </p>
        ) : tx.state.phase === 'done' ? (
          <Notice tone="success" role="status">Your vote is on chain.</Notice>
        ) : (
          <>
            {confirm ? (
              <div className="rounded-md bg-sunken p-4" role="group" aria-label="Confirm vote">
                <p className="text-base text-ink">
                  {confirm === 'approve' ? 'Approve' : 'Reject'} milestone {index + 1}? Your vote is final for this round.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant={confirm === 'approve' ? 'primary' : 'danger'} onClick={() => void vote(confirm === 'approve')}>
                    Yes, {confirm}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setConfirm('approve')} disabled={!session || tx.running || !current}>
                  Approve
                </Button>
                <Button variant="danger" onClick={() => setConfirm('reject')} disabled={!session || tx.running}>
                  Reject
                </Button>
              </div>
            )}
            {!session ? <p className="mt-2 text-sm text-ink-2">Connect your wallet to vote. Your reviewer key must be on this device.</p> : null}
          </>
        )}
        {tx.state.phase === 'running' ? <TxProgress className="mt-3" stage={tx.state.stage} /> : null}
        {tx.state.phase === 'failed' ? <div className="mt-3"><ChainErrorNotice error={tx.state.error} network={state.network} /></div> : null}
      </div>
    </section>
  );
}

function EvidenceFile({ record, matches }: { record: EvidenceRecord; matches: boolean }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ busy: boolean; result: EvidenceSummaryResult | null; error: string | null }>({ busy: false, result: null, error: null });

  return (
    <div className={cn('py-3.5', !matches && 'opacity-80')}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="truncate text-base font-medium text-ink">
            {record.fileName} <span className="font-normal text-ink-3">{formatBytes(record.sizeBytes)}</span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
            <Hash value={record.sha256} label="file hash" />
            {matches ? <Status tone="accent">Matches the chain</Status> : <Status tone="muted">Not the committed file</Status>}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={opening}
            onClick={async () => {
              setOpening(true);
              setError(null);
              const r = await apiFetch<{ url: string; expiresIn: number }>(`/api/evidence/${record.id}/url`);
              setOpening(false);
              if (r.ok) window.open(r.data.url, '_blank', 'noopener,noreferrer');
              else setError(r.error.message);
            }}
          >
            <ExternalLink aria-hidden /> Open file
          </Button>
          {matches ? (
            <Button
              size="sm"
              variant="ghost"
              loading={summary.busy}
              onClick={async () => {
                setSummary({ busy: true, result: null, error: null });
                const r = await apiFetch<EvidenceSummaryResult>('/api/ai/evidence-summary', { method: 'POST', json: { evidenceId: record.id } });
                setSummary(r.ok ? { busy: false, result: r.data, error: null } : { busy: false, result: null, error: r.error.message });
              }}
            >
              <Sparkles aria-hidden /> AI summary
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-danger-ink" role="alert">{error}</p> : null}
      {summary.error ? <p className="mt-2 text-sm text-danger-ink" role="alert">{summary.error}</p> : null}
      {summary.result ? <AiSummary result={summary.result} /> : null}
    </div>
  );
}

function AiSummary({ result }: { result: EvidenceSummaryResult }) {
  const tone = { yes: 'accent', partly: 'pending', no: 'danger' } as const;
  return (
    <div className="enter mt-4 rounded-md bg-sunken p-4" aria-live="polite">
      <p className="text-sm font-medium text-pending-ink">
        Advisory AI summary{result.source === 'fallback' ? ' (basic checks only, AI unavailable)' : ''}
      </p>
      <p className="mt-1 text-sm text-ink-2">{result.disclaimer}</p>
      <p className="mt-3 text-base text-ink">{result.summary}</p>
      {result.matchedRequirements.length ? (
        <ul className="mt-3 space-y-1.5 text-sm">
          {result.matchedRequirements.map((m) => (
            <li key={m.requirement} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
              <Status tone={tone[m.addressed]} className="shrink-0">{m.addressed === 'yes' ? 'Addressed' : m.addressed === 'partly' ? 'Partly' : 'Missing'}</Status>
              <span className="text-ink">{m.requirement}{m.note ? <span className="text-ink-2"> · {m.note}</span> : null}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {result.missingDocuments.length ? (
        <p className="mt-3 text-sm text-ink-2"><span className="font-medium text-ink">Possibly missing:</span> {result.missingDocuments.join('; ')}</p>
      ) : null}
      {result.concerns.length ? (
        <p className="mt-2 text-sm text-ink-2"><span className="font-medium text-ink">Worth checking:</span> {result.concerns.join('; ')}</p>
      ) : null}
    </div>
  );
}
