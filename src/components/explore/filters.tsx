'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import type { CampaignCategory } from '@/types/domain';
import { CATEGORIES } from '@/lib/ui/labels';
import { cn } from '@/lib/ui/cn';
import { Listbox } from '@/components/ui/listbox';

type Sort = 'featured' | 'newest' | 'ending_soon';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'featured', label: 'Featured' },
  { value: 'newest', label: 'Newest' },
  { value: 'ending_soon', label: 'Ending soon' },
];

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
  const reduce = useReducedMotion();
  const options: { value?: CampaignCategory; label: string }[] = [{ label: 'All' }, ...CATEGORIES.map((c) => ({ value: c.value, label: c.label }))];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <nav aria-label="Categories" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-1 whitespace-nowrap">
          {options.map((o) => {
            const active = o.value === category;
            return (
              <li key={o.label}>
                <Link
                  href={href(q, o.value, sort)}
                  aria-current={active ? 'page' : undefined}
                  scroll={false}
                  className={cn(
                    'relative inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold transition-[color,transform] duration-200 active:scale-[0.97]',
                    active ? 'text-on-accent' : 'text-ink-2 hover:text-accent-ink',
                  )}
                >
                  {/* The active pill slides between categories (shared layout), 0.24s. */}
                  {active ? (
                    <motion.span layoutId="explore-cat" className="absolute inset-0 rounded-full bg-accent" transition={{ duration: reduce ? 0 : 0.24, ease: [0.23, 1, 0.32, 1] }} />
                  ) : null}
                  <span className="relative">{o.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex items-center gap-3">
        <label id="sort-label" htmlFor="sort" className="text-sm font-semibold text-ink-2">
          Sort
        </label>
        <Listbox<Sort>
          id="sort"
          size="sm"
          aria-labelledby="sort-label"
          value={sort}
          options={SORTS}
          onChange={(v) => router.push(href(q, category, v), { scroll: false })}
          className="h-10 w-44 rounded-full"
        />
      </div>
    </div>
  );
}
