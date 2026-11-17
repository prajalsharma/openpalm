import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { NoAccess, SignInPrompt } from '@/components/auth/sign-in-prompt';
import { OrganizerManage } from '@/components/dashboard/organizer-manage';
import { PledgeFigures } from '@/components/pledge/pledge-figures';
import { SettlePanel } from '@/components/pledge/settle-panel';

export const metadata: Metadata = { title: 'Manage campaign', robots: { index: false } };

export default async function ManageCampaignPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const repo = getRepository();
  if (!repo.configured) return <NotConfigured page="Manage campaign" />;
  const profile = await repo.currentProfile();
  if (!profile) return <SignInPrompt title="Manage your campaign" body="Sign in to settle pledges, post evidence and follow reviews." next={`/dashboard/campaign/${slug}`} />;
  const bundle = await repo.getCampaignBySlug(slug);
  if (!bundle) notFound();
  if (bundle.campaign.organizerId !== profile.id) return <NoAccess title="Not your campaign" body="Only the organiser can manage this campaign." />;
  const { campaign } = bundle;

  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm font-medium text-ink-3"><Link href="/dashboard" className="rounded-sm hover:text-accent-ink">Dashboard</Link></p>
      <PageHeader
        className="mt-3"
        title={campaign.title}
        actions={
          <>
            <ButtonLink href={`/campaign/${slug}/keys`} variant="ghost">Your key</ButtonLink>
            <ButtonLink href={`/campaign/${slug}`} variant="secondary">Public page</ButtonLink>
          </>
        }
      />
      {campaign.appStatus === 'suspended' ? (
        <Notice tone="danger" className="mt-6" title="Paused by OpenPalm.">New pledges and settlement are paused while the team reviews this campaign.</Notice>
      ) : null}

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-label="Pledge figures" className="rounded-lg border border-line bg-surface p-6">
          <PledgeFigures campaignId={campaign.id} verifyHref={`/verify/campaign/${campaign.chainCampaignId}`} boardHref={`/offers?campaign=${encodeURIComponent(campaign.id)}`} />
        </section>
        <section aria-label="Settlement" className="rounded-lg border border-line bg-surface p-6">
          <SettlePanel campaignId={campaign.id} />
        </section>
      </div>

      {campaign.contractAddress ? (
        <section aria-labelledby="legacy" className="mt-16">
          <h2 id="legacy" className="text-lg font-semibold">Contract tools for this campaign</h2>
          <p className="mt-2 max-w-prose text-base text-ink-2">This campaign was created before pledges and has its own contract. Its evidence and milestone tools stay here.</p>
          <div className="mt-8">
            <OrganizerManage campaignId={campaign.id} address={campaign.contractAddress} milestones={bundle.milestones} evidence={bundle.evidence} reviewers={bundle.reviewers} />
          </div>
        </section>
      ) : null}
    </Container>
  );
}
