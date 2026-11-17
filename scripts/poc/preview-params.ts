// Live ledger parameters from the Preview indexer (never hardcoded).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LedgerParameters } from '@midnight-ntwrk/ledger-v8';

export interface LiveParams {
  params: LedgerParameters;
  height: number;
  blockHash: string;
  blockTime: string;
  globalTtlSeconds: number | null;
  txByteLimit: number | null;
  blockLimits: Record<string, string>;
}

export async function gql<T>(indexer: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (body.errors?.length) throw new Error(`indexer: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.data as T;
}

/**
 * Last Preview ledger parameters that ledger-v8 8.1.2 can decode
 * (format ledger-parameters[v5]), captured by effectstream/zswap-offerfiles-kernel
 * from https://indexer.preview.midnight.network block 1043071 on 2026-09-27
 * (sha256 1e8997ee…). Used ONLY when the live blob is in a newer format.
 */
export function ledger8PreviewSnapshot(): LedgerParameters {
  const hex = readFileSync(path.join(process.cwd(), 'scripts', 'poc', 'preview-ledger8-params.hex'), 'utf8').trim();
  return LedgerParameters.deserialize(Buffer.from(hex, 'hex'));
}

export async function liveParams(indexer: string): Promise<LiveParams & { source: string; liveFormat: string; liveDecodeError?: string }> {
  const d = await gql<{ block: { height: number; hash: string; timestamp: number; ledgerParameters: string } }>(
    indexer,
    '{ block { height hash timestamp ledgerParameters } }',
  );
  const blob = Buffer.from(d.block.ledgerParameters, 'hex');
  const liveFormat = /^midnight:[a-z-]+\[v\d+\]/.exec(blob.subarray(0, 40).toString('latin1'))?.[0] ?? 'unknown';
  let params: LedgerParameters;
  let source = `live block ${d.block.height}`;
  let liveDecodeError: string | undefined;
  try {
    params = LedgerParameters.deserialize(blob);
  } catch (e) {
    liveDecodeError = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    params = ledger8PreviewSnapshot();
    source = 'FALLBACK: Preview Ledger-8 snapshot 2026-09-27 (block 1043071); live params are a newer format';
  }
  const text = params.toString();
  const ttl = /global_ttl:\s*Duration\(\s*(\d+)/.exec(text);
  const lim = /transaction_byte_limit:\s*(\d+)/.exec(text);
  const blk = /block_limits:\s*SyntheticCost\s*\{([^}]*)\}/.exec(text);
  const blockLimits: Record<string, string> = {};
  for (const m of (blk?.[1] ?? '').matchAll(/(\w+):\s*([^,\n]+),/g)) blockLimits[m[1]!] = m[2]!.trim();
  return {
    source,
    liveFormat,
    ...(liveDecodeError ? { liveDecodeError } : {}),
    params,
    height: d.block.height,
    blockHash: d.block.hash,
    blockTime: new Date(d.block.timestamp).toISOString(),
    globalTtlSeconds: ttl ? Number(ttl[1]) : null,
    txByteLimit: lim ? Number(lim[1]) : null,
    blockLimits,
  };
}
