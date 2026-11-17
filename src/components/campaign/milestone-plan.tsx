import type { Milestone } from '@/types/domain';
import { formatAmount, TUSD_SYMBOL } from '@/lib/ui/format';

/** Milestones as public accountability. Reviewers attest to each; no money is held per milestone. */
export function MilestonePlan({ milestones }: { milestones: Milestone[] }) {
  const sorted = [...milestones].sort((a, b) => a.position - b.position);
  if (!sorted.length) return <p className="text-base text-ink-2">The organiser has not published milestones yet.</p>;
  return (
    <ol className="border-t border-line">
      {sorted.map((m) => (
        <li key={m.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4 border-b border-line py-6">
          <span aria-hidden className="pt-0.5 text-sm font-semibold text-accent-ink">{String(m.position + 1).padStart(2, '0')}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h3 className="text-md font-semibold">
                <span className="sr-only">Milestone {m.position + 1}: </span>
                {m.title}
              </h3>
              <p className="figure text-sm font-semibold text-ink">
                {formatAmount(m.allocatedAmount)} <span className="font-medium text-ink-3">{TUSD_SYMBOL}</span>
              </p>
            </div>
            <p className="mt-2 max-w-prose text-base text-ink-2">{m.description}</p>
            <p className="mt-3 text-sm text-ink-3">For <span className="font-semibold text-ink-2">{m.beneficiaryLabel}</span></p>
            {m.evidenceRequirements.length ? (
              <details className="group mt-3 text-sm">
                <summary className="w-fit cursor-pointer list-none rounded-sm font-semibold text-accent-ink underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
                  Evidence reviewers will check ({m.evidenceRequirements.length})
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-base text-ink-2">
                  {m.evidenceRequirements.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
