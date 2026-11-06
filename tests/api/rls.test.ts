// RLS + column-grant + guard-trigger tests against the real migrations (PGlite).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hex, pgError, seedCampaign, type Harness } from './harness';

let h: Harness;
let admin: string, org1: string, org2: string, rev: [string, string, string], outsider: string, ben: string, contributor: string;
let draft1: string; // org1 draft
let live1: { campaignId: string; milestoneIds: [string, string, string] }; // org1 live
let live2: string; // org2 live
let evidenceId: string;
const storagePath = (cid: string) => `${cid}/0f8fad5b-d9cb-469f-a165-70867728950e`;

beforeAll(async () => {
  h = await createHarness();
  admin = await h.createUser('admin@example.org', { displayName: 'Ada Admin' });
  org1 = await h.createUser('org1@example.org', { displayName: 'Olga Organizer' });
  org2 = await h.createUser('org2@example.org');
  rev = [
    await h.createUser('r1@example.org', { displayName: 'Rita' }),
    await h.createUser('r2@example.org', { displayName: 'Raj' }),
    await h.createUser('r3@example.org', { displayName: 'Rui' }),
  ];
  outsider = await h.createUser('rx@example.org');
  ben = await h.createUser('ben@example.org');
  contributor = await h.createUser('c@example.org');
  await h.setRole(admin, 'admin');
  await h.setRole(org1, 'organizer');
  await h.setRole(org2, 'organizer');
  for (const r of [...rev, outsider]) await h.setRole(r, 'reviewer');

  draft1 = (await seedCampaign(h, org1, { slug: 'org1-draft' })).campaignId;
  live1 = await seedCampaign(h, org1, { status: 'live', slug: 'org1-live' });
  live2 = (await seedCampaign(h, org2, { status: 'live', slug: 'org2-live' })).campaignId;

  // Reviewers on live1 and on draft1 (approved-flow simulation)
  for (const [slot, r] of rev.entries()) {
    await h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, $2, $3)`, [live1.campaignId, slot, r]);
  }
  await h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 0, $2)`, [draft1, rev[0]]);
  await h.sql(`update public.milestones set beneficiary_profile_id = $1 where campaign_id = $2 and position = 0`, [ben, draft1]);

  const [ev] = await h.sql<{ id: string }>(
    `insert into public.evidence (campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256, storage_path, uploaded_by)
     values ($1, $2, 0, 'Jane_Doe_invoice.pdf', 'application/pdf', 1234, $3, $4, $5) returning id`,
    [live1.campaignId, live1.milestoneIds[0], hex('aa'), storagePath(live1.campaignId), org1],
  );
  evidenceId = ev!.id;
  await h.sql(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [storagePath(live1.campaignId)]);
  await h.sql(
    `insert into public.transactions (campaign_id, tx_hash, circuit_name, reported_by) values ($1, $2, 'submitContribution', $3)`,
    [live1.campaignId, hex('01'), contributor],
  );
  await h.sql(
    `insert into public.audit_events (campaign_id, event_type, tx_hash, actor_id) values ($1, 'chain.submitContribution', $2, $3)`,
    [live1.campaignId, hex('01'), contributor],
  );
});

afterAll(async () => {
  await h?.close();
});

describe('profiles', () => {
  it('are created by trigger on auth.users insert with role contributor', async () => {
    const id = await h.createUser('new@example.org', { displayName: 'Newbie' });
    const [p] = await h.sql(`select role, display_name, email, verification_status from public.profiles where id = $1`, [id]);
    expect(p).toEqual({ role: 'contributor', display_name: 'Newbie', email: 'new@example.org', verification_status: 'unverified' });
  });

  it('a user reads only their own profile; admin reads all; anon none', async () => {
    const own = await h.asUser(contributor, (q) => q(`select id from public.profiles`));
    expect(own.map((r) => r.id)).toEqual([contributor]);
    const all = await h.asUser(admin, (q) => q(`select id from public.profiles`));
    expect(all.length).toBeGreaterThanOrEqual(9);
    expect(await pgError(() => h.asAnon((q) => q(`select id from public.profiles`)))).toMatch(/permission denied/);
  });

  it('a user can change display_name but not role / verification / email', async () => {
    await h.asUser(contributor, (q) => q(`update public.profiles set display_name = 'Cee' where id = $1`, [contributor]));
    expect((await h.sql(`select display_name from public.profiles where id = $1`, [contributor]))[0]).toEqual({ display_name: 'Cee' });
    expect(await pgError(() => h.asUser(contributor, (q) => q(`update public.profiles set role = 'admin' where id = $1`, [contributor])))).toMatch(
      /permission denied/,
    );
    expect(
      await pgError(() => h.asUser(contributor, (q) => q(`update public.profiles set verification_status = 'verified' where id = $1`, [contributor]))),
    ).toMatch(/permission denied/);
  });

  it("a user cannot touch another user's profile", async () => {
    const rows = await h.asUser(contributor, (q) => q(`update public.profiles set display_name = 'x' where id = $1 returning id`, [org1]));
    expect(rows).toEqual([]);
  });

  it('bootstrap_admin is not callable by end users, works for postgres', async () => {
    expect(await pgError(() => h.asUser(contributor, (q) => q(`select public.bootstrap_admin('c@example.org')`)))).toMatch(/permission denied/);
    expect(await pgError(() => h.asAnon((q) => q(`select public.bootstrap_admin('c@example.org')`)))).toMatch(/permission denied/);
    const temp = await h.createUser('boot@example.org');
    await h.sql(`select public.bootstrap_admin('BOOT@example.org')`);
    expect((await h.sql(`select role from public.profiles where id = $1`, [temp]))[0]).toEqual({ role: 'admin' });
  });

  it('verification changes sync to campaigns.organizer_verification', async () => {
    await h.sql(`update public.profiles set verification_status = 'verified' where id = $1`, [org2]);
    const [c] = await h.sql(`select organizer_verification from public.campaigns where id = $1`, [live2]);
    expect(c).toEqual({ organizer_verification: 'verified' });
  });
});

describe('campaigns', () => {
  it('anon reads live campaigns only (no drafts)', async () => {
    const rows = await h.asAnon((q) => q<{ id: string; app_status: string }>(`select id, app_status from public.campaigns`));
    expect(rows.every((r) => r.app_status === 'live')).toBe(true);
    expect(rows.map((r) => r.id)).not.toContain(draft1);
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([live1.campaignId, live2]));
  });

  it("another organizer cannot read or edit org1's draft", async () => {
    expect(await h.asUser(org2, (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toEqual([]);
    expect(await h.asUser(org2, (q) => q(`update public.campaigns set title = 'pwned' where id = $1 returning id`, [draft1]))).toEqual([]);
    expect(await h.asUser(org2, (q) => q(`delete from public.campaigns where id = $1 returning id`, [draft1]))).toEqual([]);
  });

  it('organizer edits own draft content but not workflow columns', async () => {
    const r = await h.asUser(org1, (q) => q(`update public.campaigns set title = 'Clinic roof repair v2' where id = $1 returning id`, [draft1]));
    expect(r).toHaveLength(1);
    for (const set of [
      `app_status = 'live'`,
      `app_status = 'submitted'`,
      `contract_address = '${hex('ee')}'`,
      `organizer_verification = 'verified'`,
      `organizer_key = '${hex('ee')}'`,
      `featured = true`,
    ]) {
      const err = await pgError(() => h.asUser(org1, (q) => q(`update public.campaigns set ${set} where id = $1`, [draft1])));
      expect(err, set).toMatch(/server-assigned|row-level security/);
    }
  });

  it('organizer cannot edit own live campaign', async () => {
    const r = await h.asUser(org1, (q) => q(`update public.campaigns set title = 'changed' where id = $1 returning id`, [live1.campaignId]));
    expect(r).toEqual([]);
  });

  it('insert: any signed-in user creates clean drafts as themself; anon cannot', async () => {
    const base = `(slug, title, category, organizer_id, organizer_name, target_amount, deadline, chain_campaign_id`;
    const ok = await h.asUser(org2, (q) =>
      q(`insert into public.campaigns ${base}) values ('org2-new', 'New thing', 'medical', $1, 'O2', '10', now() + interval '9 days', $2) returning id`, [
        org2,
        hex('5a'),
      ]),
    );
    expect(ok).toHaveLength(1);
    expect(
      await pgError(() =>
        h.asUser(org2, (q) =>
          q(`insert into public.campaigns ${base}, app_status) values ('org2-live', 'Sneaky', 'medical', $1, 'O2', '10', now() + interval '9 days', $2, 'live')`, [
            org2,
            hex('5b'),
          ]),
        ),
      ),
    ).toMatch(/row-level security|server-assigned/);
    expect(
      await pgError(() =>
        h.asUser(org2, (q) =>
          q(`insert into public.campaigns ${base}) values ('org2-as-org1', 'Spoof', 'medical', $1, 'O2', '10', now() + interval '9 days', $2)`, [
            org1,
            hex('5c'),
          ]),
        ),
      ),
    ).toMatch(/row-level security|organizer_id/);
    expect(
      await h.asUser(contributor, (q) =>
        q(`insert into public.campaigns ${base}) values ('contrib', 'Contrib', 'medical', $1, 'C', '10', now() + interval '9 days', $2) returning id`, [
          contributor,
          hex('5d'),
        ]),
      ),
    ).toHaveLength(1);
    expect(await pgError(() => h.asAnon((q) => q(`insert into public.campaigns (slug) values ('x')`)))).toMatch(/permission denied/);
  });

  it('assigned reviewer and beneficiary can read a non-live campaign; outsiders cannot', async () => {
    expect(await h.asUser(rev[0], (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toHaveLength(1);
    expect(await h.asUser(ben, (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toHaveLength(1);
    expect(await h.asUser(rev[1], (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toEqual([]);
    expect(await h.asUser(outsider, (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toEqual([]);
  });

  it('admin reads all and can update', async () => {
    expect(await h.asUser(admin, (q) => q(`select id from public.campaigns where id = $1`, [draft1]))).toHaveLength(1);
    expect(await h.asUser(admin, (q) => q(`update public.campaigns set featured = true where id = $1 returning id`, [live2]))).toHaveLength(1);
  });

  it('on-chain parameters of a deployed campaign are immutable even for the service role', async () => {
    const err = await pgError(() => h.asService((q) => q(`update public.campaigns set contract_address = $2 where id = $1`, [live1.campaignId, hex('99')])));
    expect(err).toMatch(/immutable/);
    const err2 = await pgError(() => h.asService((q) => q(`update public.campaigns set target_amount = '999' where id = $1`, [live1.campaignId])));
    expect(err2).toMatch(/immutable/);
    for (const set of [`token_color = '${hex('99')}'`, `review_deadline = now() + interval '400 days'`]) {
      expect(await pgError(() => h.asService((q) => q(`update public.campaigns set ${set} where id = $1`, [live1.campaignId]))), set).toMatch(/immutable/);
      expect(await pgError(() => h.asUser(admin, (q) => q(`update public.campaigns set ${set} where id = $1`, [live1.campaignId]))), set).toMatch(/immutable/);
    }
  });

  it('live requires contract + keys (check constraint)', async () => {
    const err = await pgError(() => h.asService((q) => q(`update public.campaigns set app_status = 'live' where id = $1`, [draft1])));
    expect(err).toMatch(/campaigns_live_requires_chain/);
  });

  it('chain_campaign_id must be 32-byte lowercase hex and unique', async () => {
    expect(await pgError(() => h.sql(`update public.campaigns set chain_campaign_id = 'xyz' where id = $1`, [draft1]))).toMatch(/hex32/);
    const [first] = await h.sql<{ chain_campaign_id: string }>(`select chain_campaign_id from public.campaigns where id = $1`, [live2]);
    const chain_campaign_id = first!.chain_campaign_id;
    expect(await pgError(() => h.sql(`update public.campaigns set chain_campaign_id = $2 where id = $1`, [draft1, chain_campaign_id]))).toMatch(/unique/);
  });
});

describe('milestones', () => {
  it('anon reads milestones of live campaigns only', async () => {
    const rows = await h.asAnon((q) => q<{ campaign_id: string }>(`select campaign_id from public.milestones`));
    expect(rows.map((r) => r.campaign_id)).not.toContain(draft1);
    expect(rows.filter((r) => r.campaign_id === live1.campaignId)).toHaveLength(3);
  });

  it('organizer edits milestones of own draft, but not beneficiary columns', async () => {
    expect(await h.asUser(org1, (q) => q(`update public.milestones set title = 'Roof materials' where campaign_id = $1 and position = 1 returning id`, [draft1]))).toHaveLength(1);
    expect(
      await pgError(() => h.asUser(org1, (q) => q(`update public.milestones set beneficiary_key = $2 where campaign_id = $1 and position = 1`, [draft1, hex('ab')]))),
    ).toMatch(/server-managed/);
    expect(await h.asUser(org2, (q) => q(`update public.milestones set title = 'x' where campaign_id = $1 returning id`, [draft1]))).toEqual([]);
    expect(await h.asUser(org1, (q) => q(`update public.milestones set title = 'x' where campaign_id = $1 returning id`, [live1.campaignId]))).toEqual([]);
  });

  it('position is limited to 0..2 and unique per campaign', async () => {
    expect(await pgError(() => h.sql(`insert into public.milestones (campaign_id, position, title, allocated_amount) values ($1, 3, 't', '1')`, [draft1]))).toMatch(/check/);
    expect(await pgError(() => h.sql(`insert into public.milestones (campaign_id, position, title, allocated_amount) values ($1, 0, 't', '1')`, [draft1]))).toMatch(/unique/);
  });
});

describe('reviewers', () => {
  it('anon cannot read the reviewers table; the public view hides profile ids', async () => {
    expect(await pgError(() => h.asAnon((q) => q(`select * from public.reviewers`)))).toMatch(/permission denied/);
    const v = await h.asAnon((q) =>
      q<{ reviewer_profile_id: string | null; reviewer_name: string; campaign_id: string }>(
        `select reviewer_profile_id, reviewer_name, campaign_id from public.reviewer_assignments_public order by slot`,
      ),
    );
    expect(v.filter((r) => r.campaign_id === draft1)).toEqual([]);
    const l1 = v.filter((r) => r.campaign_id === live1.campaignId);
    expect(l1.map((r) => r.reviewer_name)).toEqual(['Rita', 'Raj', 'Rui']);
    expect(l1.every((r) => r.reviewer_profile_id === null)).toBe(true);
  });

  it('a reviewer sees only their own assignments in the table', async () => {
    const rows = await h.asUser(rev[1], (q) => q<{ reviewer_profile_id: string }>(`select reviewer_profile_id from public.reviewers`));
    expect(rows.every((r) => r.reviewer_profile_id === rev[1])).toBe(true);
    expect(rows).toHaveLength(1);
    expect(await h.asUser(outsider, (q) => q(`select id from public.reviewers`))).toEqual([]);
  });

  it('organizer sees reviewers of own campaigns (with ids via view); cannot assign', async () => {
    expect(await h.asUser(org1, (q) => q(`select id from public.reviewers where campaign_id = $1`, [live1.campaignId]))).toHaveLength(3);
    const v = await h.asUser(org1, (q) =>
      q<{ reviewer_profile_id: string }>(`select reviewer_profile_id from public.reviewer_assignments_public where campaign_id = $1`, [live1.campaignId]),
    );
    expect(v.map((r) => r.reviewer_profile_id).sort()).toEqual([...rev].sort());
    expect(
      await pgError(() => h.asUser(org1, (q) => q(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 1, $2)`, [draft1, rev[1]]))),
    ).toMatch(/row-level security/);
  });

  it('a reviewer cannot register a key directly', async () => {
    const r = await h.asUser(rev[0], (q) => q(`update public.reviewers set reviewer_commitment = $2, status = 'key_registered' where reviewer_profile_id = $1 returning id`, [rev[0], hex('cd')]));
    expect(r).toEqual([]);
  });

  it('organizer can never be a reviewer of own campaign; slot unique; slot 0..2', async () => {
    expect(await pgError(() => h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 2, $2)`, [draft1, org1]))).toMatch(
      /cannot review their own campaign/,
    );
    expect(await pgError(() => h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 0, $2)`, [draft1, rev[2]]))).toMatch(/unique/);
    expect(await pgError(() => h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 3, $2)`, [draft1, rev[2]]))).toMatch(/check/);
  });
});

describe('evidence + storage', () => {
  it('anon cannot read the evidence table or storage objects', async () => {
    expect(await pgError(() => h.asAnon((q) => q(`select id from public.evidence`)))).toMatch(/permission denied/);
    expect(await h.asAnon((q) => q(`select name from storage.objects`))).toEqual([]);
  });

  it('public evidence view has no storage_path and masks file names', async () => {
    const cols = await h.sql<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'evidence_public'`,
    );
    expect(cols.map((c) => c.column_name)).not.toContain('storage_path');
    const [row] = await h.asAnon((q) => q<{ file_name: string; sha256: string }>(`select file_name, sha256 from public.evidence_public where id = $1`, [evidenceId]));
    expect(row).toEqual({ file_name: 'milestone-1-evidence.pdf', sha256: hex('aa') });
    const [own] = await h.asUser(org1, (q) => q<{ file_name: string }>(`select file_name from public.evidence_public where id = $1`, [evidenceId]));
    expect(own!.file_name).toBe('Jane_Doe_invoice.pdf');
  });

  it('nobody but the service role can read storage_path', async () => {
    for (const u of [org1, rev[0], admin]) {
      expect(await pgError(() => h.asUser(u, (q) => q(`select storage_path from public.evidence`)))).toMatch(/permission denied/);
    }
    expect(await h.asService((q) => q(`select storage_path from public.evidence where id = $1`, [evidenceId]))).toHaveLength(1);
  });

  it('organizer, assigned reviewers and admin read evidence metadata; others see nothing', async () => {
    const q1 = `select id from public.evidence where id = '${evidenceId}'`;
    expect(await h.asUser(org1, (q) => q(q1))).toHaveLength(1);
    expect(await h.asUser(rev[2], (q) => q(q1))).toHaveLength(1);
    expect(await h.asUser(admin, (q) => q(q1))).toHaveLength(1);
    expect(await h.asUser(org2, (q) => q(q1))).toEqual([]);
    expect(await h.asUser(outsider, (q) => q(q1))).toEqual([]);
    expect(await h.asUser(contributor, (q) => q(q1))).toEqual([]);
  });

  it('nobody but the service role writes evidence rows', async () => {
    expect(
      await pgError(() => h.asUser(org1, (q) => q(`update public.evidence set sha256 = $2 where id = $1`, [evidenceId, hex('bb')]))),
    ).toMatch(/permission denied/);
  });

  it('storage objects: organizer/reviewers/admin read; outsiders do not', async () => {
    const sel = `select name from storage.objects where bucket_id = 'evidence'`;
    expect(await h.asUser(org1, (q) => q(sel))).toHaveLength(1);
    expect(await h.asUser(rev[0], (q) => q(sel))).toHaveLength(1);
    expect(await h.asUser(admin, (q) => q(sel))).toHaveLength(1);
    expect(await h.asUser(outsider, (q) => q(sel))).toEqual([]);
    expect(await h.asUser(org2, (q) => q(sel))).toEqual([]);
  });

  it('storage uploads: only the organizer into their own live campaign folder', async () => {
    const name = `${live1.campaignId}/3f2504e0-4f89-41d3-9a0c-0305e82c3301`;
    expect(await pgError(() => h.asUser(org1, (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [name])))).toBeNull();
    const other = `${live1.campaignId}/3f2504e0-4f89-41d3-9a0c-0305e82c3302`;
    expect(await pgError(() => h.asUser(org2, (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [other])))).toMatch(
      /row-level security/,
    );
    expect(await pgError(() => h.asUser(rev[0], (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [other])))).toMatch(
      /row-level security/,
    );
    expect(
      await pgError(() => h.asUser(org1, (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [`${draft1}/3f2504e0-4f89-41d3-9a0c-0305e82c3303`]))),
    ).toMatch(/row-level security/);
    expect(await pgError(() => h.asUser(org1, (q) => q(`insert into storage.objects (bucket_id, name) values ('evidence', '../etc/passwd')`)))).toMatch(
      /row-level security/,
    );
  });

  it('bucket is private with size + mime limits', async () => {
    const [b] = await h.sql(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'evidence'`);
    expect(b).toEqual({ public: false, file_size_limit: 10485760, allowed_mime_types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] });
  });

  it('constraints: mime allow-list, size ≤ 10 MB, path tied to campaign, committed needs tx', async () => {
    const ins = (mime: string, size: number, path: string) =>
      h.sql(
        `insert into public.evidence (campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256, storage_path, uploaded_by)
         values ($1, $2, 0, 'f', $3, $4, $5, $6, $7)`,
        [live1.campaignId, live1.milestoneIds[0], mime, size, hex('ac'), path, org1],
      );
    const good = `${live1.campaignId}/6ba7b810-9dad-41d1-80b4-00c04fd430c8`;
    expect(await pgError(() => ins('text/html', 10, good))).toMatch(/check/);
    expect(await pgError(() => ins('application/pdf', 10 * 1024 * 1024 + 1, good))).toMatch(/check/);
    expect(await pgError(() => ins('application/pdf', 10, `${live2}/6ba7b810-9dad-41d1-80b4-00c04fd430c8`))).toMatch(/storage_path_format/);
    // milestone of a different position/campaign is rejected by the composite FK
    expect(
      await pgError(() =>
        h.sql(
          `insert into public.evidence (campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256, storage_path, uploaded_by)
           values ($1, $2, 0, 'f', 'application/pdf', 10, $3, $4, $5)`,
          [live1.campaignId, live1.milestoneIds[1], hex('ad'), good, org1],
        ),
      ),
    ).toMatch(/evidence_milestone_fk/);
    expect(await pgError(() => h.sql(`update public.evidence set submission_status = 'committed_on_chain' where id = $1`, [evidenceId]))).toMatch(
      /evidence_committed_has_tx/,
    );
  });
});

describe('transactions + audit_events', () => {
  it('anon reads transactions of live campaigns but not reported_by; cannot write', async () => {
    const rows = await h.asAnon((q) => q(`select tx_hash, confirmation_status from public.transactions where campaign_id = $1`, [live1.campaignId]));
    expect(rows).toEqual([{ tx_hash: hex('01'), confirmation_status: 'pending' }]);
    expect(await pgError(() => h.asAnon((q) => q(`select reported_by from public.transactions`)))).toMatch(/permission denied/);
    expect(
      await pgError(() => h.asAnon((q) => q(`insert into public.transactions (campaign_id, tx_hash, circuit_name) values ($1, $2, 'deploy')`, [live1.campaignId, hex('02')]))),
    ).toMatch(/permission denied/);
    expect(
      await pgError(() => h.asUser(org1, (q) => q(`update public.transactions set confirmation_status = 'finalized' where campaign_id = $1`, [live1.campaignId]))),
    ).toMatch(/permission denied/);
  });

  it('a client-sourced row can never be finalized; finalized needs a block height', async () => {
    expect(
      await pgError(() => h.sql(`update public.transactions set confirmation_status = 'finalized', block_height = 5 where tx_hash = $1`, [hex('01')])),
    ).toMatch(/transactions_final_needs_indexer/);
    expect(
      await pgError(() => h.sql(`update public.transactions set confirmation_status = 'finalized', source = 'indexer' where tx_hash = $1`, [hex('01')])),
    ).toMatch(/transactions_finalized_has_block/);
    await h.sql(`update public.transactions set confirmation_status = 'finalized', source = 'indexer', block_height = 42 where tx_hash = $1`, [hex('01')]);
    await h.sql(`update public.transactions set confirmation_status = 'pending', source = 'client', block_height = null where tx_hash = $1`, [hex('01')]);
  });

  it('idempotent on (tx_hash, circuit_name): ON CONFLICT DO NOTHING keeps one row', async () => {
    const ins = `insert into public.transactions (campaign_id, tx_hash, circuit_name) values ($1, $2, 'approveMilestone')
                 on conflict (tx_hash, circuit_name) do nothing returning id`;
    const a = await h.asService((q) => q(ins, [live1.campaignId, hex('03')]));
    const b = await h.asService((q) => q(ins, [live1.campaignId, hex('03')]));
    expect(a).toHaveLength(1);
    expect(b).toEqual([]);
    // same hash, different circuit is a distinct fact (one tx may call several circuits)
    const c = await h.asService((q) =>
      q(`insert into public.transactions (campaign_id, tx_hash, circuit_name) values ($1, $2, 'rejectMilestone') returning id`, [live1.campaignId, hex('03')]),
    );
    expect(c).toHaveLength(1);
    expect(await pgError(() => h.sql(`insert into public.transactions (campaign_id, tx_hash, circuit_name) values ($1, $2, 'approveMilestone')`, [live2, hex('03')]))).toMatch(
      /transactions_tx_circuit_key/,
    );
  });

  it('indexer upsert flips a pending client row to finalized (merge, keeping milestone_position)', async () => {
    await h.sql(
      `insert into public.transactions (campaign_id, tx_hash, circuit_name, milestone_position) values ($1, $2, 'submitContribution', 2)`,
      [live1.campaignId, hex('04')],
    );
    await h.asService((q) =>
      q(
        `insert into public.transactions (campaign_id, tx_hash, circuit_name, confirmation_status, block_height, source)
         values ($1, $2, 'submitContribution', 'finalized', 77, 'indexer')
         on conflict (tx_hash, circuit_name) do update set confirmation_status = excluded.confirmation_status,
           block_height = excluded.block_height, source = excluded.source`,
        [live1.campaignId, hex('04')],
      ),
    );
    const rows = await h.sql(`select confirmation_status, block_height, milestone_position from public.transactions where tx_hash = $1`, [hex('04')]);
    expect(rows).toEqual([{ confirmation_status: 'finalized', block_height: 77, milestone_position: 2 }]);
  });

  it('audit events are idempotent per (campaign, type, tx); events without tx never conflict', async () => {
    const ins = `insert into public.audit_events (campaign_id, event_type, tx_hash) values ($1, 'chain.approveMilestone', $2)
                 on conflict (campaign_id, event_type, tx_hash) do nothing returning id`;
    expect(await h.asService((q) => q(ins, [live1.campaignId, hex('05')]))).toHaveLength(1);
    expect(await h.asService((q) => q(ins, [live1.campaignId, hex('05')]))).toEqual([]);
    const noTx = `insert into public.audit_events (campaign_id, event_type) values ($1, 'campaign.edited') returning id`;
    expect(await h.asService((q) => q(noTx, [live1.campaignId]))).toHaveLength(1);
    expect(await h.asService((q) => q(noTx, [live1.campaignId]))).toHaveLength(1);
  });

  it('audit events: anon sees live-campaign events without actor_id; global events admin-only', async () => {
    await h.sql(`insert into public.audit_events (campaign_id, event_type, metadata) values (null, 'profile.updated', '{}')`);
    await h.sql(`insert into public.audit_events (campaign_id, event_type) values ($1, 'campaign.edited')`, [draft1]);
    const anon = await h.asAnon((q) => q<{ campaign_id: string | null }>(`select campaign_id from public.audit_events`));
    expect(anon.every((r) => r.campaign_id === live1.campaignId || r.campaign_id === live2)).toBe(true);
    expect(await pgError(() => h.asAnon((q) => q(`select actor_id from public.audit_events`)))).toMatch(/permission denied/);
    const adm = await h.asUser(admin, (q) => q<{ campaign_id: string | null }>(`select campaign_id from public.audit_events`));
    expect(adm.some((r) => r.campaign_id === null)).toBe(true);
    expect(adm.some((r) => r.campaign_id === draft1)).toBe(true);
  });

  it('indexer cursors are invisible to end users', async () => {
    await h.sql(`insert into public.indexer_cursors (campaign_id, contract_address) values ($1, $2)`, [live2, hex('76')]);
    expect(await pgError(() => h.asAnon((q) => q(`select * from public.indexer_cursors`)))).toMatch(/permission denied/);
    expect(await pgError(() => h.asUser(admin, (q) => q(`select * from public.indexer_cursors`)))).toMatch(/permission denied/);
    expect(await h.asService((q) => q(`select campaign_id from public.indexer_cursors`))).toHaveLength(1);
  });
});

describe('no secret columns', () => {
  it('no column name suggests a secret, seed, private key or refund secret', async () => {
    const cols = await h.sql<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns where table_schema = 'public'`,
    );
    const bad = cols.filter((c) => /secret|seed|private|mnemonic|password|refund/i.test(c.column_name));
    expect(bad).toEqual([]);
  });
});
