'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Loader2, Unplug } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { CopyButton } from '@/components/ui/copy-button';
import { lastWalletId, listWallets, type DiscoveredWallet } from '@/lib/chain/discovery';
import { compactAddress } from '@/lib/auth/siwm';
import { useWallet } from './wallet-provider';
import { WalletIcon } from './wallet-icon';

const EASE = [0.23, 1, 0.32, 1] as const;

/**
 * Header wallet state. Separate from sign-in: a giver can connect a wallet
 * without an account.
 *   Connected       compact chip (wallet icon + short unshielded address); opens a small
 *                   panel with the full address, copy and disconnect
 *   Remembered      one-click "Reconnect" when the last-used wallet is installed
 *   Otherwise       nothing (pages offer "Connect wallet" where it matters)
 */
export function WalletChip() {
  const { session, status, reconnect, disconnect } = useWallet();
  const [remembered, setRemembered] = useState<DiscoveredWallet | null>(null);
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (session) return;
    const find = () => {
      const last = lastWalletId();
      setRemembered(last ? (listWallets().find((w) => w.id === last && w.supported) ?? null) : null);
    };
    find();
    // Extensions inject shortly after load.
    const t = setTimeout(find, 800);
    return () => clearTimeout(t);
  }, [session]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (session) {
    const address = session.unshieldedAddress ?? session.shieldedAddress;
    return (
      <div ref={wrap} className="relative">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-controls={open ? `${id}-panel` : undefined}
          aria-label={`${session.walletName} connected, ${compactAddress(address)}. Show wallet options`}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface pr-3 pl-1.5 whitespace-nowrap lg:max-xl:pr-1.5 transition-colors duration-150 hover:border-accent aria-expanded:border-accent"
        >
          <span className="relative inline-flex shrink-0">
            <WalletIcon src={session.walletIcon} name={session.walletName} className="size-6 rounded-full" />
            <span aria-hidden className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-verified" />
          </span>
          <span className="font-mono text-xs text-ink-2 lg:max-xl:sr-only">{compactAddress(address)}</span>
        </button>
        <AnimatePresence>
          {open ? (
            <motion.div
              id={`${id}-panel`}
              role="group"
              aria-label={`Connected: ${session.walletName}`}
              initial={reduce ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: EASE }}
              className="absolute right-0 top-[calc(100%+6px)] z-40 w-72 rounded-lg bg-surface p-4 shadow-[0_0_0_1px_var(--line),0_2px_4px_color-mix(in_oklab,var(--deep)_8%,transparent),0_18px_40px_-14px_color-mix(in_oklab,var(--deep)_32%,transparent)]"
            >
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <WalletIcon src={session.walletIcon} name={session.walletName} className="size-5 rounded-full" />
                {session.walletName}
              </p>
              <div className="mt-3 flex items-start gap-1 rounded-md bg-sunken px-3 py-2">
                <p className="min-w-0 flex-1 font-mono text-xs leading-5 break-all text-ink-2">{address}</p>
                <CopyButton value={address} label="Copy address" />
              </div>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void disconnect();
                }}
                className="mt-3 inline-flex items-center gap-2 rounded-full px-2 py-1 text-sm font-semibold text-ink-3 transition-colors hover:text-ink [&_svg]:size-4"
              >
                <Unplug aria-hidden />
                Disconnect
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    );
  }

  if (!remembered) return null;
  return (
    <button
      type="button"
      onClick={() => void reconnect()}
      title={`Reconnect ${remembered.name}`}
      disabled={status === 'connecting'}
      className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface pr-3.5 pl-1.5 text-sm font-semibold whitespace-nowrap text-ink-2 transition-colors duration-150 hover:border-accent hover:text-accent-ink disabled:opacity-60 lg:max-xl:pr-1.5"
    >
      {status === 'connecting' ? <Loader2 className="size-5 animate-spin text-accent-ink" aria-hidden /> : <WalletIcon src={remembered.icon} name={remembered.name} className="size-6 rounded-full" />}
      <span className="lg:max-xl:sr-only">Reconnect</span>
      <span className="sr-only"> {remembered.name}</span>
    </button>
  );
}
