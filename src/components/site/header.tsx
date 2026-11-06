'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Profile } from '@/types/domain';
import { Logo } from './logo';
import { cn } from '@/lib/ui/cn';
import { ButtonLink } from '@/components/ui/button';

type Me = { state: 'anon' } | { state: 'user'; profile: Profile };

/** `profile` is read on the server in the root layout (null = signed out). */
export function SiteHeader({ profile }: { profile: Profile | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);
  const me: Me = profile && !signedOut ? { state: 'user', profile } : { state: 'anon' };
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  const role = me.state === 'user' ? me.profile.role : null;
  const links = [
    { href: '/explore', label: 'Explore' },
    { href: '/create', label: 'Start a campaign' },
    { href: '/dashboard', label: 'Dashboard' },
    ...(role === 'reviewer' || role === 'admin' ? [{ href: '/review', label: 'Review' }] : []),
    ...(role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
  ];

  async function signOut() {
    try {
      const { createClient } = await import('@/lib/supabase/client');
      await createClient().auth.signOut();
    } finally {
      setSignedOut(true);
      router.refresh();
    }
  }

  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-sm supports-[backdrop-filter]:bg-bg/85">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="shrink-0 rounded-md" aria-label="OpenPalm home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active(l.href) ? 'page' : undefined}
              className={cn(
                'rounded-md px-3 py-2 text-base text-ink-2 transition-colors hover:text-ink',
                active(l.href) && 'font-medium text-ink',
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-3 md:flex">
          <AccountArea me={me} onSignOut={signOut} />
        </div>
        <button
          type="button"
          className="ml-auto inline-flex size-10 items-center justify-center rounded-md text-ink md:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
        </button>
      </div>
      {open ? (
        <div id="mobile-nav" className="enter border-t border-line bg-bg md:hidden">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-col px-4 py-3">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active(l.href) ? 'page' : undefined}
                className={cn('rounded-md px-2 py-3 text-md text-ink-2', active(l.href) && 'font-medium text-ink')}
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center gap-3 border-t border-line px-2 pt-4">
              <AccountArea me={me} onSignOut={signOut} />
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function AccountArea({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  if (me.state === 'anon')
    return (
      <ButtonLink href="/sign-in" variant="secondary" size="sm">
        Sign in
      </ButtonLink>
    );
  return (
    <>
      <span className="max-w-40 truncate text-base text-ink-2" title={me.profile.email ?? undefined}>
        {me.profile.displayName}
      </span>
      <button type="button" onClick={onSignOut} className="rounded-md px-2 py-1 text-base text-ink-2 underline-offset-4 hover:text-ink hover:underline">
        Sign out
      </button>
    </>
  );
}
