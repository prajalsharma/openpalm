import Link from 'next/link';
import { Logo } from './logo';
import { TUSD_DISCLAIMER } from '@/lib/ui/format';

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3 text-base text-ink-2">
            Milestone escrow for verified causes, built on Midnight. Running on a test network. {TUSD_DISCLAIMER}
          </p>
        </div>
        <nav aria-label="Product" className="flex flex-col gap-2 text-base">
          <Link className="text-ink-2 hover:text-ink" href="/explore">Explore campaigns</Link>
          <Link className="text-ink-2 hover:text-ink" href="/create">Start a campaign</Link>
          <Link className="text-ink-2 hover:text-ink" href="/dashboard">Your receipts</Link>
        </nav>
        <nav aria-label="Trust" className="flex flex-col gap-2 text-base">
          <Link className="text-ink-2 hover:text-ink" href="/#how-it-works">How escrow works</Link>
          <Link className="text-ink-2 hover:text-ink" href="/#privacy">What stays private</Link>
          <Link className="text-ink-2 hover:text-ink" href="/sign-in">Organizer sign in</Link>
        </nav>
      </div>
    </footer>
  );
}
