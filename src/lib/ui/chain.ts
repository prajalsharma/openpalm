'use client';

// The only door from UI code to Midnight. Loaded lazily so WASM and the wallet
// connector only download on pages that need them.
import type { ChainAdapter, ChainError } from '@/lib/chain/types';

let adapterPromise: Promise<ChainAdapter> | null = null;

export function loadChainAdapter(): Promise<ChainAdapter> {
  if (!adapterPromise) {
    adapterPromise = import('@/lib/chain')
      .then(async (m) => await m.getChainAdapter())
      .catch((e: unknown) => {
        adapterPromise = null;
        throw e;
      });
  }
  return adapterPromise;
}

export function adapterLoadError(e: unknown): ChainError {
  return {
    code: 'UNKNOWN',
    message: "The Midnight connector didn't load. Reload the page and retry.",
    detail: e instanceof Error ? e.message : String(e),
  };
}
