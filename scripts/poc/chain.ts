// Read-only Preview indexer helpers for the PoC (no wallet, no ledger decoding of v14 events).
import { WebSocket } from 'ws';
import { gql } from './preview-params';

export interface SpentHit { nullifier: string; transactionHash: string; blockHeight: number }

/** Spent-nullifier lookup via the indexer's shieldedNullifierTransactions subscription (bounded by toBlock). */
export function spentNullifiers(indexerWs: string, prefixes: string[], toBlock: number, idleMs = 6_000, max = 50): Promise<SpentHit[]> {
  return new Promise((resolve, reject) => {
    const hits: SpentHit[] = [];
    const ws = new WebSocket(indexerWs, 'graphql-transport-ws');
    let idle: NodeJS.Timeout | undefined;
    const done = () => {
      clearTimeout(idle);
      clearTimeout(hard);
      try { ws.close(); } catch { /* ignore */ }
      resolve(hits);
    };
    const bump = () => { clearTimeout(idle); idle = setTimeout(done, idleMs); };
    const hard = setTimeout(done, 90_000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'connection_init' })));
    ws.on('error', (e) => { clearTimeout(hard); reject(e); });
    ws.on('message', (m) => {
      const msg = JSON.parse(String(m)) as { type: string; payload?: { data?: { shieldedNullifierTransactions?: SpentHit }; errors?: unknown } };
      if (msg.type === 'connection_ack') {
        ws.send(JSON.stringify({ id: '1', type: 'subscribe', payload: {
          query: 'subscription($p:[HexEncoded!]!,$to:Int){ shieldedNullifierTransactions(nullifierPrefixes:$p, fromBlock:0, toBlock:$to) { nullifier transactionHash blockHeight } }',
          variables: { p: prefixes, to: toBlock } } }));
        bump();
      } else if (msg.type === 'next') {
        const h = msg.payload?.data?.shieldedNullifierTransactions;
        if (h) hits.push(h);
        if (msg.payload?.errors) { clearTimeout(hard); reject(new Error(JSON.stringify(msg.payload.errors).slice(0, 300))); }
        if (hits.length >= max) done(); else bump();
      } else if (msg.type === 'complete') done();
      else if (msg.type === 'error') { clearTimeout(hard); reject(new Error(JSON.stringify(msg.payload).slice(0, 300))); }
    });
  });
}

export async function tip(indexer: string) {
  return (await gql<{ block: { height: number; hash: string; timestamp: number; zswapMerkleTreeRoot: string } }>(indexer, '{ block { height hash timestamp zswapMerkleTreeRoot } }')).block;
}

/** Blocks [from, to] with root + time, 25 per request. */
export async function blockRoots(indexer: string, from: number, to: number) {
  const out: { height: number; timestamp: number; root: string }[] = [];
  for (let h = from; h <= to; h += 25) {
    const hs = Array.from({ length: Math.min(25, to - h + 1) }, (_, i) => h + i);
    const q = `{ ${hs.map((x) => `b${x}: block(offset:{height:${x}}) { height timestamp zswapMerkleTreeRoot }`).join(' ')} }`;
    const d = await gql<Record<string, { height: number; timestamp: number; zswapMerkleTreeRoot: string } | null>>(indexer, q);
    for (const x of hs) { const b = d[`b${x}`]; if (b) out.push({ height: b.height, timestamp: b.timestamp, root: b.zswapMerkleTreeRoot }); }
  }
  return out;
}
