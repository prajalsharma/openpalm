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

export const metadata: Metadata = { title: 'Manage campaign', robots: { index: false } };

export default async function ManageCampaignPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const repo = await getRepository();
  if (!repo.configured) return <NotConfigured page="Manage campaign" />;
  const profile = await repo.currentProfile();
  if (!profile) return <SignInPrompt title="Manage your campaign" body="Sign in to post evidence and follow reviews." next={`/dashboard/campaign/${slug}`} />;
  const bundle = await repo.getCampaignBySlug(slug);
  if (!bundle) notFound();
  if (bundle.campaign.organizerId !== profile.id) return <NoAccess title="Not your campaign" body="Only the organizer can manage this campaign." />;
  const { campaign } = bundle;

  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm text-ink-2"><Link href="/dashboard" className="hover:text-ink">Dashboard</Link></p>
      <PageHeader
        className="mt-2"
        title={campaign.title}
        actions={
          <>
            <ButtonLink href={`/campaign/${slug}/keys`} variant="ghost">Your key</ButtonLink>
            <ButtonLink href={`/campaign/${slug}`} variant="secondary">Public page</ButtonLink>
          </>
        }
      />
      {campaign.appStatus === 'suspended' ? (
        <Notice tone="danger" className="mt-6" title="Suspended by OpenPalm.">New contributions are paused while the team reviews this campaign.</Notice>
      ) : null}
      <div className="mt-10">
        {campaign.contractAddress ? (
          <OrganizerManage campaignId={campaign.id} address={campaign.contractAddress} milestones={bundle.milestones} evidence={bundle.evidence} reviewers={bundle.reviewers} />
        ) : (
          <Notice title="The escrow is not deployed yet.">Tools appear here once the campaign is live.</Notice>
        )}
      </div>
    </Container>
  );
}
