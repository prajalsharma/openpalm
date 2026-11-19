'use client';

import { Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CopyButton } from '@/components/ui/copy-button';
import { lastWalletId, listWallets, type DiscoveredWallet } from '@/lib/chain/discovery';
import { shortAddress } from '@/lib/auth/siwm';
import { useWallet } from './wallet-provider';
import { WalletIcon } from './wallet-icon';

/**
 * Header wallet state. Separate from sign-in: a giver can connect a wallet
 * without an account. Connected → icon, short unshielded address, copy,
 * disconnect. Not connected but a remembered wallet is installed → one-click
 * reconnect. Otherwise nothing (pages offer "Connect wallet" where it matters).
 */
export function WalletChip() {
  const { session, status, reconnect, disconnect } = useWallet();
  const [remembered, setRemembered] = useState<DiscoveredWallet | null>(null);

  useEffect(() => {
    if (session) return;
    const find = () => {
      const id = lastWalletId();
      setRemembered(id ? (listWallets().find((w) => w.id === id && w.supported) ?? null) : null);
    };
    find();
    // Extensions inject shortly after load.
    const t = setTimeout(find, 800);
    return () => clearTimeout(t);
  }, [session]);

  if (session) {
    const address = session.unshieldedAddress ?? session.shieldedAddress;
    return (
      <div className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-surface py-1 pr-1 pl-1.5" aria-label={`Connected: ${session.walletName}`} role="group">
        <WalletIcon src={session.walletIcon} name={session.walletName} className="size-6 rounded-full" />
        <span className="px-1 font-mono text-xs text-ink-2" title={address}>
          {shortAddress(address)}
        </span>
        <CopyButton value={address} label="Copy address" />
        <button
          type="button"
          onClick={() => void disconnect()}
          aria-label="Disconnect wallet"
          title="Disconnect"
          className="inline-flex size-7 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-sunken hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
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
      className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface pr-3.5 pl-1.5 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:border-accent hover:text-accent-ink disabled:opacity-60"
    >
      {status === 'connecting' ? <Loader2 className="size-5 animate-spin text-accent-ink" aria-hidden /> : <WalletIcon src={remembered.icon} name={remembered.name} className="size-6 rounded-full" />}
      Reconnect<span className="sr-only"> {remembered.name}</span>
    </button>
  );
}
