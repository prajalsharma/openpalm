import { Search } from 'lucide-react';
import { cn } from '@/lib/ui/cn';

/** Plain GET form so search works without JavaScript. */
export function SearchForm({ defaultValue, className, size = 'md', hidden }: { defaultValue?: string; className?: string; size?: 'md' | 'lg'; hidden?: Record<string, string | undefined> }) {
  return (
    <form action="/explore" method="get" role="search" className={cn('relative flex w-full', className)}>
      <label htmlFor="q" className="sr-only">Search campaigns</label>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        id="q"
        name="q"
        type="search"
        defaultValue={defaultValue}
        placeholder="Search by cause, place or organizer"
        className={cn(
          'w-full rounded-md border border-line-strong bg-surface pl-10 pr-24 text-ink placeholder:text-ink-3',
          'transition-[border-color,box-shadow] hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/20',
          size === 'lg' ? 'h-12 text-md' : 'h-10 text-base',
        )}
      />
      {hidden
        ? Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))
        : null}
      <button
        type="submit"
        className={cn(
          'absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md bg-accent px-3.5 font-medium text-on-accent transition-colors hover:bg-accent-hover',
          size === 'lg' ? 'h-9 text-base' : 'h-7 text-sm',
        )}
      >
        Search
      </button>
    </form>
  );
}
