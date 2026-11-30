'use client';

// Privy social login (Google, Apple, X, email). Loaded only through
// next/dynamic from the sign-in page and account settings, so Privy never
// ships in the home bundle. Privy is used for the login moment only: we hand
// its access token to POST /api/auth/privy, which starts our own Supabase
// session, then log out of Privy. Embedded wallets are off: they cannot hold
// Midnight assets.
import { PrivyProvider, useLogin, usePrivy } from '@privy-io/react-auth';
import { useEffect, useRef } from 'react';

export interface PrivyLoginProps {
  appId: string;
  intent: 'signin' | 'link';
  next?: string;
  /** Bump to open the Privy modal. 0 = do not open (e.g. resuming an OAuth return). */
  openSignal: number;
  onBusy: (busy: boolean) => void;
  onDone: (result: { redirectTo?: string; linked?: boolean }) => void;
  onError: (message: string) => void;
}

function isDark(): boolean {
  if (typeof document === 'undefined') return false;
  const t = document.documentElement.dataset.theme;
  if (t === 'dark') return true;
  if (t === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export default function PrivyLogin(props: PrivyLoginProps) {
  const dark = isDark();
  return (
    <PrivyProvider
      appId={props.appId}
      config={{
        loginMethods: ['google', 'apple', 'twitter', 'email'],
        appearance: {
          theme: dark ? 'dark' : 'light',
          // Forest Green in light, Muted Sage in dark (docs/BRAND.md).
          accentColor: dark ? '#B8CEBE' : '#245C46',
          landingHeader: 'Sign in to OpenPalm',
          loginMessage: 'For organisers and reviewers. Giving needs no account.',
          showWalletLoginFirst: false,
          walletList: [],
        },
        embeddedWallets: { ethereum: { createOnLogin: 'off' }, solana: { createOnLogin: 'off' }, showWalletUIs: false },
      }}
    >
      <PrivyFlow {...props} />
    </PrivyProvider>
  );
}

function PrivyFlow({ intent, next, openSignal, onBusy, onDone, onError }: PrivyLoginProps) {
  const { ready, authenticated, getAccessToken, logout } = usePrivy();
  const exchanging = useRef(false);
  const lastSignal = useRef(0);

  async function exchange() {
    if (exchanging.current) return;
    exchanging.current = true;
    onBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) throw new Error('No Privy session.');
      const res = await fetch('/api/auth/privy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ accessToken: token, next, intent }),
      });
      const json = (await res.json().catch(() => ({}))) as { redirectTo?: string; linked?: boolean; error?: { message?: string } };
      // Privy is only the login moment: drop its session whatever happened.
      await logout().catch(() => undefined);
      if (!res.ok) throw new Error(json.error?.message ?? 'That sign-in could not be verified. Try again.');
      onDone({ redirectTo: json.redirectTo, linked: json.linked });
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Sign-in failed. Try again.');
      onBusy(false);
    } finally {
      exchanging.current = false;
    }
  }

  const { login } = useLogin({
    onComplete: () => void exchange(),
    onError: (code) => {
      onBusy(false);
      if (code !== 'exited_auth_flow') onError("That sign-in didn't finish. Try again.");
    },
  });

  // Resume after an OAuth redirect, or a leftover Privy session: exchange it.
  useEffect(() => {
    if (ready && authenticated && !exchanging.current) void exchange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated]);

  useEffect(() => {
    if (!ready || openSignal === 0 || openSignal === lastSignal.current) return;
    lastSignal.current = openSignal;
    if (authenticated) void exchange();
    else login();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, openSignal]);

  return null;
}
