'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ChainAdapter, ChainError, WalletSession } from '@/lib/chain/types';
import { adapterLoadError, loadChainAdapter } from '@/lib/ui/chain';

type WalletStatus = 'idle' | 'connecting' | 'connected' | 'error';

interface WalletContextValue {
  status: WalletStatus;
  session: WalletSession | null;
  error: ChainError | null;
  connect: () => Promise<WalletSession | null>;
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

  const connect = useCallback(async () => {
    setStatus('connecting');
    setError(null);
    let a: ChainAdapter;
    try {
      a = await loadChainAdapter();
    } catch (e) {
      setError(adapterLoadError(e));
      setStatus('error');
      return null;
    }
    if (!a.isWalletAvailable()) {
      setError({ code: 'WALLET_NOT_FOUND', message: 'No compatible wallet found in this browser.' });
      setStatus('error');
      return null;
    }
    const r = await a.connect();
    if (!r.ok) {
      setError(r.error);
      setStatus('error');
      return null;
    }
    setSession(r.value);
    setStatus('connected');
    return r.value;
  }, []);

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
    }
  }, []);

  const value = useMemo<WalletContextValue>(
    () => ({
      status,
      session,
      error,
      connect,
      refresh,
      disconnect,
      adapter: loadChainAdapter,
      clearError: () => setError(null),
    }),
    [status, session, error, connect, refresh, disconnect],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const v = useContext(WalletContext);
  if (!v) throw new Error('useWallet must be used inside <WalletProvider>');
  return v;
}
