import type { Metadata } from 'next';
import { Container } from '@/components/ui/container';
import { SignInForm } from '@/components/auth/sign-in-form';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <Container size="narrow" className="pt-16 sm:pt-24">
      <div className="mx-auto max-w-sm">
        <h1 className="text-xl font-semibold sm:text-2xl">Sign in</h1>
        <p className="mt-2 text-md text-ink-2">For organisers, reviewers and admins. You don&apos;t need an account to pledge.</p>
        {error ? (
          <p className="mt-4 rounded-md bg-danger-soft px-3.5 py-2.5 text-base text-danger-ink" role="alert">
            That link didn&apos;t work. It may have expired. Request a new one.
          </p>
        ) : null}
        <div className="mt-8">
          <SignInForm next={typeof next === 'string' ? next : undefined} />
        </div>
      </div>
    </Container>
  );
}
