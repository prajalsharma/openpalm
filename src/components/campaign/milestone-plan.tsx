import type { Milestone } from '@/types/domain';
import { formatAmount, TUSD_SYMBOL } from '@/lib/ui/format';
import { DrawRail } from '@/components/motion/draw-rail';

/** Milestones as public accountability, on a rail that draws as you read. Reviewers attest to each; no money is held per milestone. */
export function MilestonePlan({ milestones }: { milestones: Milestone[] }) {
  const sorted = [...milestones].sort((a, b) => a.position - b.position);
  if (!sorted.length) return <p className="text-base text-ink-2">The organiser has not published milestones yet.</p>;
  return (
    <DrawRail>
      <ol>
        {sorted.map((m) => (
          <li key={m.id} className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-5 pb-10 last:pb-2">
            <span
              aria-hidden
              className="relative z-[1] mt-0.5 flex size-[2.125rem] items-center justify-center rounded-full bg-surface text-sm font-semibold text-accent-ink shadow-[inset_0_0_0_1.5px_var(--accent)]"
            >
              {m.position + 1}
            </span>
            <div className="min-w-0 pt-1">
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
              <p className="mt-3 text-sm text-ink-3">
                For <span className="font-semibold text-ink-2">{m.beneficiaryLabel}</span>
              </p>
              {m.evidenceRequirements.length ? (
                <details className="group mt-3 text-sm">
                  <summary className="w-fit cursor-pointer list-none rounded-sm font-semibold text-accent-ink [&::-webkit-details-marker]:hidden">
                    <span className="link-u">Evidence reviewers will check ({m.evidenceRequirements.length})</span>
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
    </DrawRail>
  );
}
