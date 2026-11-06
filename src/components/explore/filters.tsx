'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CampaignCategory } from '@/types/domain';
import { CATEGORIES } from '@/lib/ui/labels';
import { cn } from '@/lib/ui/cn';

type Sort = 'featured' | 'newest' | 'ending_soon';

function href(q: string | undefined, category: CampaignCategory | undefined, sort: Sort) {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (category) p.set('category', category);
  if (sort !== 'featured') p.set('sort', sort);
  const s = p.toString();
  return `/explore${s ? `?${s}` : ''}`;
}

export function ExploreFilters({ q, category, sort }: { q?: string; category?: CampaignCategory; sort: Sort }) {
  const router = useRouter();
  const options: { value?: CampaignCategory; label: string }[] = [{ label: 'All' }, ...CATEGORIES.map((c) => ({ value: c.value, label: c.label }))];
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <nav aria-label="Categories" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-1 whitespace-nowrap">
          {options.map((o) => {
            const active = o.value === category;
            return (
              <li key={o.label}>
                <Link
                  href={href(q, o.value, sort)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-9 items-center rounded-md px-3 text-base transition-colors',
                    active ? 'bg-ink text-bg' : 'text-ink-2 hover:bg-sunken hover:text-ink',
                  )}
                >
                  {o.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex items-center gap-2">
        <label htmlFor="sort" className="text-sm text-ink-2">Sort</label>
        <select
          id="sort"
          value={sort}
          onChange={(e) => router.push(href(q, category, e.target.value as Sort))}
          className="h-9 rounded-md border border-line-strong bg-surface px-2.5 text-base text-ink hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none"
        >
          <option value="featured">Featured</option>
          <option value="newest">Newest</option>
          <option value="ending_soon">Ending soon</option>
        </select>
      </div>
    </div>
  );
}
