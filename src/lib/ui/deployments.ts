// Public, non-secret on-chain facts about the OpenPalm test deployment. Shown in the footer and on /verify.
// Confirmed deployments (status SucceedEntirely) on the Preview test network, 17 Nov 2026.
// No campaign registration or settlement transactions exist yet; do not add any until they are confirmed.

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
