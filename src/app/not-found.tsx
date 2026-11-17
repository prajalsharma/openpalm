import { Container } from '@/components/ui/container';
import { ButtonLink } from '@/components/ui/button';
import { SearchForm } from '@/components/explore/search-form';

export default function NotFound() {
  return (
    <Container size="narrow" className="pt-20 sm:pt-28">
      <p className="label">Error 404</p>
      <h1 className="mt-3 text-xl font-semibold sm:text-2xl">We can&apos;t find that page</h1>
      <p className="mt-3 max-w-prose text-md text-ink-2">The link may be old, or the campaign may not be published yet. Search for it, or check a record on the Verify page.</p>
      <SearchForm className="mt-8 max-w-md" />
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/explore">Discover causes</ButtonLink>
        <ButtonLink href="/verify" variant="secondary">Verify</ButtonLink>
      </div>
    </Container>
  );
}
