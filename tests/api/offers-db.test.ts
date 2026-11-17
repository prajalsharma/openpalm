// Migrations 0004–0006 against real Postgres (PGlite): tables, RLS per role,
// evidence constraints (no LIVE/SETTLED without evidence), settle-once,
// immutable registered terms, no secret columns.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hex, pgError, seedCampaign, type Harness } from './harness';

let h: Harness;
let org: string;
let other: string;
let campaignId: string;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let n = 0;
async function insertOffer(opts: { status?: string; campaign?: string | null; proof?: boolean; settledTx?: string | null; batch?: string | null } = {}) {
  const id = sha(`offer-${n++}`);
  await h.sql(
    `insert into public.offers (offer_id, campaign_id, canonical_tx_sha256, raw_bytes, offer_bech32, network, gives, wants, size_bytes,
       status, proof_present, settled_tx_hash, settlement_batch_id)
     values ($1, $2, $1, '\\x6d69646e69676874'::bytea, 'swapoffer1qqqq', 'preview', '[]', '[]', 8, $3, $4, $5, $6)`,
    [id, opts.campaign === undefined ? campaignId : opts.campaign, opts.status ?? 'RECEIVED', opts.proof ?? true, opts.settledTx ?? null, opts.batch ?? null],
  );
  return id;
}

beforeAll(async () => {
  h = await createHarness();
  org = await h.createUser('org@example.org');
  other = await h.createUser('other@example.org');
  await h.setRole(org, 'organizer');
  campaignId = (await seedCampaign(h, org, { status: 'live' })).campaignId;
});
afterAll(async () => h.close());

describe('schema', () => {
  it('creates the offer tables and enums', async () => {
    const t = await h.sql<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema='public' and table_name = any($1) order by 1`,
      [['offers', 'offer_inputs', 'settlement_batches', 'settlements', 'attestations', 'spent_nullifiers', 'known_roots', 'offer_indexer_cursors', 'relay_submissions']],
    );
    expect(t.map((r) => r.table_name)).toHaveLength(9);
    const e = await h.sql<{ v: string }>(`select unnest(enum_range(null::public.offer_status))::text as v`);
    expect(e.map((r) => r.v)).toEqual(['RECEIVED', 'DECODING', 'VERIFYING', 'ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING', 'SETTLED', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED']);
  });

  it('adds registry terms to campaigns and keeps every escrow column', async () => {
    const cols = (await h.sql<{ column_name: string }>(`select column_name from information_schema.columns where table_schema='public' and table_name='campaigns'`)).map((r) => r.column_name);
    for (const c of ['funding_color', 'allocation_color', 'price_num', 'price_den', 'target_funding', 'min_pledge', 'max_pledge', 'self_serve_threshold', 'registry_address', 'campaign_registered_tx', 'allocation_symbol']) {
      expect(cols).toContain(c);
    }
    for (const legacy of ['contract_address', 'deploy_tx_hash', 'token_color', 'review_deadline']) expect(cols).toContain(legacy);
    const [c] = await h.sql<{ d: string }>(`select col_description('public.campaigns'::regclass, attnum) as d from pg_attribute where attrelid='public.campaigns'::regclass and attname='contract_address'`);
    expect(c!.d).toMatch(/^LEGACY escrow-v1/);
  });

  it('records mn-swap-v1 on every offer and requires offer_id = sha256 column equality', async () => {
    const id = await insertOffer();
    expect((await h.sql<{ namespace: string }>(`select namespace from public.offers where offer_id=$1`, [id]))[0]!.namespace).toBe('mn-swap-v1');
    expect(
      await pgError(() => h.sql(`insert into public.offers (offer_id, canonical_tx_sha256, raw_bytes, offer_bech32, network, size_bytes) values ($1, $2, '\\x00', 'swapoffer1qq', 'preview', 1)`, [hex('01'), hex('02')])),
    ).toMatch(/offers_id_is_sha256/);
    expect(await pgError(() => h.sql(`update public.offers set namespace='other' where offer_id=$1`, [id]))).toMatch(/check/);
  });
});

describe('evidence constraints', () => {
  it('LIVE requires a campaign and a proof', async () => {
    expect(await pgError(() => insertOffer({ status: 'LIVE', proof: false }))).toMatch(/offers_live_needs_evidence/);
    expect(await pgError(() => insertOffer({ status: 'LIVE', campaign: null }))).toMatch(/offers_live_needs_evidence/);
    expect(await pgError(() => insertOffer({ status: 'LIVE' }))).toBeNull();
  });

  it('SETTLED requires a settlement tx and batch', async () => {
    expect(await pgError(() => insertOffer({ status: 'SETTLED' }))).toMatch(/offers_settled_needs_tx/);
  });

  it('a batch is CONFIRMED only with tx + block; SUBMITTED needs a tx; numbers are unique per campaign', async () => {
    const ins = (num: number, status: string, tx: string | null, block: number | null) =>
      h.sql(`insert into public.settlement_batches (campaign_id, batch_number, total_funding, total_allocation, status, tx_hash, block_height) values ($1,$2,'10','10',$3,$4,$5)`, [campaignId, num, status, tx, block]);
    expect(await pgError(() => ins(1, 'CONFIRMED', hex('aa'), null))).toMatch(/confirmed_has_tx/);
    expect(await pgError(() => ins(1, 'SUBMITTED', null, null))).toMatch(/submitted_has_tx/);
    expect(await pgError(() => ins(1, 'PLANNED', null, null))).toBeNull();
    expect(await pgError(() => ins(1, 'PLANNED', null, null))).toMatch(/settlement_batches_campaign_number_key/);
  });

  it('an offer settles at most once', async () => {
    const [b] = await h.sql<{ id: string }>(`insert into public.settlement_batches (campaign_id, batch_number, total_funding, total_allocation) values ($1, 50, '1', '1') returning id`, [campaignId]);
    const [b2] = await h.sql<{ id: string }>(`insert into public.settlement_batches (campaign_id, batch_number, total_funding, total_allocation) values ($1, 51, '1', '1') returning id`, [campaignId]);
    const offer = await insertOffer({ status: 'LIVE' });
    await h.sql(`insert into public.settlements (batch_id, offer_id, funding_amount, allocation_amount) values ($1, $2, '1', '1')`, [b!.id, offer]);
    expect(await pgError(() => h.sql(`insert into public.settlements (batch_id, offer_id, funding_amount, allocation_amount) values ($1, $2, '1', '1')`, [b2!.id, offer]))).toMatch(/settlements_offer_key/);
  });

  it('one row per (offer, nullifier); a spent input needs the spending tx', async () => {
    const offer = await insertOffer();
    await h.sql(`insert into public.offer_inputs (offer_id, nullifier) values ($1, $2)`, [offer, hex('e1')]);
    expect(await pgError(() => h.sql(`insert into public.offer_inputs (offer_id, nullifier) values ($1, $2)`, [offer, hex('e1')]))).toMatch(/duplicate key/);
    expect(await pgError(() => h.sql(`update public.offer_inputs set liveness_status='spent' where offer_id=$1`, [offer]))).toMatch(/offer_inputs_spent_has_tx/);
  });

  it('relay log only allows the two relayable entry points', async () => {
    expect(await pgError(() => h.sql(`insert into public.relay_submissions (payload_sha256, entry_points, size_bytes) values ($1, '{settle}', 10)`, [hex('f1')]))).toMatch(/check/);
    expect(await pgError(() => h.sql(`insert into public.relay_submissions (payload_sha256, entry_points, size_bytes) values ($1, '{attest}', 10)`, [hex('f2')]))).toBeNull();
    expect(await pgError(() => h.sql(`update public.relay_submissions set status='submitted' where payload_sha256=$1`, [hex('f2')]))).toMatch(/relay_submitted_has_tx/);
  });
});

describe('campaign registry columns', () => {
  it('a registry campaign can be live without an escrow contract, but not without registry evidence', async () => {
    const draft = (await seedCampaign(h, org, { status: 'ready_to_deploy' })).campaignId;
    await h.sql(`update public.campaigns set metadata_hash=$2, organizer_key=$3, admin_key=$4 where id=$1`, [draft, hex('11'), hex('22'), hex('33')]);
    expect(await pgError(() => h.sql(`update public.campaigns set app_status='live' where id=$1`, [draft]))).toMatch(/campaigns_live_requires_chain/);
    expect(
      await pgError(() =>
        h.sql(`update public.campaigns set app_status='live', registry_address=$2, allocation_color=$3, funding_color=$4, campaign_registered_tx=$5 where id=$1`, [draft, hex('f0'), hex('ac'), hex('fc'), hex('7e')]),
      ),
    ).toBeNull();
    // Registered terms are immutable for everyone, even the service role.
    expect(await h.asService((q) => pgError(() => q(`update public.campaigns set price_num='2' where id=$1`, [draft])))).toMatch(/immutable/);
    expect(await h.asService((q) => pgError(() => q(`update public.campaigns set allocation_color=$2 where id=$1`, [draft, hex('ad')])))).toMatch(/immutable/);
  });

  it('end users cannot set registry columns on their drafts', async () => {
    const d = (await seedCampaign(h, org)).campaignId;
    expect(await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set allocation_color=$2 where id=$1`, [d, hex('ab')])))).toMatch(/server-assigned/);
    expect(await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set registry_address=$2 where id=$1`, [d, hex('ab')])))).toMatch(/server-assigned/);
  });

  it('one campaign per allocation colour', async () => {
    const a = (await seedCampaign(h, org)).campaignId;
    const b = (await seedCampaign(h, org)).campaignId;
    await h.sql(`update public.campaigns set allocation_color=$2 where id=$1`, [a, hex('c1')]);
    expect(await pgError(() => h.sql(`update public.campaigns set allocation_color=$2 where id=$1`, [b, hex('c1')]))).toMatch(/campaigns_allocation_color_key/);
  });
});

describe('RLS', () => {
  const publicTables = ['offer_inputs', 'settlements', 'attestations'];

  it('offers are public, but raw_bytes is not directly readable', async () => {
    await insertOffer();
    expect((await h.asAnon((q) => q(`select offer_id, status, gives, offer_bech32 from public.offers`))).length).toBeGreaterThan(0);
    expect(await h.asAnon((q) => pgError(() => q(`select raw_bytes from public.offers`)))).toMatch(/permission denied/);
    expect(await h.asUser(other, (q) => pgError(() => q(`select * from public.offers`)))).toMatch(/permission denied/);
  });

  it.each(publicTables)('%s is readable by anon and authenticated', async (t) => {
    expect(await h.asAnon((q) => pgError(() => q(`select * from public.${t}`)))).toBeNull();
    expect(await h.asUser(other, (q) => pgError(() => q(`select * from public.${t}`)))).toBeNull();
  });

  it('settlement batches are public except who requested them', async () => {
    expect(await h.asAnon((q) => pgError(() => q(`select id, status, tx_hash, total_funding from public.settlement_batches`)))).toBeNull();
    expect(await h.asAnon((q) => pgError(() => q(`select requested_by from public.settlement_batches`)))).toMatch(/permission denied/);
  });

  it.each(['offers', 'offer_inputs', 'settlement_batches', 'settlements', 'attestations'])('%s: no writes for anon/authenticated', async (t) => {
    for (const run of [h.asAnon.bind(h), (fn: Parameters<Harness['asAnon']>[0]) => h.asUser(org, fn)]) {
      expect(await run((q) => pgError(() => q(`delete from public.${t}`)))).toMatch(/permission denied/);
      const col = t === 'offer_inputs' ? 'checked_at' : 'created_at';
      expect(await run((q) => pgError(() => q(`update public.${t} set ${col} = now()`)))).toMatch(/permission denied/);
    }
    expect(await h.asUser(org, (q) => pgError(() => q(`insert into public.offers (offer_id, canonical_tx_sha256, raw_bytes, offer_bech32, network, size_bytes) values ($1,$1,'\\x00','swapoffer1qq','preview',1)`, [hex('99')])))).toMatch(/permission denied/);
  });

  it.each(['spent_nullifiers', 'known_roots', 'offer_indexer_cursors', 'relay_submissions'])('%s is service-role only', async (t) => {
    expect(await h.asAnon((q) => pgError(() => q(`select * from public.${t}`)))).toMatch(/permission denied/);
    expect(await h.asUser(org, (q) => pgError(() => q(`select * from public.${t}`)))).toMatch(/permission denied/);
    expect(await h.asService((q) => pgError(() => q(`select * from public.${t}`)))).toBeNull();
  });

  it('the service role writes offers and inputs', async () => {
    const id = sha('svc');
    await h.asService((q) => q(`insert into public.offers (offer_id, canonical_tx_sha256, raw_bytes, offer_bech32, network, size_bytes) values ($1,$1,'\\x00','swapoffer1qq','preview',1)`, [id]));
    await h.asService((q) => q(`insert into public.offer_inputs (offer_id, nullifier) values ($1, $2)`, [id, hex('5e')]));
    expect((await h.asAnon((q) => q(`select nullifier from public.offer_inputs where offer_id=$1`, [id]))).length).toBe(1);
  });
});

describe('no secret columns (extended to the offer tables)', () => {
  it('scans the 2.0 tables too and finds nothing secret-like', async () => {
    const cols = await h.sql<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns where table_schema = 'public'`,
    );
    const tables = new Set(cols.map((c) => c.table_name));
    for (const t of ['offers', 'offer_inputs', 'settlement_batches', 'settlements', 'attestations', 'spent_nullifiers', 'known_roots', 'offer_indexer_cursors', 'relay_submissions']) {
      expect(tables.has(t)).toBe(true);
    }
    const bad = cols.filter((c) => /secret|seed|private|mnemonic|password|refund|wallet_key|signing|spend_key|viewing/i.test(c.column_name));
    expect(bad).toEqual([]);
  });
});
