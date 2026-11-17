import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/ui/cn';

const COLS = [
  {
    key: 'public',
    Icon: Eye,
    title: 'Public',
    lead: 'Anyone, no account needed',
    items: ['Organiser and reviewers, by name', 'The plan, budget and milestones', 'Pledge amounts and every settled total', 'Reviewer attestations and evidence fingerprints'],
  },
  {
    key: 'reviewers',
    Icon: ShieldCheck,
    title: 'Reviewers only',
    lead: 'The three named reviewers',
    items: ['Evidence files: invoices, reports, photos', 'Beneficiary details, when the organiser marks them sensitive'],
  },
  {
    key: 'nobody',
    Icon: EyeOff,
    title: 'Nobody',
    lead: 'Not us, not the organiser',
    items: ['Who gave. No donor list exists to leak or hand over', 'Which pledges are yours. Receipts stay on your device'],
  },
] as const;

/** Selective disclosure in one glance. Accurate to docs/PRIVACY_BOUNDARY and USE_CASE_AUDIT. */
export function WhoSeesWhat({ variant = 'home', className }: { variant?: 'home' | 'campaign'; className?: string }) {
  return (
    <div className={cn('reveal-stagger grid overflow-hidden rounded-xl border border-line bg-surface', variant === 'home' ? 'md:grid-cols-[1.25fr_1fr_1fr]' : 'grid-cols-1', className)}>
      {COLS.map(({ key, Icon, title, lead, items }, i) => (
        <section
          key={key}
          aria-label={title}
          className={cn(
            'p-6',
            variant === 'home' && 'sm:p-8',
            key === 'nobody' ? 'brand-panel' : '',
            i > 0 && key !== 'nobody' ? (variant === 'home' ? 'border-t border-line md:border-t-0 md:border-l' : 'border-t border-line') : '',
            variant === 'campaign' && 'sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-6',
          )}
        >
          <div className="flex items-center gap-2.5">
            <span className={cn('inline-flex size-8 items-center justify-center rounded-full', key === 'nobody' ? 'bg-on-brand-surface/10 text-sage' : 'bg-accent-soft text-accent-ink')}>
              <Icon className="size-4" aria-hidden />
            </span>
            <h3 className={cn('text-md font-semibold', key === 'nobody' && 'text-on-brand-surface')}>{title}</h3>
          </div>
          <p className={cn('mt-2 text-sm', key === 'nobody' ? 'text-sage' : 'text-ink-3', variant === 'campaign' && 'sm:col-start-1 sm:row-start-2')}>{lead}</p>
          <ul className={cn('mt-4 space-y-2.5 text-sm leading-6', key === 'nobody' ? 'text-on-brand-surface/85' : 'text-ink-2', variant === 'campaign' && 'sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0')}>
            {items.map((t) => (
              <li key={t} className="flex gap-2.5">
                <span aria-hidden className={cn('mt-2.5 h-px w-3 shrink-0', key === 'nobody' ? 'bg-sage' : 'bg-accent')} />
                {t}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
