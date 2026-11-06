// Public entry point for UI code: the ONLY way pages/components touch Midnight.
//
//   const chain = await getChainAdapter();   // client components only
//
// Everything heavy (ledger/runtime WASM, midnight-js, wallet connector) is
// imported lazily here, so importing this module costs nothing until called.
'use client';

import type { ChainAdapter } from './types';

export type * from './types';

let adapter: Promise<ChainAdapter> | null = null;

export function getChainAdapter(): Promise<ChainAdapter> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('getChainAdapter() is browser-only; on the server use readCampaignState().'));
  }
  adapter ??= import('./adapter')
    .then((m) => m.createChainAdapter())
    .catch((e: unknown) => {
      adapter = null; // allow a retry after a failed chunk load
      throw e;
    });
  return adapter;
}
