'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Loaded, Unavailable } from '@/lib/ui/offers';

export type LoadState<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'failed'; reason: Unavailable };

/** Runs a Loaded<T> fetcher on mount, whenever `key` changes, and on `reload()`. */
export function useLoaded<T>(fetcher: () => Promise<Loaded<T>>, key: string): LoadState<T> & { reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  useEffect(() => {
    let cancelled = false;
    void fetcherRef.current().then((r) => {
      if (cancelled) return;
      setState(r.ok ? { status: 'ready', value: r.value } : { status: 'failed', reason: r.reason });
    });
    return () => {
      cancelled = true;
    };
  }, [key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
