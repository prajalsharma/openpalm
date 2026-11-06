import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import { Container } from '@/components/ui/container';
import { Status } from '@/components/ui/status';
import { NoAccess, SignInPrompt } from '@/components/auth/sign-in-prompt';
import { RegisterKeyCard } from '@/components/keys/register-key';
import { BackupKeysPanel } from '@/components/keys/backup-keys';
import { BeneficiaryClaim } from '@/components/keys/beneficiary-claim';
import { APP_STATUS } from '@/lib/ui/labels';

export const metadata: Metadata = { title: 'Your keys for this campaign', robots: { index: false } };

export default async function KeysPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const repo = await getRepository();
  if (!repo.configured) return <NotConfigured page="Your keys" />;
  const profile = await repo.currentProfile();
  if (!profile)
    return <SignInPrompt title="Register your key" body="Sign in with the email the campaign team invited." next={`/campaign/${slug}/keys`} />;
  const bundle = await repo.getCampaignBySlug(slug);
  if (!bundle) notFound();
  const { campaign, reviewers, milestones } = bundle;

  const isOrganizer = campaign.organizerId === profile.id;
  const isAdmin = profile.role === 'admin';
  const reviewerSeat = reviewers.find((r) => r.reviewerProfileId === profile.id && r.status !== 'removed');
  const myMilestones = milestones.filter((m) => m.beneficiaryProfileId === profile.id).sort((a, b) => a.position - b.position);

  if (!isOrganizer && !isAdmin && !reviewerSeat && !myMilestones.length)
    return <NoAccess title="No role on this campaign" body="Your account isn't assigned to this campaign. Check you signed in with the invited email." />;

  const app = APP_STATUS[campaign.appStatus];
  const beneficiaryKey = myMilestones.find((m) => m.beneficiaryKey)?.beneficiaryKey ?? null;

  return (
    <Container size="narrow" className="pt-10 sm:pt-14">
      <p className="text-sm text-ink-2">
        <Link href={campaign.appStatus === 'live' ? `/campaign/${slug}` : '/dashboard'} className="hover:text-ink">
          {campaign.title}
        </Link>
      </p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">Your keys for this campaign</h1>
      <p className="mt-2 max-w-prose text-md text-ink-2">
        Your browser creates a secret just for this campaign. Only its public key is sent to OpenPalm and written into the escrow.
      </p>
      <p className="mt-3"><Status tone={app.tone}>{app.label}</Status></p>

      <BackupKeysPanel className="mt-8" />

      <section aria-labelledby="roles" className="mt-10">
        <h2 id="roles" className="text-lg font-semibold text-ink">Your roles</h2>
        <div className="mt-2 divide-y divide-line border-y border-line">
          {isOrganizer ? <RegisterKeyCard campaignId={campaign.id} chainCampaignId={campaign.chainCampaignId} role="organizer" registeredKey={undefined} /> : null}
          {reviewerSeat ? (
            <RegisterKeyCard
              campaignId={campaign.id}
              chainCampaignId={campaign.chainCampaignId}
              role="reviewer"
              slot={reviewerSeat.slot}
              registeredKey={reviewerSeat.reviewerCommitment}
              label={`Reviewer key, seat ${reviewerSeat.slot + 1}`}
            />
          ) : null}
          {myMilestones.length ? (
            <RegisterKeyCard
              campaignId={campaign.id}
              chainCampaignId={campaign.chainCampaignId}
              role="beneficiary"
              registeredKey={beneficiaryKey}
              label={`Recipient key, milestone${myMilestones.length > 1 ? 's' : ''} ${myMilestones.map((m) => m.position + 1).join(', ')}`}
            />
          ) : null}
          {isAdmin ? <RegisterKeyCard campaignId={campaign.id} chainCampaignId={campaign.chainCampaignId} role="admin" registeredKey={undefined} /> : null}
        </div>
        {campaign.appStatus === 'approved' ? (
          <p className="mt-3 text-sm text-ink-2">The escrow is deployed once all seven keys are registered.</p>
        ) : null}
      </section>

      {myMilestones.length && campaign.contractAddress ? (
        <section aria-labelledby="payouts" className="mt-12">
          <h2 id="payouts" className="text-lg font-semibold text-ink">Payouts</h2>
          <div className="mt-4">
            <BeneficiaryClaim campaignId={campaign.id} address={campaign.contractAddress} positions={myMilestones.map((m) => m.position)} />
          </div>
        </section>
      ) : null}
    </Container>
  );
}
