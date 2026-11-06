// Dev-only smoke panel for the chain adapter (rendered by /dev/chain-check).
// Proves the adapter bundle + ledger WASM load in a real browser.
'use client';

import { useEffect, useState } from 'react';
import { getChainAdapter } from './index';

type Line = { label: string; value: string };

export default function ChainCheck() {
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const out: Line[] = [];
    const push = (label: string, value: string) => {
      out.push({ label, value });
      if (!cancelled) setLines([...out]);
    };
    (async () => {
      const t0 = performance.now();
      const chain = await getChainAdapter();
      push('adapter loaded', `${Math.round(performance.now() - t0)} ms, network=${chain.network}`);
      push('isWalletAvailable()', String(chain.isWalletAvailable()));
      try {
        push('tokenColor()', chain.tokenColor());
      } catch (e) {
        push('tokenColor()', `error: ${(e as Error).message}`);
      }
      // Exercises the ledger WASM directly: roleKey runs the compiled pure circuit.
      const id = await chain.getOrCreateRoleIdentity('ab'.repeat(32), 'reviewer');
      push('roleKey via vault', `publicKey=${id.publicKey.slice(0, 16)}… (secret not shown)`);
      const bad = await chain.getCampaignState('not-an-address');
      push('getCampaignState(bad)', JSON.stringify(bad));
      const missing = await chain.getCampaignState('00'.repeat(32));
      push('getCampaignState(00…)', JSON.stringify(missing.ok ? { ok: true } : missing.error.code));
      const notConnected = await chain.finalizeFunding('00'.repeat(32));
      push('finalizeFunding (no wallet)', JSON.stringify(notConnected));
    })()
      .catch((e: unknown) => push('FAILED', e instanceof Error ? `${e.name}: ${e.message}` : String(e)))
      .finally(() => !cancelled && setDone(true));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main style={{ fontFamily: 'monospace', padding: 24 }}>
      <h1>Chain adapter check (dev only)</h1>
      <dl data-testid="chain-check" data-done={done ? 'yes' : 'no'}>
        {lines.map((l) => (
          <div key={l.label}>
            <dt style={{ fontWeight: 700 }}>{l.label}</dt>
            <dd data-label={l.label}>{l.value}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
