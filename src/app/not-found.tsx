import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { SearchForm } from '@/components/explore/search-form';

export default function NotFound() {
  return (
    <Container size="narrow" className="pt-20 sm:pt-28">
      <p className="text-sm font-medium tabular-nums text-ink-2">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">We can&apos;t find that page</h1>
      <p className="mt-2 max-w-prose text-md text-ink-2">The link may be old, or the campaign may not be live yet. Try a search instead.</p>
      <SearchForm className="mt-8 max-w-md" />
      <div className="mt-6 flex gap-2">
        <ButtonLink href="/explore" variant="secondary">Explore campaigns</ButtonLink>
        <ButtonLink href="/" variant="ghost">Home</ButtonLink>
      </div>
    </Container>
  );
}
