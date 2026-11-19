// Off-chain authorization (Agent 5).
//
// Part 1 — RLS / grants / guard triggers, exercised with Agent 2's PGlite
// harness (tests/api/harness.ts). This is what a user can do by talking to
// PostgREST / Storage directly with their own JWT, bypassing our API routes.
//
// Part 2 — API routes use the service-role client (RLS bypassed), so their
// authorization is code. A static check pins, per route, the role gate or
// ownership check docs/API.md requires.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, createHarness, hex, pgError, seedCampaign } from '../api/harness.js';

let h: Harness;
let org: string, other: string, contributor: string, reviewer: string, beneficiary: string, admin: string;
let draft: Awaited<ReturnType<typeof seedCampaign>>;
let live: Awaited<ReturnType<typeof seedCampaign>>;
let liveEvidenceId: string;
const objName = (campaignId: string) => `${campaignId}/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b`;

beforeAll(async () => {
  h = await createHarness();
  org = await h.createUser('org@example.org');
  other = await h.createUser('other-org@example.org');
  contributor = await h.createUser('c@example.org');
  reviewer = await h.createUser('r@example.org');
  beneficiary = await h.createUser('b@example.org');
  admin = await h.createUser('admin@example.org');
  await h.setRole(org, 'organizer');
  await h.setRole(other, 'organizer');
  await h.setRole(reviewer, 'reviewer');
  await h.setRole(admin, 'admin');

  draft = await seedCampaign(h, org, { status: 'draft' });
  live = await seedCampaign(h, org, { status: 'live' });
  await h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 0, $2)`, [live.campaignId, reviewer]);
  await h.sql(`update public.milestones set beneficiary_profile_id = $2 where id = $1`, [live.milestoneIds[0], beneficiary]);
  const [e] = await h.sql<{ id: string }>(
    `insert into public.evidence (campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256, storage_path, uploaded_by)
     values ($1, $2, 0, 'invoice-jane-doe.pdf', 'application/pdf', 100, $3, $4, $5) returning id`,
    [live.campaignId, live.milestoneIds[0], hex('aa'), objName(live.campaignId), org],
  );
  liveEvidenceId = e!.id;
  await h.sql(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [objName(live.campaignId)]);
  await h.sql(
    `insert into public.transactions (campaign_id, tx_hash, circuit_name, reported_by) values ($1, $2, 'submitContribution', $3)`,
    [live.campaignId, hex('cd'), contributor],
  );
}, 60_000);

afterAll(async () => {
  await h?.close();
});

describe('RLS: campaigns', () => {
  it('anon sees live campaigns only, never drafts', async () => {
    const rows = await h.asAnon((q) => q<{ id: string }>('select id from public.campaigns'));
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(live.campaignId);
    expect(ids).not.toContain(draft.campaignId);
  });

  it("a contributor or another organizer cannot read someone else's draft (or its milestones)", async () => {
    for (const u of [contributor, other]) {
      expect(await h.asUser(u, (q) => q('select id from public.campaigns where id = $1', [draft.campaignId]))).toEqual([]);
      expect(await h.asUser(u, (q) => q('select id from public.milestones where campaign_id = $1', [draft.campaignId]))).toEqual([]);
    }
  });

  it('organizer cannot promote their own campaign or set chain fields directly', async () => {
    const e1 = await pgError(() =>
      h.asUser(org, (q) => q(`update public.campaigns set app_status = 'live' where id = $1`, [draft.campaignId])),
    );
    expect(e1).not.toBeNull();
    const e2 = await pgError(() =>
      h.asUser(org, (q) => q(`update public.campaigns set contract_address = $2 where id = $1`, [draft.campaignId, hex('ef')])),
    );
    expect(e2).toMatch(/server-assigned|permission|violates|immutable|42501/i);
    const [row] = await h.sql<{ app_status: string; contract_address: string | null }>(
      'select app_status, contract_address from public.campaigns where id = $1',
      [draft.campaignId],
    );
    expect(row).toEqual({ app_status: 'draft', contract_address: null });
  });

  it('organizer cannot edit a live campaign (content or chain parameters)', async () => {
    await h.asUser(org, (q) => q(`update public.campaigns set title = 'Changed title' where id = $1`, [live.campaignId])).catch(() => null);
    const [row] = await h.sql<{ title: string }>('select title from public.campaigns where id = $1', [live.campaignId]);
    expect(row!.title).toBe('Clinic roof repair');
  });

  it('even an admin cannot change committed on-chain parameters of a live campaign', async () => {
    const e = await pgError(() =>
      h.asUser(admin, (q) => q(`update public.campaigns set target_amount = '999' where id = $1`, [live.campaignId])),
    );
    expect(e).toMatch(/immutable/);
  });

  // KNOWN GAP (left failing on purpose; Agent 2): guard_campaigns' "immutable once
  // live" list omits token_color, so the DB's displayed token can drift from the
  // sealed on-chain tokenColor. See THREAT_MODEL O-3 / M-2.
  it('even an admin cannot change token_color of a live campaign', async () => {
    const e = await pgError(() =>
      h.asUser(admin, (q) => q(`update public.campaigns set token_color = $2 where id = $1`, [live.campaignId, hex('99')])),
    );
    expect(e).toMatch(/immutable/);
  });

  it('a contributor may create their own draft, but only as a draft and only for themselves', async () => {
    const ok = await pgError(() =>
      h.asUser(contributor, (q) =>
        q(
          `insert into public.campaigns (slug, title, category, organizer_id, organizer_name, target_amount, deadline, chain_campaign_id)
           values ('own-draft', 'Mine', 'community', $1, 'C', '300', now() + interval '30 days', $2)`,
          [contributor, hex('77')],
        ),
      ),
    );
    expect(ok).toBeNull();
    const notLive = await pgError(() =>
      h.asUser(contributor, (q) =>
        q(
          `insert into public.campaigns (slug, title, category, organizer_id, organizer_name, target_amount, deadline, chain_campaign_id, app_status)
           values ('sneaky-live', 'Sneaky', 'community', $1, 'C', '300', now() + interval '30 days', $2, 'live')`,
          [contributor, hex('78')],
        ),
      ),
    );
    expect(notLive).not.toBeNull();
  });
});

describe('RLS: profiles / roles', () => {
  it('a user cannot make themselves admin or verified', async () => {
    await h
      .asUser(contributor, (q) => q(`update public.profiles set role = 'admin' where id = $1`, [contributor]))
      .catch(() => null);
    await h
      .asUser(contributor, (q) => q(`update public.profiles set verification_status = 'verified' where id = $1`, [contributor]))
      .catch(() => null);
    const [p] = await h.sql<{ role: string; verification_status: string }>(
      'select role, verification_status from public.profiles where id = $1',
      [contributor],
    );
    expect(p).toEqual({ role: 'contributor', verification_status: 'unverified' });
  });

  it("anon cannot read profiles; a user cannot read another user's profile (email)", async () => {
    expect(await pgError(() => h.asAnon((q) => q('select email from public.profiles')))).toMatch(/permission denied/);
    const rows = await h.asUser(contributor, (q) => q<{ id: string }>('select id from public.profiles'));
    expect(rows.map((r) => r.id)).toEqual([contributor]);
  });

  it('a non-admin cannot assign reviewers', async () => {
    const e = await pgError(() =>
      h.asUser(org, (q) =>
        q(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 1, $2)`, [live.campaignId, other]),
      ),
    );
    expect(e).not.toBeNull();
  });
});

describe('RLS: evidence rows and storage', () => {
  it('anon cannot read the evidence table at all', async () => {
    expect(await pgError(() => h.asAnon((q) => q('select id from public.evidence')))).toMatch(/permission denied/);
  });

  it('nobody but the service role can read storage_path, not even the organizer or an admin', async () => {
    for (const u of [org, reviewer, admin]) {
      expect(await pgError(() => h.asUser(u, (q) => q('select storage_path from public.evidence')))).toMatch(/permission denied/);
    }
  });

  it('contributor and beneficiary cannot read evidence rows; organizer and assigned reviewer can', async () => {
    const sel = 'select id, file_name from public.evidence where id = $1';
    expect(await h.asUser(contributor, (q) => q(sel, [liveEvidenceId]))).toEqual([]);
    expect(await h.asUser(beneficiary, (q) => q(sel, [liveEvidenceId]))).toEqual([]);
    expect(await h.asUser(org, (q) => q(sel, [liveEvidenceId]))).toHaveLength(1);
    expect(await h.asUser(reviewer, (q) => q(sel, [liveEvidenceId]))).toHaveLength(1);
  });

  it('public evidence view hides the real file name from anon (may carry personal data)', async () => {
    const rows = await h.asAnon((q) => q<{ file_name: string; sha256: string }>('select file_name, sha256 from public.evidence_public'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.file_name).toBe('milestone-1-evidence.pdf');
    expect(rows[0]!.sha256).toBe(hex('aa'));
    expect(JSON.stringify(rows)).not.toContain('jane-doe');
  });

  it('storage objects: anon/contributor/beneficiary cannot list or read evidence files; reviewer can', async () => {
    const sel = `select name from storage.objects where bucket_id = 'evidence'`;
    expect(await h.asAnon((q) => q(sel))).toEqual([]);
    expect(await h.asUser(contributor, (q) => q(sel))).toEqual([]);
    expect(await h.asUser(beneficiary, (q) => q(sel))).toEqual([]);
    expect(await h.asUser(reviewer, (q) => q(sel))).toHaveLength(1);
  });

  it("an organizer cannot upload into another campaign's folder, and nobody can upload to a draft", async () => {
    const [x] = await h.sql<{ id: string }>(`select id from public.campaigns where id = $1`, [live.campaignId]);
    const ins = (u: string, name: string) =>
      pgError(() => h.asUser(u, (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [name])));
    expect(await ins(other, `${x!.id}/1c1c1c1c-1c1c-4c1c-8c1c-1c1c1c1c1c1c`)).toMatch(/row-level security|permission/);
    expect(await ins(org, `${draft.campaignId}/2d2d2d2d-2d2d-4d2d-8d2d-2d2d2d2d2d2d`)).toMatch(/row-level security|permission/);
  });
});

describe('RLS: transactions and audit trail', () => {
  it('nobody but the service role writes transactions; reported_by is hidden', async () => {
    const e = await pgError(() =>
      h.asUser(contributor, (q) =>
        q(
          `insert into public.transactions (campaign_id, tx_hash, circuit_name, confirmation_status, source, block_height)
           values ($1, $2, 'claimMilestoneCoin', 'finalized', 'indexer', 1)`,
          [live.campaignId, hex('ee')],
        ),
      ),
    );
    expect(e).toMatch(/permission denied/);
    expect(await pgError(() => h.asAnon((q) => q('select reported_by from public.transactions')))).toMatch(/permission denied/);
    expect(await h.asAnon((q) => q('select tx_hash from public.transactions'))).toHaveLength(1);
  });

  it('indexer cursors are service-role only', async () => {
    expect(await pgError(() => h.asUser(admin, (q) => q('select * from public.indexer_cursors')))).toMatch(/permission denied/);
  });
});

// ───────────── Part 2: route-level gates (static) ─────────────

const API = path.resolve(__dirname, '../../src/app/api');
const read = (rel: string) => fs.readFileSync(path.join(API, rel, 'route.ts'), 'utf8');

/** route → required gate, from docs/API.md. */
const ROUTE_GATES: { route: string; gate: RegExp; why: string }[] = [
  { route: 'admin/profiles/[id]', gate: /requireUser\(\[\s*'admin'\s*\]\)/, why: 'admin only' },
  { route: 'campaigns/[id]/review', gate: /requireUser\(\[\s*'admin'\s*\]\)/, why: 'admin only' },
  { route: 'campaigns/[id]/deploy-params', gate: /requireUser\(\[\s*'admin'\s*\]\)/, why: 'admin only' },
  { route: 'campaigns/[id]/deployment', gate: /requireUser\(\[\s*'admin'\s*\]\)/, why: 'admin only' },
  { route: 'campaigns/[id]/suspend', gate: /requireUser\(\[\s*'admin'\s*\]\)/, why: 'admin only' },
  { route: 'campaigns', gate: /requireUser\(\)/, why: 'POST any signed-in user (promoted to organizer); drafts are never public' },
  { route: 'campaigns/[id]/submit', gate: /organizer_id !== userId/, why: 'owner only' },
  { route: 'campaigns/[id]/evidence', gate: /organizer_id !== userId/, why: 'owner only' },
  { route: 'campaigns/[id]/milestones/[position]/beneficiary', gate: /organizer_id !== userId/, why: 'owner only' },
  { route: 'evidence/[id]/committed', gate: /organizer_id !== userId/, why: 'owner only' },
  { route: 'evidence/[id]/url', gate: /canAccessEvidence\(/, why: 'organizer / assigned reviewer / admin' },
  { route: 'ai/evidence-summary', gate: /loadEvidenceForAI\(/, why: 'evidence access enforced by loader' },
  { route: 'ai/campaign-draft', gate: /requireUser\(\[\s*'organizer'/, why: 'organizer only' },
  { route: 'campaigns/[id]/keys', gate: /You are not assigned to that role/, why: 'assigned party only' },
];

describe('API routes: authorization gates present (static)', () => {
  it.each(ROUTE_GATES)('$route → $why', ({ route, gate }) => {
    expect(fs.existsSync(path.join(API, route, 'route.ts')), `${route}/route.ts missing`).toBe(true);
    expect(read(route)).toMatch(gate);
  });

  it('every route that uses the service-role client also authenticates, except the documented public ones', () => {
    // Sign-in endpoints run before there is a session: they authenticate the caller themselves
    // (wallet signature over a single-use nonce, or a verified Privy token). See tests/api/auth-*.test.ts.
    const PUBLIC = new Set(['transactions', 'campaigns/[id]/activity', 'chain/state/[address]', 'auth/wallet/nonce', 'auth/wallet/verify', 'auth/privy']);
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'route.ts' ? [path.relative(API, d)] : [],
      );
    const missing = walk(API)
      .map((r) => r.split(path.sep).join('/'))
      .filter((r) => !PUBLIC.has(r))
      .filter((r) => /requireAdminClient\(\)/.test(read(r)) && !/requireUser\(/.test(read(r)));
    expect(missing).toEqual([]);
  });

  it('the keys route never accepts a secret-looking field', () => {
    expect(read('campaigns/[id]/keys')).not.toMatch(/\b(secret|seed|privateKey|refundSecret)\b\s*:/);
  });
});
