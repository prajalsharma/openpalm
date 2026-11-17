import { ButtonLink } from '@/components/ui/button';
import { Container } from '@/components/ui/container';

export function SignInPrompt({ title, body, next }: { title: string; body: string; next: string }) {
  return (
    <Container size="narrow" className="pt-16 sm:pt-24">
      <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
      <p className="mt-2 max-w-prose text-md text-ink-2">{body}</p>
      <ButtonLink href={`/sign-in?next=${encodeURIComponent(next)}`} className="mt-6">
        Sign in
      </ButtonLink>
    </Container>
  );
}

export function NoAccess({ title, body }: { title: string; body: string }) {
  return (
    <Container size="narrow" className="pt-16 sm:pt-24">
      <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
      <p className="mt-2 max-w-prose text-md text-ink-2">{body}</p>
      <ButtonLink href="/" variant="secondary" className="mt-6">
        Back to home
      </ButtonLink>
    </Container>
  );
}
