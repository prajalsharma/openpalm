'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ComponentProps, type MouseEvent } from 'react';

// View Transitions for App Router navigations, dependency-free.
// startViewTransition() snapshots the old page; we resolve once the new pathname has rendered.
let pending: { href: string; resolve: () => void } | null = null;

type VTDocument = Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };

/** Mount once in the root layout: resolves the pending transition when the route changes. */
export function ViewTransitionWatcher() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pending) return;
    const p = pending;
    pending = null;
    // Two frames so the new route has painted before the transition captures it.
    requestAnimationFrame(() => requestAnimationFrame(() => p.resolve()));
  }, [pathname]);
  return null;
}

/** next/link that cross-fades (and morphs named elements) between routes where supported. */
export function TransitionLink({ href, onClick, ...props }: ComponentProps<typeof Link>) {
  const router = useRouter();
  const target = typeof href === 'string' ? href : (href.pathname ?? '/');
  function handle(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    const doc = document as VTDocument;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const url = new URL(target, window.location.href);
    if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
    e.preventDefault();
    doc.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          pending = { href: url.pathname, resolve };
          // Never hang the page if navigation is slow or fails.
          setTimeout(resolve, 1500);
          router.push(target);
        }),
    );
  }
  return <Link href={href} onClick={handle} {...props} />;
}

/** CSS view-transition-name for a campaign element shared between card and page. */
export const vtName = (kind: 'cover' | 'title', slug: string) => `${kind}-${slug.replace(/[^a-z0-9-]/gi, '')}`.slice(0, 80);
