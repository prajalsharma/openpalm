import { notFound } from 'next/navigation';
import Link from 'next/link';
import { GalleryClient } from './gallery-client';

// Dev-only component gallery. Renders real components with explicit sample props.
export const metadata = { title: 'Gallery', robots: { index: false } };

const VIEWS = ['home', 'campaign', 'campaign-review', 'verify', 'create', 'review', 'manage', 'components', 'states'] as const;
export type GalleryView = (typeof VIEWS)[number];

export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { view: raw } = await searchParams;
  const view = (VIEWS as readonly string[]).includes(raw ?? '') ? (raw as GalleryView) : 'home';
  return (
    <>
      <nav aria-label="Gallery views" className="border-b border-line bg-sunken">
        <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 py-2 text-sm sm:px-6 lg:px-8">
          {VIEWS.map((v) => (
            <li key={v}>
              <Link href={`/dev/gallery?view=${v}`} className={v === view ? 'rounded-sm bg-ink px-2 py-1 text-bg' : 'rounded-sm px-2 py-1 text-ink-2 hover:text-ink'}>
                {v}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <GalleryClient view={view} />
    </>
  );
}
