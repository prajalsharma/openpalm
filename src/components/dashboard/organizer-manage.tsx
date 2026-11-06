'use client';

import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import type { EvidenceRecord, Milestone, ReviewerAssignment } from '@/types/domain';
import type { CampaignOnChainState, TxRef } from '@/lib/chain/types';
import { useChainState } from '@/components/chain/use-chain-state';
import { ChainLoading, ChainUnavailable } from '@/components/chain/campaign-chain';
import { useWallet } from '@/components/chain/wallet-provider';
import { useTx } from '@/components/chain/use-tx';
import { TxProgress } from '@/components/chain/tx-progress';
import { ChainErrorNotice } from '@/components/chain/chain-error';
import { WalletPanel } from '@/components/chain/wallet-panel';
import { FundingSummary } from '@/components/campaign/funding-summary';
import { FinalizePanel } from '@/components/campaign/contribution-panel';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Status } from '@/components/ui/status';
import { MILESTONE_STATUS } from '@/lib/ui/labels';
import { apiFetch } from '@/lib/ui/api';
import { recordTx } from '@/lib/ui/record-tx';
import { formatAmount, formatBytes, shortHex, TUSD_SYMBOL } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';

interface Props {
  campaignId: string;
  address: string;
  milestones: Milestone[];
  evidence: EvidenceRecord[];
  reviewers: ReviewerAssignment[];
}

export function OrganizerManage(props: Props) {
  const r = useChainState(props.address);
  const { session } = useWallet();
  const [evidence, setEvidence] = useState(props.evidence);
  if (r.status === 'loading') return <ChainLoading lines={5} />;
  if (r.status === 'error') return <ChainUnavailable message={r.error.message} onRetry={r.refresh} />;
  const s = r.state;
  const finalizable = s.status === 'FUNDING' && (s.totalRaised >= s.fundingTarget || Date.now() >= s.deadline * 1000);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14">
      <div className="min-w-0 space-y-12">
        <section aria-labelledby="ms-h">
          <h2 id="ms-h" className="text-lg font-semibold text-ink">Milestones</h2>
          <p className="mt-1 max-w-prose text-base text-ink-2">Upload the evidence, then commit its fingerprint on chain. Reviewers are notified once it is committed.</p>
          <ol className="mt-6 divide-y divide-line border-y border-line">
            {[...props.milestones]
              .sort((a, b) => a.position - b.position)
              .map((m) => (
                <MilestoneManage
                  key={m.id}
                  campaignId={props.campaignId}
                  address={props.address}
                  milestone={m}
                  state={s}
                  reviewers={props.reviewers}
                  evidence={evidence.filter((e) => e.position === m.position)}
                  onEvidence={(rec) => setEvidence((list) => [rec, ...list.filter((x) => x.id !== rec.id)])}
                  onChain={r.refresh}
                />
              ))}
          </ol>
        </section>
        {s.status === 'IN_PROGRESS' && s.milestones.every((m) => m.status === 'RELEASED') ? (
          <CompleteCampaign campaignId={props.campaignId} address={props.address} state={s} onDone={r.refresh} />
        ) : null}
      </div>
      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start" aria-label="Funding">
        <div className="rounded-lg border border-line bg-surface p-5">
          <FundingSummary state={s} verifyHref={`/verify/${props.address}`} />
        </div>
        {finalizable ? (
          <div className="rounded-lg border border-line bg-surface p-5">
            <FinalizePanel campaignId={props.campaignId} address={props.address} state={s} reached={s.totalRaised >= s.fundingTarget} onChanged={r.refresh} />
          </div>
        ) : null}
        <div className="rounded-lg border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold text-ink">Wallet</h2>
          <WalletPanel compact />
          {!session ? <p className="mt-2 text-sm text-ink-2">Needed to commit evidence. Your organizer key must be on this device.</p> : null}
        </div>
      </aside>
    </div>
  );
}

function MilestoneManage({
  campaignId,
  address,
  milestone,
  state,
  reviewers,
  evidence,
  onEvidence,
  onChain,
}: {
  campaignId: string;
  address: string;
  milestone: Milestone;
  state: CampaignOnChainState;
  reviewers: ReviewerAssignment[];
  evidence: EvidenceRecord[];
  onEvidence: (r: EvidenceRecord) => void;
  onChain: () => void;
}) {
  const { adapter, session } = useWallet();
  const fileRef = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const tx = useTx<TxRef>();
  const [committedNote, setCommittedNote] = useState<string | null>(null);

  const chain = state.milestones[milestone.position]!;
  const st = MILESTONE_STATUS[chain.status];
  const prev = milestone.position > 0 ? state.milestones[milestone.position - 1] : null;
  const prevOk = !prev || prev.status === 'APPROVED' || prev.status === 'RELEASED';
  const fundedPhase = state.status === 'FUNDED' || state.status === 'IN_PROGRESS';
  const canSubmit = fundedPhase && prevOk && (chain.status === 'LOCKED' || chain.status === 'REJECTED');
  const pending = evidence.find((e) => e.submissionStatus === 'uploaded');
  const roundVotes = state.votes.filter((v) => v.milestone === milestone.position && v.round === chain.evidenceRound);

  async function onFile(f: File) {
    if (f.size > 10 * 1024 * 1024) return setUpload({ busy: false, error: 'Files must be 10 MB or smaller.' });
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(f.type)) return setUpload({ busy: false, error: 'Use a PDF, JPEG, PNG or WebP file.' });
    setUpload({ busy: true, error: null });
    const body = new FormData();
    body.set('file', f);
    body.set('position', String(milestone.position));
    const r = await apiFetch<{ evidence: EvidenceRecord }>(`/api/campaigns/${campaignId}/evidence`, { method: 'POST', body });
    if (r.ok) {
      onEvidence(r.data.evidence);
      setUpload({ busy: false, error: null });
    } else setUpload({ busy: false, error: r.error.message });
  }

  async function commit(rec: EvidenceRecord) {
    setCommittedNote(null);
    const res = await tx.run(async (onStage) => (await adapter()).submitEvidence({ address, milestone: milestone.position, sha256: rec.sha256 }, onStage));
    if (!res.ok) return;
    void recordTx(campaignId, res.value, milestone.position);
    const c = await apiFetch<{ evidence: EvidenceRecord }>(`/api/evidence/${rec.id}/committed`, { method: 'POST', json: { txHash: res.value.txHash } });
    if (c.ok) onEvidence(c.data.evidence);
    else setCommittedNote(`Committed on chain. OpenPalm couldn't update its record yet: ${c.error.message}`);
    onChain();
  }

  return (
    <li className="py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-md font-semibold text-ink">
          {milestone.position + 1}. {milestone.title}
        </h3>
        <Status tone={st.tone}>{st.label}</Status>
      </div>
      <p className="mt-1 text-sm tabular-nums text-ink-2">
        {formatAmount(chain.raised)} of {formatAmount(chain.allocation)} {TUSD_SYMBOL} funded · paid to {milestone.beneficiaryLabel}
      </p>

      {chain.status === 'EVIDENCE_SUBMITTED' || chain.status === 'REJECTED' || chain.status === 'APPROVED' ? (
        <div className="mt-4">
          <p className="text-sm text-ink-2">
            Round {chain.evidenceRound}: <span className="tabular-nums text-ink">{chain.approvals} of 2 approvals</span>
            {chain.rejections ? <span className="tabular-nums"> · {chain.rejections} rejection{chain.rejections === 1 ? '' : 's'}</span> : null}
          </p>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {reviewers
              .slice()
              .sort((a, b) => a.slot - b.slot)
              .map((rv) => {
                const v = roundVotes.find((x) => x.slot === rv.slot);
                return (
                  <li key={rv.id} className="flex items-center gap-1.5">
                    <span aria-hidden className={cn('size-2 rounded-full', v ? (v.approve ? 'bg-accent' : 'bg-danger') : 'border border-line-strong')} />
                    {rv.reviewerName} <span className="text-ink-2">{v ? (v.approve ? 'approved' : 'rejected') : 'waiting'}</span>
                  </li>
                );
              })}
          </ul>
        </div>
      ) : null}

      {evidence.length ? (
        <ul className="mt-4 space-y-2">
          {evidence.map((e) => {
            const onChainMatch = chain.evidenceHash?.toLowerCase() === e.sha256.toLowerCase();
            return (
              <li key={e.id} className="flex flex-col gap-2 rounded-md border border-line px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-base text-ink">{e.fileName} <span className="text-sm text-ink-3">{formatBytes(e.sizeBytes)}</span></p>
                  <p className="font-mono text-sm text-ink-2">{shortHex(e.sha256, 10, 6)}</p>
                </div>
                {e.submissionStatus === 'superseded' ? (
                  <Status tone="muted">Replaced</Status>
                ) : onChainMatch ? (
                  <Status tone="accent">Committed on chain</Status>
                ) : canSubmit && e.id === pending?.id ? (
                  <Button size="sm" onClick={() => void commit(e)} loading={tx.running} disabled={!session}>
                    Commit hash on chain
                  </Button>
                ) : (
                  <Status tone="pending">Uploaded</Status>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {tx.state.phase === 'running' ? <TxProgress className="mt-3" stage={tx.state.stage} /> : null}
      {tx.state.phase === 'failed' ? <div className="mt-3"><ChainErrorNotice error={tx.state.error} network={state.network} /></div> : null}
      {committedNote ? <Notice className="mt-3" tone="pending">{committedNote}</Notice> : null}

      {canSubmit ? (
        <div className="mt-4">
          {chain.status === 'REJECTED' ? <p className="mb-2 text-sm text-danger-ink">Reviewers rejected the last evidence. Upload a corrected file to start a new round.</p> : null}
          <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Evidence file for milestone ${milestone.position + 1}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()} loading={upload.busy}>
            <FileUp aria-hidden /> Upload evidence
          </Button>
          <p className="mt-1.5 text-sm text-ink-2">PDF, JPEG, PNG or WebP, up to 10 MB. Needed: {milestone.evidenceRequirements.join('; ')}.</p>
          {upload.error ? <p className="mt-1.5 text-sm text-danger-ink" role="alert">{upload.error}</p> : null}
        </div>
      ) : !fundedPhase && chain.status === 'LOCKED' ? (
        <p className="mt-3 text-sm text-ink-2">Evidence opens once funding is finalized.</p>
      ) : fundedPhase && !prevOk && chain.status === 'LOCKED' ? (
        <p className="mt-3 text-sm text-ink-2">Opens after milestone {milestone.position} is approved.</p>
      ) : null}
    </li>
  );
}

function CompleteCampaign({ campaignId, address, state, onDone }: { campaignId: string; address: string; state: CampaignOnChainState; onDone: () => void }) {
  const { adapter, session } = useWallet();
  const tx = useTx<TxRef>();
  return (
    <section className="rounded-lg border border-line bg-surface p-5">
      <h2 className="text-md font-semibold text-ink">Every milestone is paid out</h2>
      <p className="mt-1 text-base text-ink-2">Mark the campaign complete on chain.</p>
      <div className="mt-4 space-y-3">
        {tx.state.phase === 'running' ? <TxProgress stage={tx.state.stage} /> : null}
        {tx.state.phase === 'failed' ? <ChainErrorNotice error={tx.state.error} network={state.network} /> : null}
        {tx.state.phase === 'done' ? (
          <Notice tone="success" role="status">Campaign completed.</Notice>
        ) : (
          <Button
            disabled={!session}
            loading={tx.running}
            onClick={async () => {
              const r = await tx.run(async (onStage) => (await adapter()).completeCampaign(address, onStage));
              if (r.ok) {
                void recordTx(campaignId, r.value);
                onDone();
              }
            }}
          >
            Complete campaign
          </Button>
        )}
      </div>
    </section>
  );
}
