import { Container } from '@/components/ui/container';
import { Notice } from '@/components/ui/notice';

/** Shown when the server has no database connection (Supabase env vars missing). */
export function NotConfigured({ page }: { page?: string }) {
  return (
    <Container size="narrow" className="pt-16 sm:pt-24">
      {page ? <h1 className="mb-6 text-2xl font-semibold text-ink">{page}</h1> : null}
      <Notice tone="pending" title="Supabase is not configured yet.">
        Campaigns and accounts appear once the database is connected. Public trust records still work.
      </Notice>
    </Container>
  );
}
