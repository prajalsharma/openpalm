import { Check } from 'lucide-react';
import { contourRings } from '@/components/campaign/region-cover';
import { cn } from '@/lib/ui/cn';

/*
 * Signature visual: one coin, three pledges, one settles, two end on their own.
 * Pure SVG + CSS (styles in src/styles/flow.css). Two modes:
 *
 *   play (hero)   one shot, 2.4s, then rests on the outcome. Replay restarts it (see FlowReplay).
 *      0.00s  coin arrives, a ring goes out from it
 *      0.20s  three pledge lines draw to three causes, 0.15s apart (the same funds, offered three times)
 *      1.60s  the footbridge fills, its line goes solid, a check draws: "Settled"
 *      1.75s  the other two lines retract: "Ended on its own · funds stayed with the giver"
 *      2.10s  "Total read from the chain"
 *
 *   stage 1-4 (How a pledge works)   the same scene held at one step, with transitions between steps.
 *
 * Depth layers shift by small, different amounts when a parent sets --tx/--ty (-1..1); see HeroParallax.
 * Base styles are the END state, so reduced motion shows the outcome without movement.
 * Illustration only: no real campaign figures. The money never moves until settlement, so the
 * ended pledges never say "returned".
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

const BACKDROP = contourRings('openpalm-hero-trishuli', 9);

export type FlowStage = 1 | 2 | 3 | 4;

export function PledgeFlow({ className, stage, caption = true, captionExtra }: { className?: string; stage?: FlowStage; caption?: boolean; captionExtra?: React.ReactNode }) {
  return (
    <figure className={className}>
      <div className="flow-shell">
        <div
          className="flow"
          data-mode={stage ? 'stage' : 'play'}
          data-stage={stage}
          role="img"
          aria-label="Illustration: one giver pledges the same funds to a footbridge in Nepal, a flood shelter in Bhutan and clean water in Indonesia. The footbridge reaches its target and settles. The other two pledges end on their own, and the money never left the giver's wallet until then."
        >
          <div className="flow-layer" style={{ ['--d' as string]: -0.6 }} aria-hidden>
            <svg className="flow-contours" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice">
              <g fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke">
                {BACKDROP.rings.map((d, i) => (
                  <path key={i} d={d} opacity={i % 3 === 2 ? 0.55 : 0.28} />
                ))}
              </g>
            </svg>
          </div>

          <div className="flow-layer" style={{ ['--d' as string]: 0.35 }} aria-hidden>
            <svg className="flow-lines" viewBox="0 0 700 500" preserveAspectRatio="none">
              {LINES.map((l) => (
                <g key={l.id} className={`flow-line flow-line-${l.id}`}>
                  <path d={l.d} className="flow-path-ghost" vectorEffect="non-scaling-stroke" pathLength={100} />
                  <path d={l.d} className="flow-path-pledge" vectorEffect="non-scaling-stroke" pathLength={100} />
                  {l.id === 'a' ? <path d={l.d} className="flow-path-solid" vectorEffect="non-scaling-stroke" pathLength={100} /> : null}
                </g>
              ))}
            </svg>
          </div>

          <div className="flow-layer" style={{ ['--d' as string]: 0.8 }} aria-hidden>
            <div className="flow-coin">
              <span className="flow-coin-ring" />
              <span className="flow-coin-disc">
                <span className="figure text-[clamp(0.85rem,2.6cqi,1.15rem)] leading-none font-semibold">100</span>
                <span className="text-[clamp(0.55rem,1.6cqi,0.7rem)] leading-none font-semibold opacity-75">tUSD</span>
              </span>
              <span className="flow-coin-label">One giver</span>
              <span className="flow-coin-note">Still in the wallet</span>
            </div>
          </div>

          <div className="flow-layer" style={{ ['--d' as string]: 1.25 }} aria-hidden>
            {CAUSES.map((c) => (
              <div key={c.id} className={`flow-card flow-card-${c.id}`}>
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
                      <span className="flow-state flow-state-live figure">62% funded</span>
                      <span className="flow-state flow-state-done text-verified-ink">
                        <Check className="flow-check" aria-hidden strokeWidth={3} /> Settled
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="flow-state flow-state-live">Pledged</span>
                      <span className="flow-state flow-state-done text-ink-3">
                        Ended on its own<span className="flow-state-sub">Funds stayed with the giver</span>
                      </span>
                    </>
                  )}
                </div>
              </div>
            ))}
            <div className="flow-proof">
              <Check className="size-[1.1em]" aria-hidden strokeWidth={3} />
              Total read from the chain
            </div>
          </div>
        </div>
      </div>
      {caption ? (
        <figcaption className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-ink-3">
          <span className="max-w-md">The same funds back three causes. The first to be funded settles; the others end on their own and the funds stay with the giver.</span>
          <span className="flex items-center gap-3">
            {captionExtra}
            <span className={cn('label !text-[0.6875rem]')}>Illustration</span>
          </span>
        </figcaption>
      ) : (
        <figcaption className="sr-only">Illustration</figcaption>
      )}
    </figure>
  );
}
