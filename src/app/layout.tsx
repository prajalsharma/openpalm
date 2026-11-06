import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import '@/styles/globals.css';
import { SiteHeader } from '@/components/site/header';
import { SiteFooter } from '@/components/site/footer';
import { WalletProvider } from '@/components/chain/wallet-provider';
import { siteUrl } from '@/lib/ui/site';
import { getRepository } from '@/server/repository';
import { isSupabaseConfigured } from '@/lib/supabase/env';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'OpenPalm: private giving, public proof', template: '%s · OpenPalm' },
  description:
    'Give to verified medical, emergency, community and humanitarian campaigns. Funds stay in escrow until reviewers approve each milestone.',
  applicationName: 'OpenPalm',
  openGraph: { type: 'website', siteName: 'OpenPalm', locale: 'en_GB' },
  twitter: { card: 'summary_large_image' },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#faf9f6' },
    { media: '(prefers-color-scheme: dark)', color: '#121412' },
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
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:shadow-panel"
        >
          Skip to content
        </a>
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
