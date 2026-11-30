'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Profile } from '@/types/domain';
import { Logo } from './logo';
import { cn } from '@/lib/ui/cn';
import { ButtonLink } from '@/components/ui/button';
import { WalletChip } from '@/components/chain/wallet-chip';
import { AccountMenu } from './account-menu';

type Me = { state: 'anon' } | { state: 'user'; profile: Profile };

/** `profile` is read on the server in the root layout (null = signed out). */
export function SiteHeader({ profile }: { profile: Profile | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);
  const me: Me = profile && !signedOut ? { state: 'user', profile } : { state: 'anon' };
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  // Condensed glass once the page leaves the top: an IntersectionObserver on a 24px sentinel, not a scroll listener.
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const sentinel = document.getElementById('top-sentinel');
    const el = headerRef.current;
    if (!sentinel || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      el.dataset.scrolled = String(!e?.isIntersecting);
    });
    io.observe(sentinel);
    return () => io.disconnect();
  }, []);

  const role = me.state === 'user' ? me.profile.role : null;
  const links = [
    { href: '/why', label: 'Why OpenPalm' },
    { href: '/explore', label: 'Discover' },
    { href: '/offers', label: 'Pledge board' },
    { href: '/my-pledges', label: 'My pledges' },
    { href: '/verify', label: 'Verify' },
    ...(me.state === 'user' ? [{ href: '/dashboard', label: 'Dashboard' }] : []),
    ...(role === 'reviewer' || role === 'admin' ? [{ href: '/review', label: 'Review' }] : []),
    ...(role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
  ];

  async function signOut() {
    try {
      await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ everywhere: false }),
      });
    } finally {
      setSignedOut(true);
      router.refresh();
    }
  }

  // On desktop, Dashboard lives in the profile menu (keeps the row on one line).
  const desktopLinks = me.state === 'user' ? links.filter((l) => l.href !== '/dashboard') : links;

  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header ref={headerRef} data-scrolled="false" className="site-header sticky top-0 z-30 border-b border-line" style={{ viewTransitionName: 'site-header' }}>
      <div className="header-row mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6 lg:h-[4.5rem] lg:px-8">
        {/* Clear space: gap-8 (32px) exceeds x = 1/3 of the symbol height. Everything in the row is centred. */}
        <Link href="/" className="header-logo inline-flex h-full shrink-0 items-center rounded-md" aria-label="OpenPalm home">
          <Logo size="header" />
        </Link>
        <nav aria-label="Main" className="hidden h-full flex-1 items-center gap-1 lg:flex">
          {desktopLinks.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active(l.href) ? 'page' : undefined}
              className={cn(
                'rounded-full px-3 py-2 text-sm leading-5 font-semibold whitespace-nowrap text-ink-3 transition-colors duration-200 hover:text-accent-ink',
                active(l.href) && 'text-heading',
              )}
            >
              <span className="link-u" aria-current={active(l.href) ? 'page' : undefined}>
                {l.label}
              </span>
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden h-full items-center gap-3 lg:flex">
          <AccountArea me={me} onSignOut={signOut} />
        </div>
        <button
          type="button"
          className="ml-auto inline-flex size-11 items-center justify-center rounded-full text-ink lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
        </button>
      </div>
      {open ? (
        <div id="mobile-nav" className="enter border-t border-line bg-bg lg:hidden">
          <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-col px-4 py-3">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active(l.href) ? 'page' : undefined}
                className={cn('rounded-md px-2 py-3 text-md font-semibold text-ink-2', active(l.href) && 'text-heading')}
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-line px-2 pt-4">
              <AccountArea me={me} onSignOut={signOut} inline />
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

function AccountArea({ me, onSignOut, inline }: { me: Me; onSignOut: () => void; inline?: boolean }) {
  if (me.state === 'anon')
    return (
      <>
        <WalletChip />
        <Link href="/sign-in" className="rounded-full px-3 py-2 text-sm font-semibold whitespace-nowrap text-ink-3 transition-colors duration-150 hover:text-accent-ink">
          Sign in
        </Link>
        <ButtonLink href="/create" size="sm">
          Start a campaign
        </ButtonLink>
      </>
    );
  return (
    <>
      <WalletChip />
      <ButtonLink href="/create" size="sm">
        Start a campaign
      </ButtonLink>
      {inline ? (
        <>
          <Link href="/dashboard/account" className="rounded-full px-2 py-1 text-sm font-semibold text-ink-3 hover:text-ink">
            Account
          </Link>
          <button type="button" onClick={onSignOut} className="rounded-full px-2 py-1 text-sm font-semibold text-ink-3 underline-offset-4 hover:text-ink hover:underline">
            Sign out
          </button>
        </>
      ) : (
        <AccountMenu name={me.profile.displayName || 'Account'} onSignOut={onSignOut} />
      )}
    </>
  );
}
