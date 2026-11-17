import type { Metadata } from 'next';
import Link from 'next/link';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import type { Repository } from '@/types/repository';
import type { Campaign } from '@/types/domain';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { Status } from '@/components/ui/status';
import { EmptyState } from '@/components/ui/empty';
import { Hash } from '@/components/ui/hash';
import { NoAccess, SignInPrompt } from '@/components/auth/sign-in-prompt';
import { ApplicationActions } from '@/components/admin/application-actions';
import { DeployCampaign } from '@/components/admin/deploy-campaign';
import { LiveActions } from '@/components/admin/live-actions';
import { ProfileControls } from '@/components/admin/profile-row';
import { BudgetTable } from '@/components/campaign/budget-table';
import { APP_STATUS, categoryLabel, VERIFICATION } from '@/lib/ui/labels';
import { formatAmount, formatDate, formatDateTime, TUSD_SYMBOL } from '@/lib/ui/format';
import { cn } from '@/lib/ui/cn';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };

const TABS = [
  { id: 'applications', label: 'Applications' },
  { id: 'deploy', label: 'Deployment' },
  { id: 'live', label: 'Live' },
  { id: 'people', label: 'People' },
  { id: 'audit', label: 'Audit log' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : 'applications';
  const repo = await getRepository();
  if (!repo.configured) return <NotConfigured page="Admin" />;
  const profile = await repo.currentProfile();
  if (!profile) return <SignInPrompt title="Admin" body="Sign in with your admin account." next="/admin" />;
  if (profile.role !== 'admin') return <NoAccess title="Admins only" body="Your account doesn't have admin access." />;

  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader title="Admin" description="Approve campaigns, put them on chain and moderate. Admins can pause a campaign but never move its funds." />
      <nav aria-label="Admin sections" className="-mx-4 mt-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-1 border-b border-line">
          {TABS.map((t) => (
            <li key={t.id}>
              <Link
                href={`/admin?tab=${t.id}`}
                aria-current={tab === t.id ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex h-10 items-center whitespace-nowrap border-b-2 px-3 text-base transition-colors',
                  tab === t.id ? 'border-ink font-medium text-ink' : 'border-transparent text-ink-2 hover:text-ink',
                )}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-8">
        {tab === 'applications' ? <Applications repo={repo} /> : null}
        {tab === 'deploy' ? <Deployment repo={repo} /> : null}
        {tab === 'live' ? <Live repo={repo} /> : null}
        {tab === 'people' ? <People repo={repo} /> : null}
        {tab === 'audit' ? <Audit repo={repo} /> : null}
      </div>
    </Container>
  );
}

async function Applications({ repo }: { repo: Repository }) {
  const [submitted, profiles] = await Promise.all([repo.listCampaignsForAdmin('submitted'), repo.listProfilesForAdmin()]);
  const reviewers = profiles.filter((p) => p.role === 'reviewer').map((p) => ({ id: p.id, displayName: p.displayName, email: p.email }));
  if (!submitted.length) return <EmptyState title="No applications waiting">New submissions from organisers appear here.</EmptyState>;
  const org = new Map(profiles.map((p) => [p.id, p]));
  return (
    <ul className="space-y-6">
      {submitted.map((c) => {
        const o = org.get(c.organizerId);
        return (
          <li key={c.id} className="rounded-lg border border-line bg-surface p-5 sm:p-6">
            <CampaignMeta c={c} />
            <p className="mt-3 max-w-prose text-base text-ink-2">{c.summary}</p>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
              Organizer <span className="text-ink">{c.organizerName}</span>
              {o ? <Status tone={VERIFICATION[o.verificationStatus].tone}>{VERIFICATION[o.verificationStatus].label}</Status> : null}
              {o && o.verificationStatus !== 'verified' ? <Link href="/admin?tab=people" className="text-accent-ink underline-offset-4 hover:underline">Verify in People</Link> : null}
            </p>
            <details className="mt-4">
              <summary className="cursor-pointer text-base text-ink-2 hover:text-ink">Budget and full story</summary>
              <div className="mt-4 space-y-5">
                <BudgetTable lines={c.budget} target={c.targetAmount} />
                <p className="max-w-prose whitespace-pre-line text-base text-ink-2">{c.problemStatement}</p>
                <p className="max-w-prose whitespace-pre-line text-base text-ink-2">{c.description}</p>
              </div>
            </details>
            <div className="mt-6 border-t border-line pt-5">
              <ApplicationActions campaignId={c.id} organizerId={c.organizerId} reviewers={reviewers} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

async function Deployment({ repo }: { repo: Repository }) {
  const [approved, ready] = await Promise.all([repo.listCampaignsForAdmin('approved'), repo.listCampaignsForAdmin('ready_to_deploy')]);
  const list = [...ready, ...approved];
  if (!list.length) return <EmptyState title="Nothing to deploy">Approved campaigns wait here while everyone registers their keys.</EmptyState>;
  const bundles = await Promise.all(list.map((c) => repo.getCampaignBySlug(c.slug)));
  return (
    <ul className="space-y-6">
      {list.map((c, i) => {
        const b = bundles[i];
        return (
          <li key={c.id} className="rounded-lg border border-line bg-surface p-5 sm:p-6">
            <CampaignMeta c={c} />
            {b ? (
              <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                {b.reviewers.sort((x, y) => x.slot - y.slot).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 border-b border-line py-1.5">
                    <dt className="text-ink-2">Reviewer {r.slot + 1}: <span className="text-ink">{r.reviewerName}</span></dt>
                    <dd>{r.reviewerCommitment ? <Status tone="accent">Key in</Status> : <Status tone="pending">Waiting</Status>}</dd>
                  </div>
                ))}
                {b.milestones.sort((x, y) => x.position - y.position).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 border-b border-line py-1.5">
                    <dt className="text-ink-2">Recipient {m.position + 1}: <span className="text-ink">{m.beneficiaryLabel}</span></dt>
                    <dd>{m.beneficiaryKey ? <Status tone="accent">Key in</Status> : m.beneficiaryProfileId ? <Status tone="pending">Waiting</Status> : <Status tone="danger">No account linked</Status>}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <div className="mt-5 border-t border-line pt-5">
              <DeployCampaign campaign={{ id: c.id, slug: c.slug, title: c.title, appStatus: c.appStatus }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

async function Live({ repo }: { repo: Repository }) {
  const [live, suspended] = await Promise.all([repo.listCampaignsForAdmin('live'), repo.listCampaignsForAdmin('suspended')]);
  const list = [...suspended, ...live];
  if (!list.length) return <EmptyState title="No live campaigns" />;
  return (
    <ul className="divide-y divide-line border-y border-line">
      {list.map((c) => (
        <li key={c.id} className="grid gap-4 py-5 md:grid-cols-[1fr_auto] md:items-start">
          <div className="min-w-0">
            <CampaignMeta c={c} link />
            {c.contractAddress ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
                Contract <Hash value={c.contractAddress} label="contract address" />
                <Link href={`/verify/${c.contractAddress}`} className="text-accent-ink underline-offset-4 hover:underline">Trust record</Link>
              </p>
            ) : null}
          </div>
          <LiveActions campaign={{ id: c.id, contractAddress: c.contractAddress, appStatus: c.appStatus }} />
        </li>
      ))}
    </ul>
  );
}

async function People({ repo }: { repo: Repository }) {
  const profiles = await repo.listProfilesForAdmin();
  if (!profiles.length) return <EmptyState title="No accounts yet" />;
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[40rem] text-left text-base">
        <thead>
          <tr className="border-b border-line text-sm text-ink-2">
            <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:pl-0">Person</th>
            <th scope="col" className="px-3 py-2 font-medium">Joined</th>
            <th scope="col" className="py-2 pl-3 pr-4 font-medium sm:pr-0">Role and verification</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {profiles.map((p) => (
            <tr key={p.id} className="align-top">
              <td className="py-3 pl-4 pr-3 sm:pl-0">
                <span className="block font-medium text-ink">{p.displayName}</span>
                <span className="block text-sm text-ink-2">{p.email}</span>
              </td>
              <td className="px-3 py-3 text-sm tabular-nums text-ink-2">{formatDate(p.createdAt)}</td>
              <td className="py-3 pl-3 pr-4 sm:pr-0"><ProfileControls profile={p} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Audit({ repo }: { repo: Repository }) {
  const events = await repo.listAuditEvents(undefined, 100);
  if (!events.length) return <EmptyState title="No events yet" />;
  return (
    <ol className="divide-y divide-line border-y border-line">
      {events.map((e) => (
        <li key={e.id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr_auto] sm:gap-4">
          <time className="text-sm tabular-nums text-ink-2" dateTime={e.createdAt}>{formatDateTime(e.createdAt)}</time>
          <div className="min-w-0">
            <p className="text-base text-ink">{e.eventType.replace(/_/g, ' ')}</p>
            {Object.keys(e.metadata).length ? (
              <p className="truncate font-mono text-sm text-ink-2" title={JSON.stringify(e.metadata)}>{JSON.stringify(e.metadata)}</p>
            ) : null}
          </div>
          {e.txHash ? <Hash value={e.txHash} label="transaction hash" /> : <span />}
        </li>
      ))}
    </ol>
  );
}

function CampaignMeta({ c, link }: { c: Campaign; link?: boolean }) {
  const s = APP_STATUS[c.appStatus];
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-md font-semibold">
          {link ? <Link href={`/campaign/${c.slug}`} className="underline-offset-4 hover:underline">{c.title}</Link> : c.title}
        </h3>
        <Status tone={s.tone}>{s.label}</Status>
      </div>
      <p className="mt-1 text-sm tabular-nums text-ink-2">
        {categoryLabel(c.category)} · {formatAmount(c.targetAmount)} {TUSD_SYMBOL} · deadline {formatDate(c.deadline)} · submitted {formatDate(c.createdAt)}
      </p>
    </div>
  );
}
