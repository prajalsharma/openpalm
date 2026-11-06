import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  confirmationFor,
  decodeEntryPoint,
  fetchContractActions,
  lookupTransaction,
  parseTransaction,
  TX_BY_HASH_QUERY,
} from '@/server/indexer/client';
import { factsFromActions, factsFromTransaction, writeChainFacts } from '@/server/indexer/sync';
import { reportTransaction } from '@/server/transactions';
import { FakeSupabase } from './fake-supabase';

const K = (b: string) => b.repeat(32);
const ADDR = K('ad');
const endpoints = { network: 'undeployed' as const, http: 'http://indexer.test/api/v4/graphql', ws: 'ws://indexer.test/ws' };

function rawTx(hash: string, actions: { __typename: string; address: string; entryPoint?: string }[], status = 'SUCCESS', height = 50) {
  return { hash, block: { height, timestamp: 1_790_000_000 }, contractActions: actions, transactionResult: { status } };
}

afterEach(() => vi.unstubAllGlobals());

describe('indexer parsing', () => {
  it('decodes entry points given as names or hex-encoded utf8', () => {
    expect(decodeEntryPoint('approveMilestone').circuit).toBe('approveMilestone');
    expect(decodeEntryPoint(Buffer.from('refundContribution').toString('hex')).circuit).toBe('refundContribution');
    expect(decodeEntryPoint('somethingElse').circuit).toBeNull();
    expect(decodeEntryPoint(null).circuit).toBeNull();
  });

  it('parses transactions and maps result status conservatively', () => {
    const t = parseTransaction(rawTx(K('AA'), [{ __typename: 'ContractDeploy', address: ADDR.toUpperCase() }]))!;
    expect(t).toMatchObject({ txHash: K('aa'), blockHeight: 50, resultStatus: 'SUCCESS' });
    expect(t.actions[0]).toEqual({ kind: 'deploy', address: ADDR, entryPoint: null, circuit: 'deploy' });
    expect(confirmationFor('SUCCESS')).toBe('finalized');
    expect(confirmationFor(null)).toBe('finalized');
    expect(confirmationFor('FAILURE')).toBe('failed');
    expect(confirmationFor('PARTIAL_SUCCESS')).toBe('failed');
    expect(parseTransaction({ hash: K('aa') })).toBeNull();
  });

  it('facts only include actions on the campaign contract with known circuits', () => {
    const t = parseTransaction(
      rawTx(K('bb'), [
        { __typename: 'ContractCall', address: ADDR, entryPoint: 'submitContribution' },
        { __typename: 'ContractCall', address: K('99'), entryPoint: 'mint' },
        { __typename: 'ContractCall', address: ADDR, entryPoint: 'unknownThing' },
      ]),
    )!;
    expect(factsFromTransaction(t, ADDR).map((f) => f.circuit)).toEqual(['submitContribution']);
  });
});

describe('lookupTransaction (HTTP GraphQL)', () => {
  it('posts the real schema query with a TransactionOffset and parses the result', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.query).toBe(TX_BY_HASH_QUERY);
      expect(body.variables).toEqual({ offset: { hash: K('cc') } });
      return new Response(JSON.stringify({ data: { transactions: [rawTx(K('cc'), [{ __typename: 'ContractCall', address: ADDR, entryPoint: 'finalizeFunding' }])] } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await lookupTransaction(K('cc'), { endpoints });
    expect(r.ok && r.value?.actions[0]?.circuit).toBe('finalizeFunding');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('returns null when the indexer does not know the tx, error on GraphQL errors/HTTP failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: { transactions: [] } }))));
    expect(await lookupTransaction(K('cc'), { endpoints })).toEqual({ ok: true, value: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: 'boom' }] }))));
    expect((await lookupTransaction(K('cc'), { endpoints })).ok).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad', { status: 502 })));
    expect((await lookupTransaction(K('cc'), { endpoints })).ok).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect(await lookupTransaction(K('cc'), { endpoints })).toMatchObject({ ok: false, error: { code: 'INDEXER_UNAVAILABLE' } });
    expect(await lookupTransaction(K('cc'), { endpoints: null })).toMatchObject({ ok: false, error: { code: 'NOT_CONFIGURED' } });
  });
});

describe('fetchContractActions (graphql-transport-ws subscription)', () => {
  class FakeWS {
    static last: FakeWS;
    readonly OPEN = 1;
    readyState = 1;
    sent: { type: string; payload?: { variables?: unknown } }[] = [];
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    onerror?: () => void;
    onclose?: () => void;
    constructor(public url: string, public protocol: string) {
      FakeWS.last = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(s: string) {
      const msg = JSON.parse(s);
      this.sent.push(msg);
      if (msg.type === 'connection_init') queueMicrotask(() => this.emit({ type: 'connection_ack' }));
      if (msg.type === 'subscribe') {
        queueMicrotask(() => {
          this.emit({ type: 'next', id: '1', payload: { data: { contractActions: { __typename: 'ContractDeploy', address: ADDR, transaction: rawTx(K('01'), [], 'SUCCESS', 10) } } } });
          this.emit({ type: 'next', id: '1', payload: { data: { contractActions: { __typename: 'ContractCall', address: ADDR, entryPoint: 'submitContribution', transaction: rawTx(K('02'), [], 'SUCCESS', 11) } } } });
          this.emit({ type: 'next', id: '1', payload: { data: { contractActions: { __typename: 'ContractCall', address: ADDR, entryPoint: 'submitContribution', transaction: rawTx(K('03'), [], 'FAILURE', 12) } } } });
        });
      }
    }
    emit(m: unknown) {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
    close() {
      this.readyState = 3;
    }
  }

  it('subscribes from the cursor height and stops at the latest known tx', async () => {
    const r = await fetchContractActions(ADDR, 10, K('03'), { endpoints, WebSocketImpl: FakeWS as unknown as typeof WebSocket, timeoutMs: 2000 });
    expect(FakeWS.last.protocol).toBe('graphql-transport-ws');
    const sub = FakeWS.last.sent.find((m) => m.type === 'subscribe');
    expect(sub?.payload?.variables).toEqual({ address: ADDR, offset: { height: 10 } });
    expect(r.ok && r.value.complete).toBe(true);
    const facts = factsFromActions(r.ok ? r.value.actions : [], ADDR);
    expect(facts.map((f) => [f.circuit, f.blockHeight, f.resultStatus])).toEqual([
      ['deploy', 10, 'SUCCESS'],
      ['submitContribution', 11, 'SUCCESS'],
      ['submitContribution', 12, 'FAILURE'],
    ]);
  });

  it('returns a partial batch on timeout', async () => {
    const r = await fetchContractActions(ADDR, 10, K('77'), { endpoints, WebSocketImpl: FakeWS as unknown as typeof WebSocket, timeoutMs: 50 });
    expect(r.ok && r.value.complete).toBe(false);
    expect(r.ok && r.value.actions.length).toBe(3);
  });
});

describe('writeChainFacts (idempotent upserts)', () => {
  it('flips a pending client row to finalized, keeps milestone_position, no duplicate audit events', async () => {
    const db = new FakeSupabase();
    db.table('transactions').push({ id: 't1', campaign_id: 'c1', tx_hash: K('02'), circuit_name: 'submitContribution', confirmation_status: 'pending', source: 'client', milestone_position: 1, block_height: null });
    const facts = [{ txHash: K('02'), circuit: 'submitContribution' as const, blockHeight: 11, blockTimestamp: 1_790_000_000, resultStatus: 'SUCCESS' as const }];
    await writeChainFacts(db as unknown as SupabaseClient, 'c1', facts);
    await writeChainFacts(db as unknown as SupabaseClient, 'c1', facts);
    expect(db.table('transactions')).toHaveLength(1);
    expect(db.table('transactions')[0]).toMatchObject({ confirmation_status: 'finalized', source: 'indexer', block_height: 11, milestone_position: 1 });
    expect(db.table('audit_events')).toHaveLength(1);
    expect(db.table('audit_events')[0]).toMatchObject({ event_type: 'chain.submitContribution', tx_hash: K('02') });
  });
});

describe('reportTransaction (POST /api/transactions logic)', () => {
  const setup = () => {
    const db = new FakeSupabase();
    db.table('campaigns').push({ id: 'c1', contract_address: ADDR, app_status: 'live' }, { id: 'c2', contract_address: K('bd'), app_status: 'live' }, { id: 'c3', contract_address: null, app_status: 'draft' });
    return db;
  };
  const notFound = vi.fn(async () => ({ ok: true as const, value: null }));

  it('stores an unknown tx as pending and is idempotent', async () => {
    const db = setup();
    const admin = db as unknown as SupabaseClient;
    const a = await reportTransaction({ campaignId: 'c1', txHash: K('0a'), circuit: 'submitContribution', milestonePosition: 2 }, { admin, reporterId: 'u1', lookup: notFound });
    expect(a.created).toBe(true);
    expect(a.transaction).toMatchObject({ confirmationStatus: 'pending', milestonePosition: 2, blockHeight: null });
    const b = await reportTransaction({ campaignId: 'c1', txHash: K('0a'), circuit: 'submitContribution' }, { admin, reporterId: null, lookup: notFound });
    expect(b.created).toBe(false);
    expect(db.table('transactions')).toHaveLength(1);
    expect(db.table('transactions')[0]!.reported_by).toBe('u1');
  });

  it('finalizes inline only when the indexer shows that circuit on that contract', async () => {
    const db = setup();
    const admin = db as unknown as SupabaseClient;
    const found = vi.fn(async () => ({ ok: true as const, value: parseTransaction(rawTx(K('0b'), [{ __typename: 'ContractCall', address: ADDR, entryPoint: 'approveMilestone' }], 'SUCCESS', 99)) }));
    const r = await reportTransaction({ campaignId: 'c1', txHash: K('0b'), circuit: 'approveMilestone', milestonePosition: 0 }, { admin, reporterId: null, lookup: found });
    expect(r.transaction).toMatchObject({ confirmationStatus: 'finalized', blockHeight: 99, milestonePosition: 0 });
    expect(db.table('audit_events')).toHaveLength(1);
  });

  it('rejects a tx that the indexer shows calling another contract or circuit', async () => {
    const db = setup();
    const admin = db as unknown as SupabaseClient;
    const other = vi.fn(async () => ({ ok: true as const, value: parseTransaction(rawTx(K('0c'), [{ __typename: 'ContractCall', address: K('bd'), entryPoint: 'approveMilestone' }])) }));
    await expect(reportTransaction({ campaignId: 'c1', txHash: K('0c'), circuit: 'approveMilestone' }, { admin, reporterId: null, lookup: other })).rejects.toMatchObject({ status: 422 });
    await expect(reportTransaction({ campaignId: 'c2', txHash: K('0c'), circuit: 'rejectMilestone' }, { admin, reporterId: null, lookup: other })).rejects.toMatchObject({ status: 422 });
    expect(db.table('transactions')).toHaveLength(0);
  });

  it('indexer down → pending (never finalized without evidence)', async () => {
    const db = setup();
    const down = vi.fn(async () => ({ ok: false as const, error: { code: 'INDEXER_UNAVAILABLE' as const, message: 'x' } }));
    const r = await reportTransaction({ campaignId: 'c1', txHash: K('0d'), circuit: 'refundContribution' }, { admin: db as unknown as SupabaseClient, reporterId: null, lookup: down });
    expect(r.transaction.confirmationStatus).toBe('pending');
  });

  it('refuses non-live campaigns, mints, and hashes already filed under another campaign', async () => {
    const db = setup();
    const admin = db as unknown as SupabaseClient;
    await expect(reportTransaction({ campaignId: 'c3', txHash: K('0e'), circuit: 'submitContribution' }, { admin, reporterId: null, lookup: notFound })).rejects.toMatchObject({ status: 404 });
    await expect(reportTransaction({ campaignId: 'zz', txHash: K('0e'), circuit: 'submitContribution' }, { admin, reporterId: null, lookup: notFound })).rejects.toMatchObject({ status: 404 });
    await expect(reportTransaction({ campaignId: 'c1', txHash: K('0e'), circuit: 'mint' }, { admin, reporterId: null, lookup: notFound })).rejects.toMatchObject({ status: 422 });
    await reportTransaction({ campaignId: 'c1', txHash: K('0f'), circuit: 'submitContribution' }, { admin, reporterId: null, lookup: notFound });
    await expect(reportTransaction({ campaignId: 'c2', txHash: K('0f'), circuit: 'submitContribution' }, { admin, reporterId: null, lookup: notFound })).rejects.toMatchObject({ status: 409 });
  });
});
