import { Container } from '@/components/ui/container';
import { Notice } from '@/components/ui/notice';

/** Shown when the server has no database connection (Supabase env vars missing). */
export function NotConfigured({ page }: { page?: string }) {
  return (
    <Container size="narrow" className="pt-16 sm:pt-24">
      {page ? <h1 className="mb-6 text-xl font-semibold sm:text-2xl">{page}</h1> : null}
      <Notice tone="pending" title="Campaign data is not connected yet.">
        Campaigns and accounts appear once it is. Public records on the Verify page still work.
      </Notice>
    </Container>
  );
}
