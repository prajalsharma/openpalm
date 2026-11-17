import type { Metadata, Viewport } from 'next';
import { Geist_Mono, Manrope } from 'next/font/google';
import type { ReactNode } from 'react';
import '@/styles/globals.css';
import { SiteHeader } from '@/components/site/header';
import { SiteFooter } from '@/components/site/footer';
import { WalletProvider } from '@/components/chain/wallet-provider';
import { ViewTransitionWatcher } from '@/components/motion/view-transition';
import { SmoothScroll } from '@/components/motion/smooth-scroll';
import { siteUrl } from '@/lib/ui/site';
import { getRepository } from '@/server/repository';
import { isSupabaseConfigured } from '@/lib/supabase/env';

const manrope = Manrope({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-manrope', display: 'swap' });
// Mono is used only where hashes, keys and addresses render.
const mono = Geist_Mono({ subsets: ['latin'], weight: ['400'], variable: '--font-mono-hash', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'OpenPalm: Private giving. Public proof.', template: '%s · OpenPalm' },
  description:
    'Back the causes you trust. Stay unnamed. Prove it happened. Your money stays with you until the cause is verified and funded.',
  applicationName: 'OpenPalm',
  openGraph: { type: 'website', siteName: 'OpenPalm', locale: 'en_GB' },
  twitter: { card: 'summary_large_image' },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F6F0' },
    { media: '(prefers-color-scheme: dark)', color: '#121A17' },
  ],
  width: 'device-width',
  initialScale: 1,
};

async function loadProfile() {
  if (!isSupabaseConfigured()) return null;
  try {
    return await getRepository().currentProfile();
  } catch {
    return null;
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const profile = await loadProfile();
  return (
    <html lang="en" className={`${manrope.variable} ${mono.variable}`}>
      <body className="relative flex min-h-dvh flex-col">
        <div id="top-sentinel" aria-hidden className="pointer-events-none absolute top-0 left-0 h-6 w-px" />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:shadow-panel"
        >
          Skip to content
        </a>
        <ViewTransitionWatcher />
        <SmoothScroll />
        <WalletProvider>
          <SiteHeader profile={profile} />
          <main id="main" className="flex-1">
            {children}
          </main>
          <SiteFooter />
        </WalletProvider>
      </body>
    </html>
  );
}
