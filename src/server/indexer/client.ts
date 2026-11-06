// Minimal Midnight indexer client for the backend.
//
// Field names come from the indexer v4 schema shipped with
// @midnight-ntwrk/midnight-js-indexer-public-data-provider (dist/gen/graphql.d.ts):
//   Query.transactions(offset: TransactionOffset!)  → [Transaction]
//   Query.contractAction(address, offset)            → latest ContractAction
//   Subscription.contractActions(address, offset: BlockOffset) → ContractAction stream
//   ContractCall.entryPoint, Transaction.hash/block{height,timestamp},
//   RegularTransaction.transactionResult{status: SUCCESS|PARTIAL_SUCCESS|FAILURE}
// There is no "list all actions" query, so history is read with the
// subscription from a block height and stopped once the latest known action
// has been delivered.
import type { CircuitName, ConfirmationStatusLike } from './types';
import { CIRCUIT_NAMES } from './types';
import { getIndexerEndpoints, type IndexerEndpoints } from './config';

export type { ConfirmationStatusLike } from './types';

export type IndexerResult<T> = { ok: true; value: T } | { ok: false; error: { code: 'INDEXER_UNAVAILABLE' | 'NOT_CONFIGURED' | 'TIMEOUT'; message: string } };

export type ResultStatus = 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILURE';

export interface IndexedContractAction {
  kind: 'deploy' | 'call' | 'update';
  address: string;
  entryPoint: string | null;
  /** Known OpenPalm circuit, or null (unknown entry point / contract update). */
  circuit: CircuitName | null;
}

export interface IndexedTransaction {
  txHash: string;
  blockHeight: number;
  blockTimestamp: number | null;
  resultStatus: ResultStatus | null;
  actions: IndexedContractAction[];
}

/** One contract action as delivered by the contractActions subscription. */
export interface IndexedAction extends IndexedContractAction {
  txHash: string;
  blockHeight: number;
  blockTimestamp: number | null;
  resultStatus: ResultStatus | null;
}

export const TX_BY_HASH_QUERY = /* GraphQL */ `
  query OPENPALM_TX_BY_HASH($offset: TransactionOffset!) {
    transactions(offset: $offset) {
      hash
      block { height timestamp }
      contractActions {
        __typename
        address
        ... on ContractCall { entryPoint }
      }
      ... on RegularTransaction { transactionResult { status } }
    }
  }`;

export const LATEST_ACTION_QUERY = /* GraphQL */ `
  query OPENPALM_LATEST_ACTION($address: HexEncoded!) {
    contractAction(address: $address) {
      transaction { hash block { height } }
    }
  }`;

export const ACTIONS_SUBSCRIPTION = /* GraphQL */ `
  subscription OPENPALM_CONTRACT_ACTIONS($address: HexEncoded!, $offset: BlockOffset) {
    contractActions(address: $address, offset: $offset) {
      __typename
      address
      ... on ContractCall { entryPoint }
      transaction {
        hash
        block { height timestamp }
        ... on RegularTransaction { transactionResult { status } }
      }
    }
  }`;

const HEX_RE = /^[0-9a-f]+$/i;

/** entryPoint may arrive as the plain circuit name or as hex-encoded UTF-8 bytes. */
export function decodeEntryPoint(raw: string | null | undefined): { entryPoint: string | null; circuit: CircuitName | null } {
  if (!raw) return { entryPoint: null, circuit: null };
  const known = (s: string) => ((CIRCUIT_NAMES as readonly string[]).includes(s) ? (s as CircuitName) : null);
  if (known(raw)) return { entryPoint: raw, circuit: known(raw) };
  const hex = raw.replace(/^0x/, '');
  if (hex.length % 2 === 0 && HEX_RE.test(hex)) {
    const text = Buffer.from(hex, 'hex').toString('utf8');
    if (known(text)) return { entryPoint: text, circuit: known(text) };
  }
  return { entryPoint: raw, circuit: null };
}

interface RawAction {
  __typename?: string;
  address?: string;
  entryPoint?: string | null;
  transaction?: RawTx;
}
interface RawTx {
  hash?: string;
  block?: { height?: number; timestamp?: number | null } | null;
  contractActions?: RawAction[];
  transactionResult?: { status?: string } | null;
}

function parseResultStatus(s: string | undefined): ResultStatus | null {
  return s === 'SUCCESS' || s === 'PARTIAL_SUCCESS' || s === 'FAILURE' ? s : null;
}

export function parseAction(a: RawAction): IndexedContractAction {
  const kind = a.__typename === 'ContractDeploy' ? 'deploy' : a.__typename === 'ContractUpdate' ? 'update' : 'call';
  if (kind === 'deploy') return { kind, address: (a.address ?? '').toLowerCase(), entryPoint: null, circuit: 'deploy' };
  if (kind === 'update') return { kind, address: (a.address ?? '').toLowerCase(), entryPoint: null, circuit: null };
  const { entryPoint, circuit } = decodeEntryPoint(a.entryPoint);
  return { kind, address: (a.address ?? '').toLowerCase(), entryPoint, circuit };
}

export function parseTransaction(t: RawTx): IndexedTransaction | null {
  if (!t.hash || typeof t.block?.height !== 'number') return null;
  return {
    txHash: t.hash.toLowerCase(),
    blockHeight: t.block.height,
    blockTimestamp: typeof t.block.timestamp === 'number' ? t.block.timestamp : null,
    resultStatus: parseResultStatus(t.transactionResult?.status),
    actions: (t.contractActions ?? []).map(parseAction),
  };
}

export function parseSubscriptionAction(a: RawAction): IndexedAction | null {
  const tx = a.transaction ? parseTransaction({ ...a.transaction, contractActions: [] }) : null;
  if (!tx) return null;
  return { ...parseAction(a), txHash: tx.txHash, blockHeight: tx.blockHeight, blockTimestamp: tx.blockTimestamp, resultStatus: tx.resultStatus };
}

/**
 * Map an indexed result to our confirmation status. Only SUCCESS counts as
 * finalized. PARTIAL_SUCCESS is treated as failed (conservative: we cannot
 * tell from the indexer which segment held the contract call; the UI reads
 * contract state from chain regardless). System transactions (no result) are
 * included in a block and have no fallible part → finalized.
 */
export function confirmationFor(status: ResultStatus | null): ConfirmationStatusLike {
  if (status === null || status === 'SUCCESS') return 'finalized';
  return 'failed';
}

async function gqlHttp<T>(endpoints: IndexerEndpoints, query: string, variables: Record<string, unknown>, timeoutMs: number): Promise<IndexerResult<T>> {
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
    if (body.errors?.length) {
      return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: (body.errors[0]?.message ?? 'graphql error').slice(0, 200) } };
    }
    if (!body.data) return { ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'empty indexer response' } };
    return { ok: true, value: body.data };
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    return { ok: false, error: aborted ? { code: 'TIMEOUT', message: 'indexer timed out' } : { code: 'INDEXER_UNAVAILABLE', message: 'indexer unreachable' } };
  } finally {
    clearTimeout(timer);
  }
}

/** Inline single-tx lookup (used by POST /api/transactions and the job). value=null → not indexed (yet). */
export async function lookupTransaction(
  txHash: string,
  opts: { timeoutMs?: number; endpoints?: IndexerEndpoints | null } = {},
): Promise<IndexerResult<IndexedTransaction | null>> {
  const endpoints = opts.endpoints === undefined ? getIndexerEndpoints() : opts.endpoints;
  if (!endpoints) return { ok: false, error: { code: 'NOT_CONFIGURED', message: 'indexer endpoint not configured' } };
  const r = await gqlHttp<{ transactions?: RawTx[] }>(endpoints, TX_BY_HASH_QUERY, { offset: { hash: txHash } }, opts.timeoutMs ?? 4000);
  if (!r.ok) return r;
  const txs = (r.value.transactions ?? []).map(parseTransaction).filter((t): t is IndexedTransaction => t !== null);
  // Several entries can share a hash only in pathological cases; prefer a successful one.
  const best = txs.find((t) => t.resultStatus === 'SUCCESS') ?? txs[0] ?? null;
  return { ok: true, value: best };
}

/** Does this indexed tx call `contractAddress` with `circuit`? */
export function txMatches(tx: IndexedTransaction, contractAddress: string, circuit: CircuitName): boolean {
  const addr = contractAddress.toLowerCase();
  return tx.actions.some((a) => a.address === addr && a.circuit === circuit);
}

export async function latestContractAction(
  address: string,
  opts: { timeoutMs?: number; endpoints?: IndexerEndpoints | null } = {},
): Promise<IndexerResult<{ txHash: string; blockHeight: number } | null>> {
  const endpoints = opts.endpoints === undefined ? getIndexerEndpoints() : opts.endpoints;
  if (!endpoints) return { ok: false, error: { code: 'NOT_CONFIGURED', message: 'indexer endpoint not configured' } };
  const r = await gqlHttp<{ contractAction?: { transaction?: { hash?: string; block?: { height?: number } } } | null }>(
    endpoints, LATEST_ACTION_QUERY, { address }, opts.timeoutMs ?? 8000,
  );
  if (!r.ok) return r;
  const t = r.value.contractAction?.transaction;
  if (!t?.hash || typeof t.block?.height !== 'number') return { ok: true, value: null };
  return { ok: true, value: { txHash: t.hash.toLowerCase(), blockHeight: t.block.height } };
}

/**
 * All contract actions for `address` from block `fromHeight` (inclusive) up to
 * and including the action in tx `untilTxHash`, via the graphql-transport-ws
 * subscription. Resolves with complete=false on timeout (partial batch).
 */
export function fetchContractActions(
  address: string,
  fromHeight: number,
  untilTxHash: string,
  opts: { timeoutMs?: number; endpoints?: IndexerEndpoints | null; WebSocketImpl?: typeof WebSocket } = {},
): Promise<IndexerResult<{ actions: IndexedAction[]; complete: boolean }>> {
  const endpoints = opts.endpoints === undefined ? getIndexerEndpoints() : opts.endpoints;
  if (!endpoints) return Promise.resolve({ ok: false, error: { code: 'NOT_CONFIGURED', message: 'indexer endpoint not configured' } });
  const WS = opts.WebSocketImpl ?? globalThis.WebSocket;
  if (!WS) return Promise.resolve({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'WebSocket is not available in this runtime (Node 22+ required)' } });
  const until = untilTxHash.toLowerCase();

  return new Promise((resolve) => {
    const actions: IndexedAction[] = [];
    let settled = false;
    const ws = new WS(endpoints.ws, 'graphql-transport-ws');
    const finish = (r: IndexerResult<{ actions: IndexedAction[]; complete: boolean }>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: '1', type: 'complete' }));
        ws.close();
      } catch {
        /* ignore */
      }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: true, value: { actions, complete: false } }), opts.timeoutMs ?? 30_000);

    ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init', payload: {} }));
    ws.onerror = () => finish({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'indexer websocket error' } });
    ws.onclose = () => finish({ ok: true, value: { actions, complete: false } });
    ws.onmessage = (ev: MessageEvent) => {
      let msg: { type?: string; id?: string; payload?: unknown };
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'connection_ack':
          ws.send(
            JSON.stringify({
              id: '1',
              type: 'subscribe',
              payload: { query: ACTIONS_SUBSCRIPTION, variables: { address, offset: { height: fromHeight } } },
            }),
          );
          break;
        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
        case 'next': {
          const data = (msg.payload as { data?: { contractActions?: RawAction }; errors?: { message?: string }[] }) ?? {};
          if (data.errors?.length) {
            finish({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: (data.errors[0]?.message ?? 'graphql error').slice(0, 200) } });
            return;
          }
          const a = data.data?.contractActions ? parseSubscriptionAction(data.data.contractActions) : null;
          if (a) {
            actions.push(a);
            if (a.txHash === until) finish({ ok: true, value: { actions, complete: true } });
          }
          break;
        }
        case 'error':
          finish({ ok: false, error: { code: 'INDEXER_UNAVAILABLE', message: 'subscription rejected by indexer' } });
          break;
        case 'complete':
          finish({ ok: true, value: { actions, complete: false } });
          break;
      }
    };
  });
}
