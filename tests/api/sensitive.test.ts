// 0007/0008/0009 against real Postgres (PGlite): demo flag, source URLs, and
// sensitive-beneficiary protection (evidence + beneficiary details visible to
// the campaign's organiser, assigned reviewers and admins only).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hex, pgError, seedCampaign, type Harness } from './harness';

let h: Harness;
let org: string, admin: string, rev: string, outsider: string, ben: string, otherOrg: string;
let open: string, sensitive: string, sensitiveEvidence: string, openEvidence: string;

async function addEvidence(campaignId: string, name: string) {
  const [m] = await h.sql<{ id: string }>(`select id from public.milestones where campaign_id = $1 and position = 0`, [campaignId]);
  const obj = `${campaignId}/${crypto.randomUUID()}`;
  const [e] = await h.sql<{ id: string }>(
    `insert into public.evidence (campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256, storage_path, uploaded_by)
     values ($1, $2, 0, $3, 'application/pdf', 10, $4, $5, $6) returning id`,
    [campaignId, m!.id, name, hex('aa'), obj, org],
  );
  await h.sql(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [obj]);
  return e!.id;
}

beforeAll(async () => {
  h = await createHarness();
  const ids = await Promise.all(['org@x.org', 'admin@x.org', 'rev@x.org', 'out@x.org', 'ben@x.org', 'org2@x.org'].map((e) => h.createUser(e)));
  [org, admin, rev, outsider, ben, otherOrg] = ids as [string, string, string, string, string, string];
  await h.setRole(otherOrg, 'organizer');
  await h.setRole(org, 'organizer');
  await h.setRole(admin, 'admin');
  await h.setRole(rev, 'reviewer');
  await h.setRole(outsider, 'reviewer');
  open = (await seedCampaign(h, org, { status: 'live' })).campaignId;
  sensitive = (await seedCampaign(h, org, { status: 'live' })).campaignId;
  await h.sql(`update public.campaigns set sensitive_beneficiary = true where id = $1`, [sensitive]);
  for (const c of [open, sensitive]) {
    await h.sql(`insert into public.reviewers (campaign_id, slot, reviewer_profile_id) values ($1, 0, $2)`, [c, rev]);
    await h.sql(`update public.milestones set beneficiary_label = 'Safe house, Ward 4', beneficiary_profile_id = $2 where campaign_id = $1 and position = 0`, [c, ben]);
  }
  sensitiveEvidence = await addEvidence(sensitive, 'medical-report-jane.pdf');
  openEvidence = await addEvidence(open, 'invoice.pdf');
});
afterAll(async () => h.close());

describe('is_demo', () => {
  it('defaults false and is server-assigned (end users cannot set it; admins and the service role can)', async () => {
    const d = (await seedCampaign(h, org)).campaignId;
    expect((await h.sql<{ is_demo: boolean }>(`select is_demo from public.campaigns where id = $1`, [d]))[0]!.is_demo).toBe(false);
    expect(await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set is_demo = true where id = $1`, [d])))).toMatch(/is_demo is server-assigned/);
    expect(await h.asService((q) => pgError(() => q(`update public.campaigns set is_demo = true where id = $1`, [d])))).toBeNull();
    expect(await h.asUser(admin, (q) => pgError(() => q(`update public.campaigns set is_demo = false where id = $1`, [d])))).toBeNull();
  });

  it('is readable by anyone who can read the campaign', async () => {
    await h.sql(`update public.campaigns set is_demo = true where id = $1`, [open]);
    expect((await h.asAnon((q) => q<{ is_demo: boolean }>(`select is_demo from public.campaigns where id = $1`, [open])))[0]!.is_demo).toBe(true);
    await h.sql(`update public.campaigns set is_demo = false where id = $1`, [open]);
  });
});

describe('source_urls', () => {
  it('accepts https links (including long ones, the 0008 regression) and rejects anything else', async () => {
    const long = `https://example.org/${'a'.repeat(400)}`;
    expect(await pgError(() => h.sql(`update public.campaigns set source_urls = $2 where id = $1`, [open, ['https://www.bbs.bt/?p=244938', long]]))).toBeNull();
    expect(await pgError(() => h.sql(`update public.campaigns set source_urls = $2 where id = $1`, [open, ['http://insecure.example']]))).toMatch(/campaigns_source_urls_check/);
    expect(await pgError(() => h.sql(`update public.campaigns set source_urls = $2 where id = $1`, [open, ['javascript:alert(1)']]))).toMatch(/campaigns_source_urls_check/);
    expect(await pgError(() => h.sql(`update public.campaigns set source_urls = $2 where id = $1`, [open, Array(11).fill('https://a.example/x')]))).toMatch(/campaigns_source_urls_check/);
  });
});

describe('sensitive_beneficiary flag', () => {
  it('organiser can switch it on; only an admin can lift it after submission', async () => {
    const d = (await seedCampaign(h, org)).campaignId;
    expect(await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set sensitive_beneficiary = true where id = $1`, [d])))).toBeNull();
    expect(await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set sensitive_beneficiary = false where id = $1`, [d])))).toBeNull(); // still a draft
    await h.sql(`update public.campaigns set sensitive_beneficiary = true, app_status = 'submitted' where id = $1`, [d]);
    expect(await h.asUser(admin, (q) => pgError(() => q(`update public.campaigns set sensitive_beneficiary = false where id = $1`, [d])))).toBeNull();
    await h.sql(`update public.campaigns set sensitive_beneficiary = true where id = $1`, [d]);
    // Organiser of a submitted campaign: blocked by RLS (not editable) or by the guard — never succeeds.
    await h.asUser(org, (q) => pgError(() => q(`update public.campaigns set sensitive_beneficiary = false where id = $1`, [d])));
    expect((await h.sql<{ s: boolean }>(`select sensitive_beneficiary as s from public.campaigns where id = $1`, [d]))[0]!.s).toBe(true);
  });
});

describe('evidence on a sensitive campaign: organiser, reviewers and admins only', () => {
  const sel = (id: string) => `select id from public.evidence where id = '${id}'`;

  it('organiser (own campaign), reviewer and admin read evidence rows; outsiders and other organisers never do', async () => {
    expect(await h.asUser(org, (q) => q(sel(sensitiveEvidence)))).toHaveLength(1);
    expect(await h.asUser(otherOrg, (q) => q(sel(sensitiveEvidence)))).toHaveLength(0);
    expect(await h.asUser(rev, (q) => q(sel(sensitiveEvidence)))).toHaveLength(1);
    expect(await h.asUser(admin, (q) => q(sel(sensitiveEvidence)))).toHaveLength(1);
    expect(await h.asUser(outsider, (q) => q(sel(sensitiveEvidence)))).toHaveLength(0);
    // Non-sensitive campaign: unchanged (organiser still reads).
    expect(await h.asUser(org, (q) => q(sel(openEvidence)))).toHaveLength(1);
  });

  it('the public view keeps the fingerprint but never the real file name', async () => {
    const q1 = `select file_name, sha256 from public.evidence_public where id = $1`;
    const [pub] = await h.asAnon((q) => q<{ file_name: string; sha256: string }>(q1, [sensitiveEvidence]));
    expect(pub).toEqual({ file_name: 'milestone-1-evidence.pdf', sha256: hex('aa') });
    const [out] = await h.asUser(outsider, (q) => q<{ file_name: string; sha256: string }>(q1, [sensitiveEvidence]));
    expect(out).toEqual({ file_name: 'milestone-1-evidence.pdf', sha256: hex('aa') });
    for (const u of [org, rev, admin]) {
      expect((await h.asUser(u, (q) => q<{ file_name: string }>(q1, [sensitiveEvidence])))[0]!.file_name).toBe('medical-report-jane.pdf');
    }
  });

  it('storage objects follow the same rule', async () => {
    const sel2 = `select name from storage.objects where bucket_id = 'evidence' and name like $1`;
    expect(await h.asUser(org, (q) => q(sel2, [`${sensitive}/%`]))).toHaveLength(1);
    expect(await h.asUser(rev, (q) => q(sel2, [`${sensitive}/%`]))).toHaveLength(1);
    expect(await h.asUser(outsider, (q) => q(sel2, [`${sensitive}/%`]))).toHaveLength(0);
    expect(await h.asUser(otherOrg, (q) => q(sel2, [`${sensitive}/%`]))).toHaveLength(0);
    expect(await h.asUser(org, (q) => q(sel2, [`${open}/%`]))).toHaveLength(1);
  });
});

describe('milestone beneficiary details', () => {
  const v = `select beneficiary_label, beneficiary_profile_id, title from public.milestones_public where campaign_id = $1 and position = 0`;

  it('the base table no longer exposes beneficiary label/profile to end users', async () => {
    expect(await h.asAnon((q) => pgError(() => q(`select beneficiary_label from public.milestones`)))).toMatch(/permission denied/);
    expect(await h.asUser(org, (q) => pgError(() => q(`select beneficiary_profile_id from public.milestones`)))).toMatch(/permission denied/);
    expect(await h.asAnon((q) => pgError(() => q(`select id, title, allocated_amount, beneficiary_key from public.milestones`)))).toBeNull();
  });

  it('sensitive: masked for the public and outsiders; visible to the organiser, reviewer and admin', async () => {
    const masked = { beneficiary_label: 'Withheld to protect the recipient', beneficiary_profile_id: null, title: 'Milestone 1' };
    expect((await h.asAnon((q) => q(v, [sensitive])))[0]).toEqual(masked);
    expect((await h.asUser(outsider, (q) => q(v, [sensitive])))[0]).toEqual(masked);
    expect((await h.asUser(otherOrg, (q) => q(v, [sensitive])))[0]).toEqual(masked);
    for (const u of [org, rev, admin]) {
      expect((await h.asUser(u, (q) => q(v, [sensitive])))[0]).toEqual({ beneficiary_label: 'Safe house, Ward 4', beneficiary_profile_id: ben, title: 'Milestone 1' });
    }
  });

  it('non-sensitive: details stay public as before', async () => {
    expect((await h.asAnon((q) => q(v, [open])))[0]).toMatchObject({ beneficiary_label: 'Safe house, Ward 4', beneficiary_profile_id: ben });
  });

  it('the view only lists milestones of campaigns the caller can read', async () => {
    const draft = (await seedCampaign(h, org)).campaignId;
    expect(await h.asAnon((q) => q(`select id from public.milestones_public where campaign_id = $1`, [draft]))).toHaveLength(0);
    expect(await h.asUser(org, (q) => q(`select id from public.milestones_public where campaign_id = $1`, [draft]))).toHaveLength(3);
  });
});
