// Liveness source (SEAM, docs/AGENT_OWNERSHIP.md):
//   checkNullifiers(nullifiers) → Map<Hex, { spent, txHash? }>
//   isRootRecent(root)          → boolean
//   globalTtl()                 → measured from the network, with an explicit flag
//
// Where the evidence comes from (Midnight indexer GraphQL v4, schema shipped in
// @midnight-ntwrk/midnight-js-indexer-public-data-provider/dist/gen/graphql.d.ts):
//
//   * There is NO "is this nullifier spent?" query. Spends are visible as
//     `RegularTransaction.zswapLedgerEvents[].raw`, hex-serialized ledger
//     `Event`s whose content is `{ tag: 'zswapInput', nullifier }` (ledger-v8
//     EventDetails). We mirror them with the `blocks(offset)` subscription into
//     `spent_nullifiers` (permanent) — syncChain() below — and answer
//     checkNullifiers from that mirror. The mirror's height is reported by
//     /v1/health so a stale mirror is visible, never silent.
//   * Roots: `RegularTransaction.merkleTreeRoot` (older alias; newer indexers
//     call it `zswapMerkleTreeRoot`) is the post-tx coin-tree root, i.e. an
//     entry of the ledger's `past_roots`. Mirrored into `known_roots` with the
//     block time in which the root was last current.
//   * Root window: on ledger 8 the zswap crate prunes `past_roots` after a
//     HARDCODED 3600 s (midnight-ledger zswap/src/ledger.rs, verified by the
//     zswap-offerfiles-kernel research); it is not a chain parameter, so it
//     cannot be measured — ROOT_WINDOW_SECONDS env overrides, flagged as such.
//   * global_ttl (intent TTL bound): read from the latest block's
//     `ledgerParameters` hex → ledger-v9 LedgerParameters.deserialize (Ledger 9, format ledger-parameters[v8]) →
//     toString() exposes `global_ttl: Duration(<seconds>)`. That is measured.
//     Without an indexer: OFFER_TTL_SECONDS env, flagged measured=false.
//
// No chain fact is ever fabricated: an unreachable indexer yields `unknown`,
// and the state machine fails closed (ROOT_PENDING), never LIVE.
import type { Hex } from '@/lib/chain/types';
import { getIndexerEndpoints, type IndexerEndpoints } from '@/server/indexer/config';
import type { OfferStore } from './store';

export interface NullifierCheck {
  spent: boolean;
  txHash?: Hex;
  blockHeight?: number;
  /** true when the mirror could be consulted (false ⇒ result is 'unknown', treated as not-live by callers that need certainty). */
  known: boolean;
}

export interface TtlInfo {
  seconds: number;
  measured: boolean;
  source: 'ledger-parameters' | 'env' | 'default';
  observedAtBlock: number | null;
  note?: string;
}

export interface RootWindowInfo {
  seconds: number;
  measured: false;
  source: 'env' | 'ledger8-hardcoded';
}

export interface ChainHead {
  height: number;
  timestamp: number | null;
}

export interface LivenessSource {
  checkNullifiers(nullifiers: readonly Hex[]): Promise<Map<Hex, NullifierCheck>>;
  isRootRecent(root: string, now?: number): Promise<boolean>;
  /** Last block time (ms) in which the root was current, or null if never seen. */
  rootLastSeen(root: string): Promise<number | null>;
  globalTtl(): Promise<TtlInfo>;
  rootWindow(): RootWindowInfo;
  /** Height of the mirrored chain (cursor), null if nothing was mirrored yet. */
  mirrorHeight(): Promise<number | null>;
  chainHead(): Promise<ChainHead | null>;
}

export const CHAIN_CURSOR = 'chain_blocks';
export const DEFAULT_ROOT_WINDOW_SECONDS = 3600;
export const DEFAULT_OFFER_TTL_SECONDS = 3600;

export function rootWindowFromEnv(env: NodeJS.ProcessEnv = process.env): RootWindowInfo {
  const n = Number.parseInt(env.ROOT_WINDOW_SECONDS ?? '', 10);
  if (Number.isFinite(n) && n > 0) return { seconds: n, measured: false, source: 'env' };
  return { seconds: DEFAULT_ROOT_WINDOW_SECONDS, measured: false, source: 'ledger8-hardcoded' };
}

export function ttlFromEnv(env: NodeJS.ProcessEnv = process.env): TtlInfo {
  const n = Number.parseInt(env.OFFER_TTL_SECONDS ?? '', 10);
  if (Number.isFinite(n) && n > 0) return { seconds: n, measured: false, source: 'env', observedAtBlock: null, note: 'unmeasured: OFFER_TTL_SECONDS' };
  return {
    seconds: DEFAULT_OFFER_TTL_SECONDS,
    measured: false,
    source: 'default',
    observedAtBlock: null,
    note: 'unmeasured: indexer unavailable, using ledger initial parameters value',
  };
}

export const canonicalRoot = (r: string): string => r.trim().toLowerCase().replace(/^0x/, '');

// ───────── GraphQL ─────────

export const LATEST_BLOCK_QUERY = /* GraphQL */ `
  query OPENPALM_LATEST_BLOCK {
    block { height timestamp ledgerParameters }
  }`;

export function blocksSubscription(rootField: 'merkleTreeRoot' | 'zswapMerkleTreeRoot'): string {
  return /* GraphQL */ `
  subscription OPENPALM_BLOCKS($offset: BlockOffset) {
    blocks(offset: $offset) {
      height
      timestamp
      transactions {
        __typename
        hash
        ... on RegularTransaction {
          ${rootField}
          transactionResult { status }
          zswapLedgerEvents { id raw }
        }
      }
    }
  }`;
}

export type GqlResult<T> = { ok: true; value: T } | { ok: false; error: { code: 'INDEXER_UNAVAILABLE' | 'NOT_CONFIGURED' | 'TIMEOUT'; message: string } };

async function gqlHttp<T>(endpoints: IndexerEndpoints, query: string, variables: Record<string, unknown>, timeoutMs: number): Promise<GqlResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(endpoints.http, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: `indexer HTTP ${res.status}` } };
    const body = (await res.json()) as { data?: T; errors?: { message?: string }[] };
    if (body.errors?.length) return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: (body.errors[0]?.message ?? 'graphql error').slice(0, 200) } };
    if (!body.data) return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'empty indexer response' } };
    return { ok: true, value: body.data };
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return { ok: false, error: aborted ? { code: 'TIMEOUT', message: 'indexer timed out' } : { code: 'INDEXER_UNAVAILABLE', message: 'indexer unreachable' } };
  } finally {
    clearTimeout(timer);
  }
}

/** Parse `global_ttl: Duration(<n>` out of LedgerParameters.toString(). Exported for tests. */
export function parseGlobalTtl(paramsText: string): number | null {
  const m = paramsText.match(/global_ttl:\s*Duration\(\s*(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Latest block + measured global_ttl from its ledgerParameters. */
export async function measureGlobalTtl(opts: { endpoints?: IndexerEndpoints | null; timeoutMs?: number } = {}): Promise<{ ttl: TtlInfo; head: ChainHead | null }> {
  const endpoints = opts.endpoints === undefined ? getIndexerEndpoints() : opts.endpoints;
  if (!endpoints) return { ttl: ttlFromEnv(), head: null };
  const r = await gqlHttp<{ block?: { height?: number; timestamp?: number; ledgerParameters?: string } | null }>(endpoints, LATEST_BLOCK_QUERY, {}, opts.timeoutMs ?? 6000);
  if (!r.ok || !r.value.block || typeof r.value.block.height !== 'number') return { ttl: ttlFromEnv(), head: null };
  const head: ChainHead = { height: r.value.block.height, timestamp: typeof r.value.block.timestamp === 'number' ? r.value.block.timestamp : null };
  const hex = r.value.block.ledgerParameters;
  if (!hex) return { ttl: { ...ttlFromEnv(), note: 'unmeasured: block has no ledgerParameters' }, head };
  try {
    const { LedgerParameters } = await import('@midnightntwrk/ledger-v9');
    const params = LedgerParameters.deserialize(Uint8Array.from(Buffer.from(hex.replace(/^0x/, ''), 'hex')));
    const seconds = parseGlobalTtl(params.toString());
    if (seconds === null) return { ttl: { ...ttlFromEnv(), note: 'unmeasured: global_ttl not found in ledger parameters' }, head };
    return { ttl: { seconds, measured: true, source: 'ledger-parameters', observedAtBlock: head.height }, head };
  } catch (e) {
    return { ttl: { ...ttlFromEnv(), note: `unmeasured: ledger parameters undecodable (${e instanceof Error ? e.message.slice(0, 80) : 'error'})` }, head };
  }
}

// ───────── Chain mirror sync (blocks subscription) ─────────

export interface ChainSyncResult {
  ok: boolean;
  fromHeight: number;
  toHeight: number;
  blocks: number;
  spentNullifiers: number;
  roots: number;
  undecodableEvents: number;
  complete: boolean;
  error?: string;
}

interface RawBlock {
  height?: number;
  timestamp?: number;
  transactions?: {
    __typename?: string;
    hash?: string;
    merkleTreeRoot?: string;
    zswapMerkleTreeRoot?: string;
    transactionResult?: { status?: string } | null;
    zswapLedgerEvents?: { id?: number; raw?: string }[];
  }[];
}

type EventDecoder = (rawHex: string) => { tag: string; nullifier?: string } | null;

async function ledgerEventDecoder(): Promise<EventDecoder> {
  const { Event } = await import('@midnightntwrk/ledger-v9');
  return (rawHex) => {
    try {
      const ev = Event.deserialize(Uint8Array.from(Buffer.from(rawHex.replace(/^0x/, ''), 'hex')));
      const c = ev.content as { tag: string; nullifier?: unknown };
      return { tag: c.tag, nullifier: c.nullifier === undefined ? undefined : String(c.nullifier).toLowerCase().replace(/^0x/, '') };
    } catch {
      return null;
    }
  };
}

/** Pure: facts of one block. Exported for tests. */
export function factsFromBlock(
  b: RawBlock,
  decode: EventDecoder,
): { height: number; timestamp: number | null; spent: { nullifier: Hex; tx_hash: Hex | null; block_height: number; event_id: number | null }[]; roots: string[]; undecodable: number } | null {
  if (typeof b.height !== 'number') return null;
  const ts = typeof b.timestamp === 'number' ? b.timestamp : null;
  const spent: { nullifier: Hex; tx_hash: Hex | null; block_height: number; event_id: number | null }[] = [];
  const roots: string[] = [];
  let undecodable = 0;
  for (const t of b.transactions ?? []) {
    if (t.__typename && t.__typename !== 'RegularTransaction') continue;
    // Events are emitted only for applied parts, so they are spend evidence regardless of PARTIAL status;
    // a FAILURE applies nothing.
    if (t.transactionResult?.status === 'FAILURE') continue;
    const root = t.zswapMerkleTreeRoot ?? t.merkleTreeRoot;
    if (root) roots.push(canonicalRoot(root));
    for (const ev of t.zswapLedgerEvents ?? []) {
      if (!ev.raw) continue;
      const d = decode(ev.raw);
      if (!d) {
        undecodable++;
        continue;
      }
      if (d.tag === 'zswapInput' && d.nullifier && /^[0-9a-f]{64}$/.test(d.nullifier)) {
        spent.push({ nullifier: d.nullifier, tx_hash: t.hash ? t.hash.toLowerCase() : null, block_height: b.height, event_id: typeof ev.id === 'number' ? ev.id : null });
      }
    }
  }
  return { height: b.height, timestamp: ts, spent, roots, undecodable };
}

/**
 * Mirror blocks [cursor, head] into spent_nullifiers / known_roots via the
 * graphql-transport-ws `blocks` subscription. Stops at the head height known
 * when the sync started, at `maxBlocks`, or at `timeoutMs` (partial, cursor
 * still advanced — every write is idempotent so a rerun is safe).
 */
export async function syncChain(
  store: OfferStore,
  opts: { endpoints?: IndexerEndpoints | null; timeoutMs?: number; maxBlocks?: number; WebSocketImpl?: typeof WebSocket; decoder?: EventDecoder } = {},
): Promise<ChainSyncResult> {
  const endpoints = opts.endpoints === undefined ? getIndexerEndpoints() : opts.endpoints;
  const cursor = (await store.getCursor(CHAIN_CURSOR))?.position ?? 0;
  const base: ChainSyncResult = { ok: false, fromHeight: cursor, toHeight: cursor, blocks: 0, spentNullifiers: 0, roots: 0, undecodableEvents: 0, complete: false };
  if (!endpoints) return { ...base, error: 'indexer endpoint not configured' };
  const WS = opts.WebSocketImpl ?? globalThis.WebSocket;
  if (!WS) return { ...base, error: 'WebSocket is not available in this runtime' };

  const headR = await gqlHttp<{ block?: { height?: number } | null }>(endpoints, LATEST_BLOCK_QUERY, {}, 6000);
  if (!headR.ok || typeof headR.value.block?.height !== 'number') return { ...base, error: headR.ok ? 'no head block' : headR.error.message };
  const head = headR.value.block.height;
  if (head < cursor) return { ...base, ok: true, complete: true };
  const maxBlocks = Math.max(1, opts.maxBlocks ?? 2000);
  const stopAt = Math.min(head, cursor + maxBlocks - 1);
  const decode = opts.decoder ?? (await ledgerEventDecoder());

  return new Promise((resolve) => {
    let settled = false;
    let rootField: 'merkleTreeRoot' | 'zswapMerkleTreeRoot' = 'merkleTreeRoot';
    let retriedField = false;
    const res: ChainSyncResult = { ...base, ok: true };
    const pending: Promise<void>[] = [];
    let chain = Promise.resolve();
    const ws = new WS(endpoints.ws, 'graphql-transport-ws');

    const finish = (final: Partial<ChainSyncResult>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: '1', type: 'complete' }));
        ws.close();
      } catch {
        /* ignore */
      }
      void Promise.all(pending).then(() => resolve({ ...res, ...final }));
    };
    const timer = setTimeout(() => finish({ complete: false }), opts.timeoutMs ?? 30_000);
    const subscribe = () =>
      ws.send(JSON.stringify({ id: '1', type: 'subscribe', payload: { query: blocksSubscription(rootField), variables: { offset: { height: cursor } } } }));

    ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init', payload: {} }));
    ws.onerror = () => finish({ ok: res.blocks > 0, error: 'indexer websocket error' });
    ws.onclose = () => finish({ complete: false });
    ws.onmessage = (ev: MessageEvent) => {
      let msg: { type?: string; id?: string; payload?: unknown };
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'connection_ack':
          subscribe();
          break;
        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
        case 'next': {
          const data = (msg.payload as { data?: { blocks?: RawBlock }; errors?: { message?: string }[] }) ?? {};
          if (data.errors?.length) {
            const m = data.errors[0]?.message ?? '';
            if (!retriedField && /merkleTreeRoot/i.test(m)) {
              retriedField = true;
              rootField = rootField === 'merkleTreeRoot' ? 'zswapMerkleTreeRoot' : 'merkleTreeRoot';
              ws.send(JSON.stringify({ id: '1', type: 'complete' }));
              subscribe();
              return;
            }
            finish({ ok: res.blocks > 0, error: m.slice(0, 200) });
            return;
          }
          const facts = data.data?.blocks ? factsFromBlock(data.data.blocks, decode) : null;
          if (!facts) return;
          // Serialize writes so the cursor never runs ahead of the data.
          chain = chain.then(async () => {
            if (settled && facts.height > stopAt) return;
            const ts = facts.timestamp;
            const seenAt = ts ? new Date(ts * (ts < 1e12 ? 1000 : 1)).toISOString() : new Date().toISOString();
            await store.insertSpentNullifiers(facts.spent);
            await store.upsertKnownRoots(
              [...new Set(facts.roots)].map((root_hex) => ({ root_hex, first_seen_block: facts.height, last_seen_block: facts.height, last_seen_at: seenAt })),
            );
            await store.setCursor(CHAIN_CURSOR, facts.height, { lastBlockAt: seenAt, head });
            res.blocks++;
            res.spentNullifiers += facts.spent.length;
            res.roots += facts.roots.length;
            res.undecodableEvents += facts.undecodable;
            res.toHeight = facts.height;
            if (facts.height >= stopAt) finish({ complete: stopAt >= head });
          });
          pending.push(chain.catch((e) => finish({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'write failed' })));
          break;
        }
        case 'error':
          finish({ ok: res.blocks > 0, error: 'subscription rejected by indexer' });
          break;
        case 'complete':
          finish({ complete: false });
          break;
      }
    };
  });
}

// ───────── The seam implementation (DB mirror + measured ttl) ─────────

export interface LivenessOptions {
  endpoints?: IndexerEndpoints | null;
  env?: NodeJS.ProcessEnv;
  /** Cache the ttl measurement for this long (ms). */
  ttlCacheMs?: number;
}

export function createLiveness(store: OfferStore, opts: LivenessOptions = {}): LivenessSource {
  const env = opts.env ?? process.env;
  const window = rootWindowFromEnv(env);
  let ttlCache: { at: number; value: { ttl: TtlInfo; head: ChainHead | null } } | null = null;
  const measure = async () => {
    const now = Date.now();
    if (ttlCache && now - ttlCache.at < (opts.ttlCacheMs ?? 60_000)) return ttlCache.value;
    const value = await measureGlobalTtl({ endpoints: opts.endpoints });
    ttlCache = { at: now, value };
    return value;
  };
  return {
    async checkNullifiers(nullifiers) {
      const out = new Map<Hex, NullifierCheck>();
      const uniq = [...new Set(nullifiers.map((n) => n.toLowerCase()))];
      let spent: Map<Hex, { tx_hash: Hex | null; block_height: number | string | null }>;
      let known = true;
      try {
        spent = await store.spentNullifiers(uniq);
        // The mirror is only evidence once it has synced at least one block.
        known = ((await store.getCursor(CHAIN_CURSOR))?.position ?? 0) > 0;
      } catch {
        spent = new Map();
        known = false;
      }
      for (const n of uniq) {
        const s = spent.get(n);
        out.set(n, s ? { spent: true, known: true, txHash: s.tx_hash ?? undefined, blockHeight: s.block_height === null ? undefined : Number(s.block_height) } : { spent: false, known });
      }
      return out;
    },
    async rootLastSeen(root) {
      const r = (await store.knownRoots([canonicalRoot(root)])).get(canonicalRoot(root));
      return r ? Date.parse(r.last_seen_at) : null;
    },
    async isRootRecent(root, now = Date.now()) {
      const last = await this.rootLastSeen(root);
      return last !== null && last + window.seconds * 1000 > now;
    },
    async globalTtl() {
      return (await measure()).ttl;
    },
    rootWindow: () => window,
    async mirrorHeight() {
      const c = await store.getCursor(CHAIN_CURSOR);
      return c && c.position > 0 ? c.position : null;
    },
    async chainHead() {
      return (await measure()).head;
    },
  };
}
