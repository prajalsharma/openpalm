'use client';

import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CampaignOnChainState } from '@/lib/chain/types';
import { parseChainState } from '@/lib/ui/chain-state';

export type ChainStateResult =
  | { status: 'loading'; state: null; error: null; refresh: () => void }
  | { status: 'ready'; state: CampaignOnChainState; error: null; refresh: () => void; refreshing: boolean }
  | { status: 'error'; state: null; error: { kind: 'indexer' | 'not-found'; message: string }; refresh: () => void };

/**
 * Dev gallery only: lets /dev/gallery render chain-backed components with explicit props.
 * Production pages never mount this provider.
 */
const FixtureContext = createContext<Record<string, CampaignOnChainState> | null>(null);
export function ChainStateFixtures({ states, children }: { states: Record<string, CampaignOnChainState>; children: ReactNode }) {
  return createElement(FixtureContext.Provider, { value: states }, children);
}

/** Reads public legacy contract state via GET /api/chain/state/[address]. */
export function useChainState(address: string | null | undefined): ChainStateResult {
  const fixtures = useContext(FixtureContext);
  const fixture = address && fixtures ? fixtures[address] : undefined;
  const [state, setState] = useState<CampaignOnChainState | null>(null);
  const [error, setError] = useState<{ kind: 'indexer' | 'not-found'; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  const loaded = useRef(false);

  useEffect(() => {
    if (!address || fixture) return;
    let cancelled = false;
    setRefreshing(true);
    (async () => {
      try {
        const res = await fetch(`/api/chain/state/${encodeURIComponent(address)}`, { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 404) {
          setError({ kind: 'not-found', message: 'No campaign contract exists at this address.' });
          setState(null);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const parsed = parseChainState(await res.json());
        if (cancelled) return;
        setState(parsed);
        setError(null);
        loaded.current = true;
      } catch {
        if (cancelled) return;
        // Keep showing the last good state if we had one; otherwise surface the error.
        if (!loaded.current) setError({ kind: 'indexer', message: "Can't read the chain right now." });
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [address, tick, fixture]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  if (fixture) return { status: 'ready', state: fixture, error: null, refresh, refreshing: false };
  if (!address) return { status: 'error', state: null, error: { kind: 'not-found', message: 'This campaign has no contract yet.' }, refresh };
  if (state) return { status: 'ready', state, error: null, refresh, refreshing };
  if (error) return { status: 'error', state: null, error, refresh };
  return { status: 'loading', state: null, error: null, refresh };
}
