import type { Metadata } from 'next';
import { Container } from '@/components/ui/container';
import { PageHeader } from '@/components/ui/page-header';
import { SignInPrompt } from '@/components/auth/sign-in-prompt';
import { AccountSettings, type MethodView } from '@/components/auth/account-settings';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSyntheticEmail } from '@/server/signin/accounts';
import { walletSignInEnabled } from '@/server/signin/wallet';
import { privyConfig } from '@/server/signin/privy';

export const metadata: Metadata = { title: 'Account', robots: { index: false } };
export const dynamic = 'force-dynamic';

async function load(): Promise<{ email: string | null; methods: MethodView[]; pendingEmail: string | null } | null> {
  const db = await createSupabaseServerClient();
  if (!db) return null;
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return null;
  // RLS: a user reads only their own identities.
  const { data } = await db
    .from('openpalm_identities')
    .select('id,provider,label,created_at,last_used_at')
    .order('created_at', { ascending: true });
  const email = isSyntheticEmail(auth.user.email) ? null : (auth.user.email ?? null);
  const pending = auth.user.new_email && !isSyntheticEmail(auth.user.new_email) ? auth.user.new_email : null;
  const methods: MethodView[] = (data ?? []).map((r) => ({
    id: r.id as string,
    provider: r.provider as 'midnight' | 'privy',
    label: r.label as string,
    lastUsedAt: r.last_used_at as string,
  }));
  return { email, methods, pendingEmail: pending };
}

export default async function AccountPage() {
  const state = await load().catch(() => null);
  if (!state) {
    return <SignInPrompt title="Account" body="Sign in to manage how you sign in." next="/dashboard/account" />;
  }
  return (
    <Container size="narrow" className="pt-10 pb-24 sm:pt-14">
      <PageHeader title="Account" description="The ways you sign in. One person, one profile: add as many as you like, remove any but the last." />
      <AccountSettings
        email={state.email}
        pendingEmail={state.pendingEmail}
        methods={state.methods}
        walletEnabled={walletSignInEnabled()}
        privyAppId={privyConfig()?.appId ?? null}
      />
    </Container>
  );
}
