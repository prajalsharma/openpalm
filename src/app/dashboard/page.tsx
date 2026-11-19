import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getRepository } from '@/server/repository';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { PageHeader, SectionHeading } from '@/components/ui/page-header';
import { Status } from '@/components/ui/status';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty';
import { ReceiptsSection } from '@/components/dashboard/receipts';
import { SubmitDraftButton } from '@/components/dashboard/submit-draft';
import { BackupKeysPanel } from '@/components/keys/backup-keys';
import { APP_STATUS } from '@/lib/ui/labels';
import { formatAmount, formatDate, TUSD_SYMBOL } from '@/lib/ui/format';

export const metadata: Metadata = { title: 'Dashboard', robots: { index: false } };

export default async function DashboardPage() {
  const repo = getRepository();
  const profile = repo.configured ? await repo.currentProfile().catch(() => null) : null;
  const organizer = profile && (profile.role === 'organizer' || profile.role === 'admin');
  const campaigns = organizer ? await repo.listMyCampaigns().catch(() => []) : [];

  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader
        title="Dashboard"
        description={profile ? `Signed in as ${profile.displayName}.` : 'Givers need no account. Your pledges are kept in this browser.'}
        actions={
          !profile ? (
            <ButtonLink href="/sign-in?next=/dashboard" variant="secondary">Organiser sign in</ButtonLink>
          ) : (
            <>
              {profile.role === 'reviewer' || profile.role === 'admin' ? (
                <ButtonLink href="/review" variant="secondary">Open reviews</ButtonLink>
              ) : null}
              <ButtonLink href="/dashboard/account" variant="ghost">Account</ButtonLink>
            </>
          )
        }
      />

      <section aria-labelledby="pledges" className="mt-10">
        <Link href="/my-pledges" className="group flex items-center justify-between gap-6 rounded-lg border border-line bg-surface p-6 transition-colors duration-150 hover:border-accent">
          <span>
            <span id="pledges" className="block text-md font-semibold text-heading">My pledges</span>
            <span className="mt-1 block text-sm text-ink-2">Every pledge signed in this browser, with its live status and a way to cancel it.</span>
          </span>
          <ArrowRight className="size-5 shrink-0 text-ink-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-accent-ink" aria-hidden />
        </Link>
      </section>

      {organizer ? (
        <section aria-labelledby="organizing" className="mt-16">
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 id="organizing" className="text-lg font-semibold">Campaigns you organise</h2>
            <ButtonLink href="/create" size="sm">Start a campaign</ButtonLink>
          </div>
          {campaigns.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {campaigns.map((c) => (
                <OrganizerRow key={c.id} c={c} />
              ))}
            </ul>
          ) : (
            <EmptyState title="No campaigns yet" action={<ButtonLink href="/create">Start a campaign</ButtonLink>}>
              Draft one in eight short steps. An admin checks it before it goes live.
            </EmptyState>
          )}
        </section>
      ) : null}

      <section className="mt-16 empty:hidden">
        <ReceiptsSectionWithHeading />
      </section>

      <BackupKeysPanel className="mt-16" />
    </Container>
  );
}

function ReceiptsSectionWithHeading() {
  return (
    <ReceiptsSection
      hideWhenEmpty
      heading={<SectionHeading id="receipts" description="Gifts made from this browser to campaigns created before pledges.">Earlier gifts</SectionHeading>}
    />
  );
}

function OrganizerRow({ c }: { c: Campaign }) {
  const s = APP_STATUS[c.appStatus];
  let action: React.ReactNode = null;
  if (c.appStatus === 'draft') action = <SubmitDraftButton campaignId={c.id} />;
  else if (c.appStatus === 'changes_requested') action = <ButtonLink href="/create" size="sm" variant="secondary">Edit draft</ButtonLink>;
  else if (c.appStatus === 'approved' || c.appStatus === 'ready_to_deploy')
    action = <ButtonLink href={`/campaign/${c.slug}/keys`} size="sm" variant="secondary">Register your key</ButtonLink>;
  else if (c.appStatus === 'live' || c.appStatus === 'suspended')
    action = <ButtonLink href={`/dashboard/campaign/${c.slug}`} size="sm">Manage</ButtonLink>;

  return (
    <li className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-base font-semibold text-ink">
          {c.appStatus === 'live' ? <Link href={`/campaign/${c.slug}`} className="rounded-sm underline-offset-4 hover:underline">{c.title}</Link> : c.title}
        </p>
        <p className="figure mt-1 text-sm text-ink-3">
          Target {formatAmount(c.targetAmount)} {TUSD_SYMBOL} · deadline {formatDate(c.deadline)}
        </p>
        <p className="mt-2"><Status tone={s.tone}>{s.label}</Status></p>
        {c.appStatus === 'changes_requested' ? <p className="mt-1 text-sm text-ink-2">An admin asked for changes. Edit it from the browser you drafted it in, then submit again.</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </li>
  );
}
