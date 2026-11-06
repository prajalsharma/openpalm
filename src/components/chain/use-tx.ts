'use client';

import { useCallback, useRef, useState } from 'react';
import type { ChainError, Result, TxStage } from '@/lib/chain/types';
import { adapterLoadError } from '@/lib/ui/chain';

export type TxState<T> =
  | { phase: 'idle' }
  | { phase: 'running'; stage: TxStage | null }
  | { phase: 'done'; value: T }
  | { phase: 'failed'; error: ChainError };

/** Runs one adapter operation and tracks its stages. */
export function useTx<T>() {
  const [state, setState] = useState<TxState<T>>({ phase: 'idle' });
  const busy = useRef(false);

  const run = useCallback(async (op: (onStage: (s: TxStage) => void) => Promise<Result<T>>): Promise<Result<T>> => {
    if (busy.current) return { ok: false, error: { code: 'UNKNOWN', message: 'A transaction is already in progress.' } };
    busy.current = true;
    setState({ phase: 'running', stage: null });
    try {
      const r = await op((stage) => setState({ phase: 'running', stage }));
      setState(r.ok ? { phase: 'done', value: r.value } : { phase: 'failed', error: r.error });
      return r;
    } catch (e) {
      const error = adapterLoadError(e);
      setState({ phase: 'failed', error });
      return { ok: false, error };
    } finally {
      busy.current = false;
    }
  }, []);

  const reset = useCallback(() => setState({ phase: 'idle' }), []);
  return { state, run, reset, running: state.phase === 'running' };
}
