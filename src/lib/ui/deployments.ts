// Public, non-secret on-chain facts about the OpenPalm test deployment. Shown in the footer and on /verify.
// Confirmed deployments (status SucceedEntirely) on the Preview test network, 17 Nov 2026.
// Campaign registrations and reviewer approvals below were confirmed on 28 Nov 2026 (indexer read-back).
// One settlement exists (Haa, 30 Nov 2026, confirmed on the indexer). Add others only once confirmed.

export const NETWORK_LABEL = 'Preview testnet';
export const DEPLOYED_ON = '2026-11-17';

const EXPLORER = 'https://preview.midnightexplorer.com';
export const explorer = {
  contract: (address: string) => `${EXPLORER}/contracts/${address}`,
  tx: (hash: string) => `${EXPLORER}/tx/${hash}`,
  block: (height: number) => `${EXPLORER}/block/${height}`,
};

/** Other explorers, base links only (their route patterns are not documented). */
export const OTHER_EXPLORERS = [
  { name: 'Subscan', href: 'https://midnight-preview.subscan.io/' },
  { name: '1am', href: 'https://explorer.1am.xyz/?network=preview' },
];

const REGISTRY_FALLBACK = '540b93182cc1540100c99310c7be8b2581795912c230442dc1e9487f589fdf74';
const TUSD_FALLBACK = '3ec1f0adf6ee48fab491368cecda4ccdd11eaf26351a46db012d685cea9bae4a';

export type Deployment = {
  id: 'registry' | 'tusd';
  name: string;
  role: string;
  address: string;
  deployTx: string;
  block: number;
};

export const CONTRACTS: Deployment[] = [
  {
    id: 'registry',
    name: 'OpenPalm registry',
    role: 'Holds every campaign, its reviewers and its settlements.',
    // The environment wins when set, so a redeploy needs no code change.
    address: process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || REGISTRY_FALLBACK,
    deployTx: '47904ca20b6040fcd6040ae67f338f5d17ceb98a249921fc4a53cca7eb5eb20f',
    block: 145252,
  },
  {
    id: 'tusd',
    name: 'tUSD test token',
    role: 'The test currency pledges are made in. No monetary value.',
    address: process.env.NEXT_PUBLIC_TUSD_ADDRESS || TUSD_FALLBACK,
    deployTx: '97e32cff6bb69d48ef614001868c94045aa29330a2c75cb280bcc73e707d2cc9',
    block: 145037,
  },
];

/** Test tUSD mints to the demo wallet. */
export const TEST_MINTS = [
  { tx: '79e016b938ba25ee0100af070bde410c3f554a40afcf435e422f7e06cbebc271', block: 145217, amount: '100 tUSD' },
  { tx: '513f364766c0516350c6817e5a43ec3f960ebf8aac2fdf75727b35c2f31b7d3b', block: 145244, amount: '500 tUSD' },
];

export const shortHex = (h: string) => (h.length > 14 ? `${h.slice(0, 6)}…${h.slice(-6)}` : h);

/** A campaign's confirmed registry transactions, keyed by slug. Approvals are the publication review (2 of 3 needed). */
export type CampaignRecord = {
  registerTx: string;
  registerBlock: number;
  approvals: { reviewer: string; tx: string; block: number }[];
  /** Confirmed settle transactions (indexer read-back). */
  settlements?: { tx: string; block: number; amount: string; note: string }[];
};
export const CAMPAIGN_RECORDS: Record<string, CampaignRecord> = {
  'nepal-trishuli-footbridge': {
    registerTx: 'c0060851b248dd2ebbb0b3a60ef1af1d932f348af00171367716c0ba10437619',
    registerBlock: 301891,
    approvals: [
      { reviewer: 'Demo reviewer 1', tx: 'b6d313552cc4d402647e21d64212eae3e318f119a6b6c16609ba81aa93eab534', block: 301915 },
      { reviewer: 'Demo reviewer 2', tx: '13fe0e2d6729a1e2410228190922d47991e82100ede5dc9c7233c2d7153f6a43', block: 301932 },
    ],
  },
  'bhutan-haa-shelter-water': {
    registerTx: 'c849e475d132e8f3fcecd345551395736853877f1a3f6e77280a75103768486f',
    registerBlock: 301978,
    approvals: [
      { reviewer: 'Demo reviewer 1', tx: '5836673ae71d50360646f63ba22b9fa01a5f4b793eb2d7470b63a44e7bec6bf9', block: 301995 },
      { reviewer: 'Demo reviewer 2', tx: '7cddc1e437b57d666ad57871bb139211562bec943e4c92a50300ab5feed56815', block: 302011 },
    ],
    // 30 Nov 2026: one 100 tUSD coin was pledged to all three campaigns and settled here.
    settlements: [
      {
        tx: '2edcc170a80c65ddca8de8c202e3f6fc7476c234679782a42dd329790c3b0ffc',
        block: 333279,
        amount: '100 tUSD',
        note: 'One pledge, from a coin that was also pledged to the other two campaigns. Those two pledges ended when this one settled.',
      },
    ],
  },
  'aceh-clean-water': {
    registerTx: '2ce255c133bd134127a8c616b526d84a9ac55240f2088c7ffa6bc85c39870322',
    registerBlock: 302052,
    approvals: [
      { reviewer: 'Demo reviewer 1', tx: 'd3d9b8f76ae6cc65846be8d781e8af7e1ec7606f0c9d51eb42823e48b0d48d75', block: 302068 },
      { reviewer: 'Demo reviewer 2', tx: '3210e1db7f4e6067b196d88e563321e4cbafc362f65a873244d508d6623567f2', block: 302084 },
    ],
  },
};
