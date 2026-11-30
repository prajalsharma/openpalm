import Link from 'next/link';
import { Logo } from './logo';
import { OnchainFooter } from './onchain-footer';
import { TUSD_DISCLAIMER } from '@/lib/ui/format';

const COLS = [
  {
    label: 'Give',
    links: [
      { href: '/explore', text: 'Discover causes' },
      { href: '/offers', text: 'Pledge board' },
      { href: '/my-pledges', text: 'My pledges' },
    ],
  },
  {
    label: 'Proof',
    links: [
      { href: '/why', text: 'Why OpenPalm exists' },
      { href: '/verify', text: 'Verify a pledge or campaign' },
      { href: '/#how-it-works', text: 'How pledges work' },
      { href: '/#privacy', text: 'What stays private' },
      { href: '/tokens', text: 'Funding tokens' },
    ],
  },
  {
    label: 'Organise',
    links: [
      { href: '/create', text: 'Start a campaign' },
      { href: '/dashboard', text: 'Dashboard' },
      { href: '/sign-in', text: 'Sign in' },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="site-footer mt-32 border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr] lg:px-8">
        <div className="max-w-xs">
          <Logo size="footer" />
          <p className="mt-4 text-base font-medium text-accent-ink">Private giving. Public proof.</p>
          <p className="mt-3 text-sm text-ink-3">Running on a test network. {TUSD_DISCLAIMER}</p>
          <p className="mt-2 text-sm text-ink-3">
            Built on{' '}
            <a
              href="https://midnight.network"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink-1 hover:decoration-current"
            >
              Midnight Network
            </a>
            .
          </p>
        </div>
        {COLS.map((c) => (
          <nav key={c.label} aria-label={c.label} className="flex flex-col gap-3 text-sm">
            <p className="label">{c.label}</p>
            {c.links.map((l) => (
              <Link key={l.href} className="link-u w-fit font-medium text-ink-2 transition-colors duration-200 hover:text-accent-ink" href={l.href}>
                {l.text}
              </Link>
            ))}
          </nav>
        ))}
      </div>
      <OnchainFooter />
    </footer>
  );
}
