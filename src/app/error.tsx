'use client';

import { useEffect } from 'react';
import { Container } from '@/components/ui/container';
import { Button, ButtonLink } from '@/components/ui/button';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <Container size="narrow" className="pt-20 sm:pt-28">
      <h1 className="text-xl font-semibold sm:text-2xl">Something went wrong</h1>
      <p className="mt-2 max-w-prose text-md text-ink-2">This page didn&apos;t load. Nothing on chain was affected. Try again in a moment.</p>
      {error.digest ? <p className="mt-3 font-mono text-sm text-ink-3">Reference {error.digest}</p> : null}
      <div className="mt-6 flex gap-2">
        <Button onClick={reset}>Try again</Button>
        <ButtonLink href="/" variant="ghost">Home</ButtonLink>
      </div>
    </Container>
  );
}
