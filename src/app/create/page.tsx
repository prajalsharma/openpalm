import type { Metadata } from 'next';
import { getRepository } from '@/server/repository';
import { NotConfigured } from '@/components/site/not-configured';
import { Container } from '@/components/ui/container';
import { CreateWizard } from '@/components/create/wizard';
import { NoAccess, SignInPrompt } from '@/components/auth/sign-in-prompt';

export const metadata: Metadata = { title: 'Start a campaign', robots: { index: false } };

export default async function CreatePage() {
  const repo = await getRepository();
  if (!repo.configured) return <NotConfigured page="Start a campaign" />;
  const profile = await repo.currentProfile();
  if (!profile)
    return <SignInPrompt title="Start a campaign" body="Sign in with your email to draft a campaign. An admin reviews every campaign before it goes live." next="/create" />;
  if (profile.role !== 'organizer' && profile.role !== 'admin')
    return (
      <NoAccess
        title="Organiser access needed"
        body={`Your account${profile.email ? ` (${profile.email})` : ''} isn't set up to run campaigns yet. Ask the OpenPalm team to enable organiser access, then come back.`}
      />
    );
  return (
    <Container className="pt-10 sm:pt-14">
      <h1 className="text-xl font-semibold sm:text-2xl">Start a campaign</h1>
      <p className="mt-2 max-w-2xl text-md text-ink-2">Eight short steps. Your progress is kept in this browser until you submit.</p>
      <div className="mt-10">
        <CreateWizard />
      </div>
    </Container>
  );
}
