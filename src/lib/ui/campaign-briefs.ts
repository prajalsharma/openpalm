// Explanatory layer for the demonstration campaigns, keyed by slug.
// Kept outside the campaign row on purpose: title, summary, story, milestones and FAQ are covered by the
// metadata commitment registered on chain, so they must not change after registration.
// Every figure repeats what the campaign's own published text and linked sources say; nothing is added.

export type CampaignBrief = {
  /** One sentence: what this campaign is for. */
  purpose: string;
  /** Why this kind of cause is on OpenPalm: what the campaign is meant to show. */
  shows: { title: string; body: string }[];
  /** Reported facts, each already stated in the campaign's story and sources. */
  facts: { value: string; label: string }[];
  factsAsOf: string;
  /** Who is meant to benefit, and what changes for them. */
  outcome: string;
  /** What giving looks like for one person, in order. */
  forAGiver: string[];
};

const GIVER_STEPS = [
  'You pledge from 1 tUSD upward. The pledge is a signed promise; the tokens stay in your wallet.',
  'You can pledge the same tokens to another campaign too. Whichever settles first uses them, and the other pledge ends on its own.',
  'Pledges are settled in public batches into this campaign\'s vault on the registry. You get a private receipt token back. No list of givers is created.',
  'Until the target is reached you can hand the receipt back and get your tokens returned in full.',
  'At the target the campaign locks and the organiser withdraws the funds. They then report on each stage with evidence, and the reviewers approve or reject it in public.',
];

export const CAMPAIGN_BRIEFS: Record<string, CampaignBrief> = {
  'demo-nepal-trishuli-footbridge': {
    purpose: 'Rebuild one pedestrian footbridge so a village in the Trishuli corridor can reach its road, school and health post again.',
    shows: [
      {
        title: 'A building project reported on in stages',
        body: 'A bridge is not finished in one step. The work is split into survey and design, materials, and construction, and each stage has its own evidence that reviewers check before they approve it.',
      },
      {
        title: 'Proof a giver can check without trusting the organiser',
        body: 'After a disaster many appeals appear at once and it is hard to tell which are honest. Here the target, the stages and every reviewer decision are recorded on chain, so anyone can read them.',
      },
    ],
    facts: [
      { value: 'About 1,450', label: 'people killed' },
      { value: '5,000+', label: 'reported missing' },
      { value: '19', label: 'bridges destroyed, at least' },
      { value: 'About 40 km', label: 'of road destroyed' },
    ],
    factsAsOf: 'Flash flood on the Bhote Koshi and Trishuli rivers, 26 August 2026, as reported by the sources below.',
    outcome: 'People who now face a long detour or a dangerous river crossing would get a safe walking route back.',
    forAGiver: GIVER_STEPS,
  },
  'demo-bhutan-haa-shelter-water': {
    purpose: 'Give flood-hit families in Haa somewhere dry to stay, and reconnect the village drinking-water line.',
    shows: [
      {
        title: 'Emergency relief with two clear jobs',
        body: 'Shelter comes first and the water line second. Each has a budget line and named evidence, such as a signed distribution list and a water-quality test, so givers can see what was promised.',
      },
      {
        title: 'Money that is not locked up while an appeal fills',
        body: 'In an emergency several appeals compete for the same givers. A pledge here stays in the giver\'s wallet until the target is met, so the same funds can back another appeal at the same time.',
      },
    ],
    facts: [
      { value: '4 to 5 Oct 2025', label: 'flash floods across Bhutan' },
      { value: 'Shut down', label: 'the hydropower network' },
      { value: 'Haa', label: 'people reported missing' },
    ],
    factsAsOf: 'Bridges, roads, farmland and homes were damaged, as reported by the source below.',
    outcome: 'Families whose homes cannot be used would have shelter, and the village would have safe water from its own line again.',
    forAGiver: GIVER_STEPS,
  },
  'demo-aceh-clean-water': {
    purpose: 'Provide water filters, storage and hygiene kits to families living in evacuation camps after the Sumatra floods.',
    shows: [
      {
        title: 'Help for people whose names should not be published',
        body: 'The evidence for this campaign includes distribution lists of displaced families. On OpenPalm those files are seen by the reviewers only. The public record holds a fingerprint of each file, which proves it was not changed later.',
      },
      {
        title: 'A result that is measured',
        body: 'The last stage pays for water tests before and after the filters are in use, so the campaign ends with a result that can be compared, not only a delivery photo.',
      },
    ],
    facts: [
      { value: '1,006', label: 'deaths by 13 Dec 2025, at least' },
      { value: 'Hundreds of thousands', label: 'of people displaced' },
      { value: '3 provinces', label: 'Aceh, North Sumatra, West Sumatra' },
    ],
    factsAsOf: 'Floods and landslides from late November 2025, as reported by the sources below.',
    outcome: 'Families in crowded camps would have safe drinking water, lowering the risk of waterborne disease.',
    forAGiver: GIVER_STEPS,
  },
};

export const briefFor = (slug: string): CampaignBrief | null => CAMPAIGN_BRIEFS[slug] ?? null;

/** A readable name for a source link: the site it is on. */
export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Platform fee withheld when the organiser withdraws, in basis points. Fixed per campaign at registration (1%). */
export const WITHDRAW_FEE_BPS = 100n;
