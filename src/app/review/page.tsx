import type { Metadata } from 'next';
import Link from 'next/link';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import type { CampaignBundle } from '@/types/repository';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { Status } from '@/components/ui/status';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty';
import { NoAccess, SignInPrompt } from '@/components/auth/sign-in-prompt';
import { ReviewCampaign } from '@/components/review/review-campaign';
import { APP_STATUS } from '@/lib/ui/labels';

export const metadata: Metadata = { title: 'Reviews', robots: { index: false } };

export default async function ReviewPage() {
  const repo = await getRepository();
  if (!repo.configured) return <NotConfigured page="Reviews" />;
  const profile = await repo.currentProfile();
  if (!profile) return <SignInPrompt title="Reviews" body="Sign in with the email you were invited as a reviewer." next="/review" />;
  if (profile.role !== 'reviewer' && profile.role !== 'admin')
    return <NoAccess title="Reviewer access needed" body="Your account isn't set up as a reviewer." />;

  const assignments = (await repo.listMyReviewAssignments()).filter((a) => a.status !== 'removed');
  const bundles = new Map<string, CampaignBundle | null>(
    await Promise.all(
      assignments.map(async (a) => [a.campaign.id, a.campaign.contractAddress ? await repo.getCampaignBySlug(a.campaign.slug) : null] as const),
    ),
  );

  return (
    <Container className="pt-10 sm:pt-14">
      <PageHeader title="Reviews" description="Approve a milestone only when the committed file shows the money was spent as promised. Two of three reviewers must agree." />
      <div className="mt-10 space-y-14">
        {assignments.length ? (
          assignments.map((a) => {
            const b = bundles.get(a.campaign.id);
            const s = APP_STATUS[a.campaign.appStatus];
            return (
              <section key={a.id} aria-labelledby={`c-${a.id}`}>
                <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 id={`c-${a.id}`} className="text-lg font-semibold text-ink">
                      {a.campaign.appStatus === 'live' ? <Link href={`/campaign/${a.campaign.slug}`} className="underline-offset-4 hover:underline">{a.campaign.title}</Link> : a.campaign.title}
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
                      <span>Your seat: {a.slot + 1}</span>
                      <Status tone={s.tone}>{s.label}</Status>
                      {a.reviewerCommitment ? <Status tone="accent">Key registered</Status> : <Status tone="pending">Key not registered</Status>}
                    </p>
                  </div>
                  {!a.reviewerCommitment ? (
                    <ButtonLink href={`/campaign/${a.campaign.slug}/keys`} size="sm">Register your key</ButtonLink>
                  ) : null}
                </div>
                <div className="mt-6">
                  {b && a.campaign.contractAddress ? (
                    <ReviewCampaign campaignId={a.campaign.id} address={a.campaign.contractAddress} slot={a.slot} milestones={b.milestones} evidence={b.evidence} transactions={b.transactions} />
                  ) : (
                    <p className="text-base text-ink-2">The escrow isn&apos;t live yet. Reviews open after it is deployed.</p>
                  )}
                </div>
              </section>
            );
          })
        ) : (
          <EmptyState title="No assignments yet">An admin assigns you to campaigns. They appear here with anything waiting for your vote.</EmptyState>
        )}
      </div>
    </Container>
  );
}
