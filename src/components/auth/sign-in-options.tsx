'use client';

import dynamic from 'next/dynamic';
import { Loader2, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { SignInForm } from './sign-in-form';
import { walletErrorCopy, type PickerError } from '@/components/chain/wallet-errors';
import type { DiscoveredWallet } from '@/lib/chain/discovery';

// Both load on demand: the picker on first open, Privy only when chosen (or resuming an OAuth return).
const WalletPicker = dynamic(() => import('@/components/chain/wallet-picker').then((m) => m.WalletPicker), { ssr: false });
const PrivyLogin = dynamic(() => import('./privy-login'), { ssr: false });

export function hasPrivyReturnParams(search: string): boolean {
  return /[?&]privy_oauth_/.test(search);
}

/** Midnight wallet sign-in (or linking), with its picker and plain error states. */
export function useMidnightSignIn(intent: 'signin' | 'link', next: string | undefined, onSuccess: (r: { redirectTo?: string; linked?: boolean }) => void) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<PickerError | null>(null);

  const choose = useCallback(
    async (w: DiscoveredWallet) => {
      setBusyId(w.id);
      setError(null);
      try {
        const { signInWithMidnight } = await import('@/lib/chain/wallet-signin');
        const r = await signInWithMidnight(w.id, { intent, next });
        setOpen(false);
        onSuccess(r);
      } catch (e) {
        const err = e as { code?: string; message?: string; name?: string };
        if (err.name === 'WalletConnectError') setError(walletErrorCopy(err.code ?? 'UNKNOWN', err.message));
        else setError({ title: err.message || 'Sign-in failed. Try again.' });
      } finally {
        setBusyId(null);
      }
    },
    [intent, next, onSuccess],
  );

  const picker = everOpened ? (
    <WalletPicker
      open={open}
      onClose={() => {
        if (!busyId) setOpen(false);
      }}
      onChoose={(w) => void choose(w)}
      busyId={busyId}
      error={error}
      title={intent === 'link' ? 'Link a Midnight wallet' : 'Sign in with Midnight'}
      description="Pick your wallet, then approve the message it shows."
      showDemo={intent === 'signin'}
    />
  ) : null;

  return {
    open: () => {
      setError(null);
      setEverOpened(true);
      setOpen(true);
    },
    busy: busyId !== null,
    picker,
  };
}

export function SignInOptions({ next, walletEnabled, privyAppId }: { next?: string; walletEnabled: boolean; privyAppId: string | null }) {
  const [redirecting, setRedirecting] = useState(false);
  const go = useCallback((r: { redirectTo?: string }) => {
    setRedirecting(true);
    // Full navigation so the server-rendered header picks up the new session.
    window.location.assign(r.redirectTo ?? '/dashboard');
  }, []);
  const midnight = useMidnightSignIn('signin', next, go);

  const [privyMounted, setPrivyMounted] = useState(false);
  const [privySignal, setPrivySignal] = useState(0);
  const [privyBusy, setPrivyBusy] = useState(false);
  const [privyError, setPrivyError] = useState<string | null>(null);
  useEffect(() => {
    if (privyAppId && hasPrivyReturnParams(window.location.search)) setPrivyMounted(true);
  }, [privyAppId]);

  if (redirecting) {
    return (
      <p className="flex items-center gap-2 text-base text-ink-2" role="status">
        <Loader2 className="size-4 animate-spin text-accent-ink" aria-hidden />
        Signed in. Taking you there…
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="opt-wallet" className="space-y-3">
        <h2 id="opt-wallet" className="sr-only">
          Midnight wallet
        </h2>
        <Button size="lg" className="w-full" onClick={midnight.open} disabled={!walletEnabled} loading={midnight.busy}>
          <Wallet aria-hidden />
          Sign in with Midnight
        </Button>
        <p className="text-sm text-ink-3">{walletEnabled ? '1AM or Lace. Your wallet signs a short message. No transaction, no fee.' : 'Wallet sign-in is not switched on yet. Use another option for now.'}</p>
        {midnight.picker}
      </section>

      {privyAppId ? (
        <section aria-labelledby="opt-social" className="space-y-3">
          <h2 id="opt-social" className="sr-only">
            Google, Apple, X or email
          </h2>
          {privyError ? (
            <Notice tone="danger" role="alert">
              {privyError}
            </Notice>
          ) : null}
          <Button
            size="lg"
            variant="secondary"
            className="w-full"
            loading={privyBusy}
            onClick={() => {
              setPrivyError(null);
              setPrivyMounted(true);
              setPrivySignal((n) => n + 1);
            }}
          >
            Continue with Google, Apple, X or email
          </Button>
          {privyMounted ? (
            <PrivyLogin appId={privyAppId} intent="signin" next={next} openSignal={privySignal} onBusy={setPrivyBusy} onDone={go} onError={setPrivyError} />
          ) : null}
        </section>
      ) : null}

      <div className="flex items-center gap-4 text-sm text-ink-3" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        or get a link by email
        <span className="h-px flex-1 bg-line" />
      </div>

      <section aria-label="Email link">
        <SignInForm next={next} variant="secondary" />
      </section>
    </div>
  );
}
