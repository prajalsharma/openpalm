'use client';

import Link from 'next/link';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { WalletIcon } from './wallet-icon';
import { Notice } from '@/components/ui/notice';
import { cn } from '@/lib/ui/cn';
import { INSTALL_OPTIONS, lastWalletId, listWallets, type DiscoveredWallet } from '@/lib/chain/discovery';

export { walletErrorCopy, type PickerError } from './wallet-errors';
import type { PickerError } from './wallet-errors';

/** Live list of injected wallets. Wallets can inject after load, so look again for a few seconds. */
export function useWallets(active: boolean): DiscoveredWallet[] {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  useEffect(() => {
    if (!active) return;
    const read = () => setWallets(listWallets());
    read();
    let n = 0;
    const t = setInterval(() => {
      read();
      if (++n >= 8) clearInterval(t);
    }, 400);
    return () => clearInterval(t);
  }, [active]);
  return wallets;
}

export { WalletIcon } from './wallet-icon';

export function WalletPicker({
  open,
  onClose,
  onChoose,
  busyId,
  error,
  title = 'Choose a wallet',
  description = 'OpenPalm works with Midnight wallets on Midnight Preview.',
  showDemo = true,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (wallet: DiscoveredWallet) => void;
  busyId?: string | null;
  error?: PickerError | null;
  title?: string;
  description?: string;
  showDemo?: boolean;
}) {
  const wallets = useWallets(open);
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (open) setLast(lastWalletId());
  }, [open]);
  const ordered = [...wallets].sort((a, b) => Number(b.id === last) - Number(a.id === last));

  return (
    <Dialog open={open} onClose={onClose} title={title} description={description}>
      {error ? (
        <Notice tone="danger" role="alert" title={error.title} className="mb-4">
          {error.body}
        </Notice>
      ) : null}

      {ordered.length > 0 ? (
        <ul className="space-y-2" aria-label="Wallets found in this browser">
          {ordered.map((w) => {
            const busy = busyId === w.id;
            return (
              <li key={w.id}>
                <button
                  type="button"
                  disabled={!w.supported || (busyId != null && !busy)}
                  aria-busy={busy || undefined}
                  onClick={() => onChoose(w)}
                  className={cn(
                    'group flex w-full items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-left',
                    'transition-[border-color,background-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:border-accent hover:bg-accent-soft/40 active:scale-[0.99]',
                    'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-line disabled:hover:bg-surface',
                  )}
                >
                  <WalletIcon src={w.icon} name={w.name} className="size-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-ink">{w.name}</span>
                    <span className="block text-sm text-ink-3">
                      {busy ? 'Check your wallet…' : !w.supported ? `Needs an update (connector ${w.apiVersion || 'unknown'})` : w.id === last ? 'Last used' : 'Detected'}
                    </span>
                  </span>
                  {busy ? <Loader2 className="size-4 animate-spin text-accent-ink" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div>
          <p className="text-base font-semibold text-ink">No Midnight wallet in this browser.</p>
          <p className="mt-1 text-sm text-ink-2">Install one, then reload this page.</p>
          <ul className="mt-4 space-y-2">
            {INSTALL_OPTIONS.map((o) => (
              <li key={o.name}>
                <a
                  href={o.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 rounded-lg border border-line px-4 py-3 transition-colors duration-200 hover:border-accent hover:bg-accent-soft/40"
                >
                  <WalletIcon src={null} name={o.name} className="size-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-ink">{o.name}</span>
                    <span className="block text-sm text-ink-3">{o.note}</span>
                  </span>
                  <ArrowUpRight className="size-4 text-ink-3 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent-ink" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showDemo ? (
        <p className="mt-5 border-t border-line pt-4 text-sm text-ink-2">
          No wallet?{' '}
          <Link href="/explore" onClick={onClose} className="font-semibold text-accent-ink underline-offset-4 hover:underline">
            Try the demo instead
          </Link>
        </p>
      ) : null}
    </Dialog>
  );
}
