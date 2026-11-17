import { Check } from 'lucide-react';

/*
 * Signature hero visual: one coin, three pledges, one settles, two end on their own.
 * Pure SVG + CSS (styles in globals.css under "Hero pledge flow"). One 12s loop:
 *
 *      0.0s  coin appears
 *      0.5s  three faint pledge lines draw out to three causes
 *      1.9s  a pulse travels each line (the same funds, offered three times)
 *      3.6s  footbridge bar fills, 62% counts up to 100%
 *      6.0s  its line turns solid, check mark, "Settled"
 *      6.7s  the other two lines fade, "Ended on its own"
 *   8.4-11s  hold, then a calm reset
 *
 * Base styles are the END state, so reduced motion shows the outcome without movement.
 * Hover pauses the loop. Illustration only: no real campaign figures.
 */
const LINES = [
  { id: 'a', d: 'M150 250 C 262 250, 282 95, 376 95' },
  { id: 'b', d: 'M150 250 C 262 250, 282 250, 376 250' },
  { id: 'c', d: 'M150 250 C 262 250, 282 405, 376 405' },
];

const CAUSES = [
  { id: 'a', title: 'Footbridge', place: 'Nepal', settles: true },
  { id: 'b', title: 'Flood shelter', place: 'Bhutan', settles: false },
  { id: 'c', title: 'Clean water', place: 'Indonesia', settles: false },
];

export function PledgeFlow({ className }: { className?: string }) {
  return (
    <figure className={className}>
      <div className="flow" role="img" aria-label="Illustration: one giver pledges the same funds to a footbridge in Nepal, a flood shelter in Bhutan and clean water in Indonesia. The footbridge reaches its target and settles. The other two pledges end on their own, and the money never left the giver's wallet until then.">
        <svg className="flow-lines" viewBox="0 0 700 500" preserveAspectRatio="none" aria-hidden>
          {LINES.map((l) => (
            <g key={l.id} className={`flow-line flow-line-${l.id}`}>
              <path d={l.d} className="flow-path-faint" vectorEffect="non-scaling-stroke" pathLength={100} />
              <path d={l.d} className="flow-path-pulse" vectorEffect="non-scaling-stroke" pathLength={100} />
              {l.id === 'a' ? <path d={l.d} className="flow-path-solid" vectorEffect="non-scaling-stroke" pathLength={100} /> : null}
            </g>
          ))}
        </svg>

        <div className="flow-coin" aria-hidden>
          <span className="flow-coin-disc">
            <span className="figure text-[clamp(0.85rem,2.6cqi,1.15rem)] leading-none font-semibold">100</span>
            <span className="text-[clamp(0.55rem,1.6cqi,0.7rem)] leading-none font-semibold opacity-75">tUSD</span>
          </span>
          <span className="flow-coin-label">One giver</span>
        </div>

        {CAUSES.map((c) => (
          <div key={c.id} className={`flow-card flow-card-${c.id}`} aria-hidden>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold text-heading">{c.title}</span>
              <span className="shrink-0 text-ink-3">{c.place}</span>
            </div>
            <div className="flow-track">
              <span className={`flow-fill flow-fill-${c.id}`} />
            </div>
            <div className="flow-status">
              {c.settles ? (
                <>
                  <span className="flow-state flow-state-live figure">
                    <span className="flow-pct" />
                  </span>
                  <span className="flow-state flow-state-done text-verified-ink">
                    <Check className="flow-check" aria-hidden strokeWidth={3} /> Settled
                  </span>
                </>
              ) : (
                <>
                  <span className="flow-state flow-state-live">Pledged</span>
                  <span className="flow-state flow-state-done text-ink-3">Ended on its own</span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <figcaption className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-ink-3">
        <span>The same funds back three causes. The first to be funded settles; the others end on their own.</span>
        <span className="label !text-[0.6875rem]">Illustration</span>
      </figcaption>
    </figure>
  );
}
