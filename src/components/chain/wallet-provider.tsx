'use client';

import dynamic from 'next/dynamic';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ChainAdapter, ChainError, WalletSession } from '@/lib/chain/types';
import { adapterLoadError, loadChainAdapter } from '@/lib/ui/chain';
import { lastWalletId, rememberWallet } from '@/lib/chain/discovery';
import { walletErrorCopy } from './wallet-errors';

// The picker (dialog + motion) loads on first open, not with every page.
const WalletPicker = dynamic(() => import('./wallet-picker').then((m) => m.WalletPicker), { ssr: false });

type WalletStatus = 'idle' | 'connecting' | 'connected' | 'error';

interface WalletContextValue {
  status: WalletStatus;
  session: WalletSession | null;
  error: ChainError | null;
  /** Connect a specific wallet (id from discovery), or the first supported one. */
  connect: (walletId?: string) => Promise<WalletSession | null>;
  /** Open the wallet picker; resolves nothing, the session updates when the user picks. */
  openPicker: () => void;
  /** One-click reconnect to the last-used wallet (opens the picker when there is none). */
  reconnect: () => Promise<WalletSession | null>;
  refresh: () => Promise<WalletSession | null>;
  disconnect: () => Promise<void>;
  /** Lazily loads the adapter (and its WASM). */
  adapter: () => Promise<ChainAdapter>;
  clearError: () => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<WalletStatus>('idle');
  const [session, setSession] = useState<WalletSession | null>(null);
  const [error, setError] = useState<ChainError | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerEverOpened, setPickerEverOpened] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const connect = useCallback(async (walletId?: string) => {
    setStatus('connecting');
    setError(null);
    setBusyId(walletId ?? null);
    let a: ChainAdapter;
    try {
      a = await loadChainAdapter();
    } catch (e) {
      setError(adapterLoadError(e));
      setStatus('error');
      setBusyId(null);
      return null;
    }
    if (!a.isWalletAvailable()) {
      setError({ code: 'WALLET_NOT_FOUND', message: 'No compatible wallet found in this browser.' });
      setStatus('error');
      setBusyId(null);
      return null;
    }
    const r = await a.connect(walletId);
    setBusyId(null);
    if (!r.ok) {
      setError(r.error);
      setStatus('error');
      return null;
    }
    setSession(r.value);
    setStatus('connected');
    setPickerOpen(false);
    return r.value;
  }, []);

  const openPicker = useCallback(() => {
    setError(null);
    setPickerEverOpened(true);
    setPickerOpen(true);
  }, []);

  const reconnect = useCallback(async () => {
    const id = lastWalletId();
    if (!id) {
      openPicker();
      return null;
    }
    const s = await connect(id);
    if (!s) openPicker();
    return s;
  }, [connect, openPicker]);

  const refresh = useCallback(async () => {
    try {
      const a = await loadChainAdapter();
      const r = await a.refreshSession();
      if (r.ok) {
        setSession(r.value);
        setStatus('connected');
        return r.value;
      }
      setError(r.error);
      return null;
    } catch (e) {
      setError(adapterLoadError(e));
      return null;
    }
  }, []);

  const disconnect = useCallback(async () => {
    try {
      const a = await loadChainAdapter();
      await a.disconnect();
    } finally {
      setSession(null);
      setStatus('idle');
      rememberWallet(null);
    }
  }, []);

  const value = useMemo<WalletContextValue>(
    () => ({
      status,
      session,
      error,
      connect,
      openPicker,
      reconnect,
      refresh,
      disconnect,
      adapter: loadChainAdapter,
      clearError: () => setError(null),
    }),
    [status, session, error, connect, openPicker, reconnect, refresh, disconnect],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}
      {pickerEverOpened ? (
        <WalletPicker
          open={pickerOpen}
          onClose={() => {
            setPickerOpen(false);
            setBusyId(null);
          }}
          busyId={busyId}
          error={pickerOpen && error ? walletErrorCopy(error.code, error.message) : null}
          onChoose={(w) => void connect(w.id)}
        />
      ) : null}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const v = useContext(WalletContext);
  if (!v) throw new Error('useWallet must be used inside <WalletProvider>');
  return v;
}
