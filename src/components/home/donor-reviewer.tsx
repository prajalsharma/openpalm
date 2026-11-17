'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, EyeOff, FileText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/ui/cn';

/*
 * One sensitive campaign, two views (MOTION_REFERENCES #10, two-column variant with sage redaction
 * bars for hidden fields). Rows line up across the two views so the difference reads at a glance.
 *   lg+    both views side by side.
 *   < lg   a segmented toggle swaps them: 0.2s crossfade with a 2px blur bridge.
 * Everything here is an illustration: placeholder campaign, placeholder files, demo reviewer names.
 */
const EASE = [0.23, 1, 0.32, 1] as const;
const REVIEWERS = ['Demo reviewer 1', 'Demo reviewer 2', 'Demo reviewer 3'];

export function DonorReviewer() {
  const reduce = useReducedMotion();
  const [kind, setKind] = useState<'donor' | 'reviewer'>('donor');

  return (
    <div>
      <div role="radiogroup" aria-label="Show a view" className="relative inline-grid grid-cols-2 rounded-full bg-sunken p-1 shadow-[inset_0_0_0_1px_var(--line)] lg:hidden">
        {(['donor', 'reviewer'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn('relative h-10 rounded-full px-4 text-sm font-semibold transition-colors duration-200 active:scale-[0.97]', kind === k ? 'text-on-accent' : 'text-ink-2')}
          >
            {kind === k ? <motion.span layoutId="dr-thumb" className="absolute inset-0 rounded-full bg-accent" transition={{ duration: reduce ? 0 : 0.24, ease: EASE }} /> : null}
            <span className="relative">{k === 'donor' ? 'What a donor sees' : 'What a reviewer sees'}</span>
          </button>
        ))}
      </div>

      {/* < lg: one view at a time */}
      <div className="mt-6 grid lg:hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={kind}
            initial={reduce ? false : { opacity: 0, filter: 'blur(2px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)' }}
            exit={reduce ? undefined : { opacity: 0, filter: 'blur(2px)' }}
            transition={{ duration: 0.2, ease: EASE }}
            className="overflow-hidden rounded-xl shadow-[0_0_0_1px_var(--line),var(--shadow)]"
          >
            <View kind={kind} />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* lg+: side by side */}
      <div className="hidden overflow-hidden rounded-xl shadow-[0_0_0_1px_var(--line),var(--shadow)] lg:grid lg:grid-cols-2">
        <View kind="donor" />
        <div className="border-l border-line">
          <View kind="reviewer" />
        </div>
      </div>

      <p className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-ink-3">
        <span>Same campaign. Donors see that it was checked; the three reviewers see what was checked.</span>
        <span className="label !text-[0.6875rem]">Illustration</span>
      </p>
    </div>
  );
}

function View({ kind }: { kind: 'donor' | 'reviewer' }) {
  const reviewer = kind === 'reviewer';
  return (
    <div className={cn('h-full p-5 sm:p-7', reviewer ? 'bg-sunken' : 'bg-surface')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-ink-3">{reviewer ? 'Reviewer view' : 'Public campaign page'}</p>
          <p className="mt-1 text-md font-semibold text-heading sm:text-lg">Relocation fund for one survivor</p>
        </div>
        <span className="rounded-full bg-pending-soft px-2.5 py-1 text-xs font-semibold text-pending-ink">Sensitive</span>
      </div>

      <dl className="mt-6 grid gap-x-6 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
        <Row term="Goal">
          <span className="figure font-semibold text-ink">4,000 tUSD</span>
        </Row>
        <Row term="Who it helps">{reviewer ? <span className="text-ink">Named in the shelter&apos;s referral letter</span> : <Hidden />}</Row>
        <Row term="Where they are">{reviewer ? <span className="text-ink">On the lease, file 2</span> : <Hidden />}</Row>
        <Row term="Evidence">
          {reviewer ? (
            <ul className="space-y-2">
              {['Shelter referral letter', 'Lease agreement', 'Caseworker note'].map((f, i) => (
                <li key={f} className="flex items-center gap-3 rounded-md bg-surface px-3 py-2 shadow-[0_0_0_1px_var(--line)]">
                  <FileText className="size-4 shrink-0 text-accent-ink" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink">{f}</span>
                    <span className="mt-1.5 block space-y-1" aria-hidden>
                      <span className="block h-1.5 w-[88%] rounded-full bg-line-strong" />
                      <span className="block h-1.5 rounded-full bg-line-strong" style={{ width: `${62 - i * 9}%` }} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-ink">3 files, checked by all three reviewers</span>
          )}
        </Row>
        <Row term="Fingerprint">
          <span className="font-mono text-xs text-ink-2">
            sha256 3a7f 0c19 … e42b {reviewer ? <span className="font-sans font-semibold text-verified-ink">· matches file 1</span> : null}
          </span>
        </Row>
        <Row term="Checked by">
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
            {REVIEWERS.map((r) => (
              <li key={r} className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <span className="inline-flex size-4 items-center justify-center rounded-full bg-verified text-surface">
                  <Check className="size-3" strokeWidth={3} aria-hidden />
                </span>
                {r}
              </li>
            ))}
          </ul>
        </Row>
      </dl>

      <p className={cn('mt-6 rounded-lg px-4 py-3 text-sm font-semibold', reviewer ? 'bg-surface text-ink-2 shadow-[0_0_0_1px_var(--line)]' : 'bg-accent-soft text-accent-ink')}>
        {reviewer
          ? 'Reviewers open the files, attest in public, and never post where the person is.'
          : 'Updates confirm milestones, never places, photos or dates. There is no one to follow.'}
      </p>
    </div>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-t border-line pt-3 font-semibold text-ink-3 sm:pb-3">{term}</dt>
      <dd className="pb-3 sm:border-t sm:border-line sm:pt-3">{children}</dd>
    </>
  );
}

function Hidden() {
  return (
    <span className="inline-flex items-center gap-2 text-ink-3">
      <span aria-hidden className="inline-block h-3 w-24 rounded-full bg-sage/60" />
      <EyeOff className="size-3.5" aria-hidden /> Not shown to donors or the public
    </span>
  );
}
