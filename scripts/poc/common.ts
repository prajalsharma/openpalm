// Shared helpers for scripts/poc/*. Run from the repo root:
//   npx tsx scripts/poc/<n>-<name>.ts
// Every script prints ONE JSON result block (between RESULT>>> and <<<RESULT),
// appends it to scripts/poc/out/results.jsonl, and exits non-zero on failure.
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { rawTokenType } from '@midnight-ntwrk/ledger-v8';
import { getMidnightConfig, type NetworkConfig } from '../../src/lib/midnight/config';
import { TUSD_DOMAIN, pad32 } from '../../src/lib/midnight/encoding';
import { readEnvKey } from '../../src/lib/midnight/wallet/node';

export const ROOT = process.cwd();
export const ENV_FILE = path.join(ROOT, '.env.local');
export const OUT_DIR = path.join(ROOT, 'scripts', 'poc', 'out');

export function previewConfig(): NetworkConfig {
  return getMidnightConfig({ network: (process.env.MIDNIGHT_NETWORK as 'preview') ?? 'preview' });
}

export function tusdColor(): string | null {
  const addr = (process.env.NEXT_PUBLIC_TUSD_ADDRESS || readEnvKey(ENV_FILE, 'NEXT_PUBLIC_TUSD_ADDRESS')).trim();
  return /^[0-9a-f]{64}$/i.test(addr) ? rawTokenType(pad32(TUSD_DOMAIN), addr.toLowerCase()) : null;
}

export const jsonSafe = (v: unknown) =>
  JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x instanceof Uint8Array ? `<${x.length} bytes>` : x)));

export async function run(name: string, body: () => Promise<Record<string, unknown>>): Promise<void> {
  const started = new Date().toISOString();
  let result: Record<string, unknown>;
  let code = 0;
  try {
    result = { experiment: name, ok: true, started, finished: '', ...(await body()) };
  } catch (e) {
    code = 1;
    result = { experiment: name, ok: false, started, finished: '', error: e instanceof Error ? e.message : String(e), at: e instanceof Error ? e.stack?.split('\n').slice(1, 3).join(' | ') : undefined };
  }
  if (result.ok === false) code = 1;
  result.finished = new Date().toISOString();
  const out = jsonSafe(result);
  mkdirSync(OUT_DIR, { recursive: true });
  appendFileSync(path.join(OUT_DIR, 'results.jsonl'), JSON.stringify(out) + '\n');
  console.log('RESULT>>>\n' + JSON.stringify(out, null, 2) + '\n<<<RESULT');
  process.exit(code);
}

export const sha = (b: Uint8Array) => require_sha(b);
import { createHash } from 'node:crypto';
function require_sha(b: Uint8Array): string {
  return createHash('sha256').update(b).digest('hex');
}
