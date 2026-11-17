// Celestia blob publisher (behind OFFER_DA=celestia). UNTESTED against a real
// node: this machine has no Celestia light node and no TIA. The request shape
// follows celestia-node's JSON-RPC `blob.Submit` (node API v0.x):
//
//   { jsonrpc: '2.0', id, method: 'blob.Submit',
//     params: [[{ namespace: <base64 29 bytes>, data: <base64>, share_version: 0 }], { gas_price: -1 }] }
//   → result: <height:number>
//
// then `blob.Get(height, namespace, commitment)` can verify. We compute the
// commitment client-side only if the node returns it; otherwise the ref is
// 'celestia:<height>/<sha256 of bytes>' (content address, NOT a share commitment).
// Env: CELESTIA_RPC_URL (http://127.0.0.1:26658), CELESTIA_AUTH_TOKEN (node JWT).
import { createHash } from 'node:crypto';
import { MN_SWAP_V1_NAMESPACE_HEX } from './namespace';
import type { OfferPublisher } from './types';

export function celestiaPublisher(env: NodeJS.ProcessEnv): OfferPublisher {
  const url = env.CELESTIA_RPC_URL?.trim() || '';
  const token = env.CELESTIA_AUTH_TOKEN?.trim() || '';
  const namespaceB64 = Buffer.from(MN_SWAP_V1_NAMESPACE_HEX, 'hex').toString('base64');
  const timeoutMs = Math.max(1000, Number(env.CELESTIA_TIMEOUT_MS ?? 20_000) || 20_000);

  return {
    name: 'celestia',
    status() {
      if (!url) return { configured: false, detail: 'OFFER_DA=celestia but CELESTIA_RPC_URL is unset' };
      return { configured: true, detail: 'celestia blob.Submit (unverified against a live node)' };
    },
    async publish(bytes) {
      if (!url) throw new Error('CELESTIA_RPC_URL is not configured');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'blob.Submit',
            params: [[{ namespace: namespaceB64, data: Buffer.from(bytes).toString('base64'), share_version: 0 }], { gas_price: -1 }],
          }),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`celestia HTTP ${res.status}`);
        const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
        if (body.error) throw new Error(`celestia: ${(body.error.message ?? 'rpc error').slice(0, 200)}`);
        const height = typeof body.result === 'number' ? body.result : Number(body.result);
        if (!Number.isFinite(height) || height <= 0) throw new Error('celestia: no height in blob.Submit result');
        const contentHash = createHash('sha256').update(bytes).digest('hex');
        return { ref: `celestia:${height}/${contentHash}`, provider: 'celestia' as const };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
