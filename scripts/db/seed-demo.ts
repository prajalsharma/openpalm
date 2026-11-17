// Seed the three test-network demonstration campaigns (docs/USE_CASE_AUDIT.md §5).
//
//   npx tsx --env-file=.env.local scripts/db/seed-demo.ts
//
// Idempotent, keyed by slug: a second run updates content in place and never
// duplicates campaigns, milestones, reviewers or profiles. Rules:
//   * every campaign is is_demo = true and says so in its summary;
//   * the organiser is "OpenPalm demo organiser" and reviewers are "Demo
//     reviewer 1/2/3" — never a real NGO or person; their accounts use
//     reserved .invalid emails, have no password and cannot sign in;
//   * facts are as reported by the linked sources; nothing is estimated here;
//   * chain fields (registry, colours, tx hashes, keys) stay NULL: Agent 1
//     registers the campaigns on chain and the app records only what the
//     registry read-back confirms;
//   * campaigns that are already registered on chain are not modified.
// Touches only OpenPalm tables (profiles, campaigns, milestones, reviewers,
// audit_events) and creates auth users; nothing else in the shared project.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const TUSD = 1_000_000n; // 6 decimals (D12)
const u = (tusd: number) => (BigInt(tusd) * TUSD).toString();

export const DEMO_ORGANISER = { email: 'demo-organiser@demo.openpalm.invalid', name: 'OpenPalm demo organiser' };
export const DEMO_REVIEWERS = [1, 2, 3].map((n) => ({ email: `demo-reviewer-${n}@demo.openpalm.invalid`, name: `Demo reviewer ${n}` }));

const DEMO_NOTE =
  'This is a demonstration on the Midnight test network. It is not a real appeal: pledges use test tokens (tUSD) with no cash value, and no money reaches anyone.';

interface DemoMilestone {
  title: string;
  description: string;
  tusd: number;
  beneficiaryLabel: string;
  evidence: string[];
}

interface DemoCampaign {
  slug: string;
  title: string;
  category: 'emergency' | 'community' | 'humanitarian';
  summary: string;
  problem: string;
  body: string;
  sources: { label: string; url: string }[];
  targetTusd: number;
  minPledgeTusd: number;
  symbol: string;
  deadline: string;
  milestones: DemoMilestone[];
  faq: { question: string; answer: string }[];
}

const COMMON_FAQ = [
  { question: 'Is this a real appeal?', answer: DEMO_NOTE },
  {
    question: 'Who checks the milestones?',
    answer: 'Three named reviewers attest to the campaign and to each milestone’s evidence on chain. In this demonstration they are test accounts called Demo reviewer 1, 2 and 3.',
  },
];

export const CAMPAIGNS: DemoCampaign[] = [
  {
    slug: 'demo-nepal-trishuli-footbridge',
    title: 'Footbridge, Trishuli corridor',
    category: 'community',
    summary: `Demonstration: rebuild one pedestrian footbridge in the Trishuli corridor after the August 2026 flash flood. ${DEMO_NOTE}`,
    problem:
      'On 26 August 2026 a flash flood on the Bhote Koshi and Trishuli rivers in Nepal killed about 1,450 people, and more than 5,000 were reported missing. At least 19 bridges and about 40 km of road were destroyed, cutting villages off from markets, schools and clinics.',
    body: [
      'Footbridges are how people in the Trishuli corridor reach the road, the school and the health post. When a bridge goes, a short walk becomes a long detour or a dangerous river crossing.',
      'This demonstration shows how a footbridge appeal would run on OpenPalm: pledges stay in each giver’s wallet until the target is met and three reviewers have attested; then the registry settles all of them at once and the totals can be checked by anyone.',
      'The budget is in test tokens and is sized for the demonstration, not as a cost estimate for a real bridge.',
    ].join('\n\n'),
    sources: [
      { label: 'Kathmandu Post, 28 Aug 2026: How Nepal is mobilising funds in flood response', url: 'https://kathmandupost.com/money/2026/08/28/how-nepal-is-mobilising-funds-in-flood-response' },
      { label: 'Climate Home News, 22 Sep 2026: As loss and damage fund stalls, Nepal crowdfunds flood relief', url: 'https://www.climatechangenews.com/2026/09/22/as-loss-and-damage-fund-stalls-nepal-crowdfunds-flood-relief/' },
    ],
    targetTusd: 100,
    minPledgeTusd: 1,
    symbol: 'OP-TRISHULI',
    deadline: '2027-02-28T23:59:59Z',
    milestones: [
      {
        title: 'Site survey and design',
        description: 'Survey the crossing, agree the span with the ward office, and publish the design and bill of quantities.',
        tusd: 20,
        beneficiaryLabel: 'Survey team (demonstration)',
        evidence: ['Survey report with photos of the crossing', 'Signed design and bill of quantities'],
      },
      {
        title: 'Cables, decking and anchors',
        description: 'Buy and deliver steel cables, decking and anchor materials to the site.',
        tusd: 50,
        beneficiaryLabel: 'Materials supplier (demonstration)',
        evidence: ['Supplier invoices', 'Delivery note signed on site'],
      },
      {
        title: 'Construction and handover',
        description: 'Build the bridge and hand it over to the community, with a load test.',
        tusd: 30,
        beneficiaryLabel: 'Construction crew (demonstration)',
        evidence: ['Photos of the finished bridge', 'Handover note signed by the ward office', 'Load-test record'],
      },
    ],
    faq: COMMON_FAQ,
  },
  {
    slug: 'demo-bhutan-haa-shelter-water',
    title: 'Flood shelter and water supply, Haa',
    category: 'emergency',
    summary: `Demonstration: temporary shelter and a restored drinking-water supply for families in Haa after the October 2025 flash floods. ${DEMO_NOTE}`,
    problem:
      'On 4–5 October 2025 flash floods in Bhutan damaged bridges, roads, farmland and homes, and the hydropower network was shut down. People were reported missing in Haa.',
    body: [
      'After a flood, families whose homes are damaged need somewhere dry to stay, and a broken water line can leave a whole village without safe water.',
      'This demonstration shows how such an appeal would run on OpenPalm: the money is only taken when the target is reached and reviewers have attested, and every settlement is public on chain.',
      'The budget is in test tokens and is sized for the demonstration; it is not a cost estimate.',
    ].join('\n\n'),
    sources: [{ label: 'Bhutan Broadcasting Service report on the October 2025 floods', url: 'https://www.bbs.bt/?p=244938' }],
    targetTusd: 250,
    minPledgeTusd: 1,
    symbol: 'OP-HAA',
    deadline: '2027-02-28T23:59:59Z',
    milestones: [
      {
        title: 'Temporary shelter',
        description: 'Tarpaulins, bedding and floor mats for families whose homes cannot be used.',
        tusd: 120,
        beneficiaryLabel: 'Shelter supplies vendor (demonstration)',
        evidence: ['Supplier invoice', 'Distribution list signed by the gewog office'],
      },
      {
        title: 'Water line repair',
        description: 'Pipes, fittings and labour to reconnect the village water supply, with a water-quality test.',
        tusd: 130,
        beneficiaryLabel: 'Plumbing contractor (demonstration)',
        evidence: ['Contractor invoice', 'Photos of the repaired line', 'Water-quality test result'],
      },
    ],
    faq: COMMON_FAQ,
  },
  {
    slug: 'demo-aceh-clean-water',
    title: 'Clean water for displaced families, Aceh',
    category: 'humanitarian',
    summary: `Demonstration: water filters, storage and hygiene kits for families displaced by the Sumatra floods. ${DEMO_NOTE}`,
    problem:
      'From late November 2025 floods and landslides struck Aceh, North Sumatra and West Sumatra in Indonesia. By 13 December 2025 at least 1,006 people had died and hundreds of thousands had been displaced. Crowded evacuation camps raise the risk of waterborne disease.',
    body: [
      'Safe drinking water is one of the first needs in an evacuation camp. Without it, diarrhoea and other waterborne diseases spread quickly, especially among children.',
      'This demonstration shows how a clean-water appeal would run on OpenPalm: pledges stay with givers until the target and the reviewers’ attestations are in place, and every payout is traceable on chain.',
      'The budget is in test tokens and is sized for the demonstration; it is not a cost estimate.',
    ].join('\n\n'),
    sources: [
      { label: 'RNZ, Dec 2025: Indonesia flood death toll passes 1,000 as authorities ramp up aid', url: 'https://www.rnz.co.nz/news/world/581773/indonesia-flood-death-toll-passes-1000-as-authorities-ramp-up-aid' },
      { label: 'Al Jazeera, 29 Nov 2025: Indonesia death toll rises after catastrophic flooding in Sumatra', url: 'https://www.aljazeera.com/news/2025/11/29/indonesia-death-toll-rises-to-248-after-catastrophic-flooding-in-sumatra' },
    ],
    targetTusd: 400,
    minPledgeTusd: 1,
    symbol: 'OP-ACEH',
    deadline: '2027-02-28T23:59:59Z',
    milestones: [
      {
        title: 'Household water filters',
        description: 'Ceramic or membrane filters for displaced households, with a short how-to session.',
        tusd: 200,
        beneficiaryLabel: 'Filter supplier (demonstration)',
        evidence: ['Supplier invoice', 'Distribution list signed by the camp coordinator'],
      },
      {
        title: 'Water storage and hygiene kits',
        description: 'Lidded water containers, soap and hygiene kits.',
        tusd: 120,
        beneficiaryLabel: 'Hygiene kit supplier (demonstration)',
        evidence: ['Supplier invoice', 'Photos of the distribution'],
      },
      {
        title: 'Water testing',
        description: 'Test water at the camp water points before and after the filters are in use.',
        tusd: 80,
        beneficiaryLabel: 'Water-testing lab (demonstration)',
        evidence: ['Lab test results before and after'],
      },
    ],
    faq: COMMON_FAQ,
  },
];

function serviceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const must = <T>(ctx: string, r: { data: T; error: { message?: string; code?: string } | null }): T => {
  if (r.error) throw new Error(`${ctx}: ${r.error.code ?? ''} ${r.error.message ?? ''}`.trim());
  return r.data;
};

/** Find or create a password-less, sign-in-less demo account; returns its profile id. */
async function ensureDemoUser(db: SupabaseClient, email: string, name: string, role: 'organizer' | 'reviewer'): Promise<{ id: string; created: boolean }> {
  const { data: existing } = await db.from('profiles').select('id').eq('email', email).maybeSingle();
  let id = (existing as { id: string } | null)?.id;
  let created = false;
  if (!id) {
    const r = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name, demo: true } });
    if (r.error) throw new Error(`create demo user ${email}: ${r.error.message}`);
    id = r.data.user!.id;
    created = true;
  }
  // The auth trigger creates the profile; set the display name, role and verification explicitly.
  must(
    `profile ${email}`,
    await db.from('profiles').upsert({ id, email, display_name: name, role, verification_status: 'verified' }, { onConflict: 'id' }),
  );
  return { id, created };
}

export async function seedDemo(db: SupabaseClient, network: string) {
  const organiser = await ensureDemoUser(db, DEMO_ORGANISER.email, DEMO_ORGANISER.name, 'organizer');
  const reviewers = [];
  for (const r of DEMO_REVIEWERS) reviewers.push(await ensureDemoUser(db, r.email, r.name, 'reviewer'));

  const results: { slug: string; id: string; action: 'created' | 'updated' | 'skipped (registered on chain)'; status: string }[] = [];
  for (const c of CAMPAIGNS) {
    const target = u(c.targetTusd);
    const sum = c.milestones.reduce((s, m) => s + m.tusd, 0);
    if (sum !== c.targetTusd) throw new Error(`${c.slug}: milestones add up to ${sum}, target ${c.targetTusd}`);
    const content = {
      title: c.title,
      category: c.category,
      summary: c.summary,
      description: `${c.body}\n\n**Sources**\n\n${c.sources.map((s) => `- [${s.label}](${s.url})`).join('\n')}`,
      problem_statement: c.problem,
      organizer_name: DEMO_ORGANISER.name,
      organizer_bio: 'A test account used to demonstrate OpenPalm on the Midnight test network. It does not represent any real organisation or person.',
      target_amount: target,
      deadline: c.deadline,
      budget: c.milestones.map((m) => ({ item: m.title, amount: u(m.tusd), note: 'Test tokens; sized for the demonstration, not a cost estimate.' })),
      faq: c.faq,
      source_urls: c.sources.map((s) => s.url),
      is_demo: true,
      sensitive_beneficiary: false,
      price_num: TUSD.toString(), // 1 tUSD per allocation unit
      price_den: '1',
      min_pledge: u(c.minPledgeTusd),
      max_pledge: null,
      self_serve_threshold: '0',
      target_funding: null,
      allocation_symbol: c.symbol,
    };

    const { data: found } = await db.from('campaigns').select('id,app_status,registry_address,chain_campaign_id').eq('slug', c.slug).maybeSingle();
    const row = found as { id: string; app_status: string; registry_address: string | null } | null;
    let id: string;
    let action: (typeof results)[number]['action'];
    if (row?.registry_address) {
      results.push({ slug: c.slug, id: row.id, action: 'skipped (registered on chain)', status: row.app_status });
      continue;
    }
    if (row) {
      must(`update ${c.slug}`, await db.from('campaigns').update({ ...content, organizer_id: organiser.id }).eq('id', row.id));
      id = row.id;
      action = 'updated';
    } else {
      const ins = must(
        `insert ${c.slug}`,
        await db
          .from('campaigns')
          .insert({
            ...content,
            slug: c.slug,
            organizer_id: organiser.id,
            chain_campaign_id: randomBytes(32).toString('hex'), // the registry's campaign id; random by design, not a chain fact
            network,
            app_status: 'ready_to_deploy',
            submitted_at: new Date().toISOString(),
            reviewed_at: new Date().toISOString(),
          })
          .select('id')
          .single(),
      ) as { id: string };
      id = ins.id;
      action = 'created';
    }

    must(
      `milestones ${c.slug}`,
      await db.from('milestones').upsert(
        c.milestones.map((m, position) => ({
          campaign_id: id,
          position,
          title: m.title,
          description: m.description,
          allocated_amount: u(m.tusd),
          beneficiary_label: m.beneficiaryLabel,
          evidence_requirements: m.evidence,
        })),
        { onConflict: 'campaign_id,position' },
      ),
    );
    // Remove milestones beyond the defined count (if the definition shrank).
    must(`milestones trim ${c.slug}`, await db.from('milestones').delete().eq('campaign_id', id).gte('position', c.milestones.length));

    const { data: rv } = await db.from('reviewers').select('slot,reviewer_profile_id').eq('campaign_id', id).neq('status', 'removed');
    const have = new Map(((rv ?? []) as { slot: number; reviewer_profile_id: string }[]).map((r) => [r.slot, r.reviewer_profile_id]));
    const missing = reviewers.map((r, slot) => ({ slot, id: r.id })).filter((r) => have.get(r.slot) !== r.id);
    if (missing.length) {
      for (const m of missing) {
        if (have.has(m.slot)) must(`reviewer reset ${c.slug}`, await db.from('reviewers').update({ status: 'removed' }).eq('campaign_id', id).eq('slot', m.slot).neq('status', 'removed'));
      }
      must(
        `reviewers ${c.slug}`,
        await db.from('reviewers').insert(missing.map((m) => ({ campaign_id: id, slot: m.slot, reviewer_profile_id: m.id, status: 'invited' }))),
      );
    }
    if (action === 'created') {
      must(`audit ${c.slug}`, await db.from('audit_events').insert({ campaign_id: id, event_type: 'campaign.demo_seeded', metadata: { source: 'scripts/db/seed-demo.ts' } }));
    }
    const { data: st } = await db.from('campaigns').select('app_status').eq('id', id).single();
    results.push({ slug: c.slug, id, action, status: (st as { app_status: string }).app_status });
  }
  return { organiser, reviewers, results };
}

async function main() {
  const db = serviceClient();
  const n = (process.env.NEXT_PUBLIC_MIDNIGHT_NETWORK ?? 'preview').trim();
  const network = n === 'preview' || n === 'preprod' ? n : 'undeployed';
  const r = await seedDemo(db, network);
  console.log(`[seed] network=${network}`);
  console.log(`[seed] organiser "${DEMO_ORGANISER.name}" ${r.organiser.id}${r.organiser.created ? ' (created)' : ''}`);
  r.reviewers.forEach((x, i) => console.log(`[seed] reviewer "Demo reviewer ${i + 1}" ${x.id}${x.created ? ' (created)' : ''}`));
  for (const c of r.results) console.log(`[seed] ${c.action.padEnd(8)} ${c.slug} ${c.id} status=${c.status}`);
  console.log('[seed] chain fields left empty: register on chain, then POST /api/campaigns/[id]/registration.');
}

const invokedDirectly = process.argv[1] && /scripts[\\/]db[\\/]seed-demo\.ts$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((e) => {
    console.error('[seed] failed:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
