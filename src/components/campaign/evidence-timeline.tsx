import { FileText, ImageIcon } from 'lucide-react';
import type { EvidenceRecord, Milestone } from '@/types/domain';
import type { CampaignOnChainState } from '@/lib/chain/types';
import { Status } from '@/components/ui/status';
import { formatBytes, formatDate, shortHex } from '@/lib/ui/format';
import { EmptyState } from '@/components/ui/empty';

/**
 * Evidence files (metadata only). "Committed on chain" is shown only when the
 * file's sha256 equals the hash the contract holds for that milestone.
 */
export function EvidenceTimeline({
  evidence,
  milestones,
  state,
  chainRead = true,
}: {
  evidence: EvidenceRecord[];
  milestones: Milestone[];
  state: CampaignOnChainState | null;
  /** False when there is no contract read to compare against (registry campaigns): fall back to the recorded commit tx. */
  chainRead?: boolean;
}) {
  if (!evidence.length)
    return (
      <EmptyState title="No evidence yet">
        The organiser posts receipts, invoices or reports here when a milestone is ready for review.
      </EmptyState>
    );
  const sorted = [...evidence].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <ol className="relative space-y-6 border-l border-line pl-6">
      {sorted.map((e) => {
        const title = milestones.find((m) => m.position === e.position)?.title ?? `Milestone ${e.position + 1}`;
        const onChain = state?.milestones[e.position]?.evidenceHash ?? null;
        const matches = onChain !== null && onChain.toLowerCase() === e.sha256.toLowerCase();
        const Icon = e.mimeType === 'application/pdf' ? FileText : ImageIcon;
        return (
          <li key={e.id} className="relative">
            <span aria-hidden className="absolute -left-[1.85rem] top-1.5 flex size-3 items-center justify-center rounded-full border-2 border-accent bg-bg" />
            <p className="text-sm text-ink-2">
              <time dateTime={e.createdAt}>{formatDate(e.createdAt)}</time> · {title}
            </p>
            <p className="mt-1 flex items-center gap-2 text-base font-medium text-ink">
              <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
              <span className="truncate">{e.fileName}</span>
              <span className="shrink-0 font-normal text-ink-3">{formatBytes(e.sizeBytes)}</span>
            </p>
            <p className="mt-1 text-sm text-ink-2">
              SHA-256 <code className="font-mono text-ink">{shortHex(e.sha256, 10, 6)}</code>
            </p>
            <div className="mt-2">
              {e.submissionStatus === 'superseded' ? (
                <Status tone="muted">Replaced by newer evidence</Status>
              ) : !chainRead ? (
                e.commitTxHash ? <Status tone="verified">Commit transaction recorded</Status> : <Status tone="pending">Not committed on chain yet</Status>
              ) : state === null ? (
                <Status tone="muted">Checking the chain…</Status>
              ) : matches ? (
                <Status tone="verified">Hash matches the chain</Status>
              ) : (
                <Status tone="pending">Uploaded, not committed on chain</Status>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
