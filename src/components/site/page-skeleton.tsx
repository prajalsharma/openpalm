import { Container } from '@/components/ui/container';
import { Skeleton } from '@/components/ui/skeleton';

/** Route-level loading shell. Not used on routes that may call notFound(), so 404s keep their status. */
export function PageSkeleton({ grid }: { grid?: boolean }) {
  return (
    <Container className="pt-12 sm:pt-16">
      <div role="status" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-9 w-2/3 max-w-xl" />
        <Skeleton className="h-5 w-1/2 max-w-md" />
        {grid ? (
          <div className="grid gap-8 pt-8 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3">
                <Skeleton className="aspect-[3/2] w-full rounded-lg" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3 pt-8">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
      </div>
    </Container>
  );
}
