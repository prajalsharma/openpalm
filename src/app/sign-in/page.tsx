import type { Metadata } from 'next';
import { Container } from '@/components/ui/container';
import { SignInOptions } from '@/components/auth/sign-in-options';
import { sanitizeNext } from '@/lib/auth/redirect';
import { walletSignInEnabled } from '@/server/signin/wallet';
import { privyConfig } from '@/server/signin/privy';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const safeNext = typeof next === 'string' ? sanitizeNext(next) : undefined;
  return (
    <Container size="narrow" className="pt-16 pb-24 sm:pt-24">
      <div className="mx-auto max-w-sm">
        <h1 className="text-xl font-semibold text-heading sm:text-2xl">Sign in to organise or review</h1>
        <p className="mt-2 text-md text-ink-2">Giving needs no account. Your pledge stays in your wallet.</p>
        {error ? (
          <p className="mt-4 rounded-md bg-danger-soft px-3.5 py-2.5 text-base text-danger-ink" role="alert">
            That link didn&apos;t work. It may have expired. Request a new one.
          </p>
        ) : null}
        <div className="mt-8">
          <SignInOptions next={safeNext} walletEnabled={walletSignInEnabled()} privyAppId={privyConfig()?.appId ?? null} />
        </div>
      </div>
    </Container>
  );
}
