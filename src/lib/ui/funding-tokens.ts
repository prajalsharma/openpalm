// The tokens a campaign can be funded in, and how each one reaches the registry.
// The registry stores a funding token (a shielded colour) per campaign, so adding a token here is
// configuration, not a contract change. Status is stated exactly: only `live` rows are usable today.

export type TokenStatus = 'live' | 'built' | 'waiting';

export type FundingToken = {
  id: string;
  symbol: string;
  name: string;
  /** What a giver actually holds before pledging. */
  holds: string;
  /** How it becomes something the registry can take. */
  route: 'direct' | 'gateway';
  status: TokenStatus;
  statusNote: string;
  body: string;
};

export const STATUS_LABEL: Record<TokenStatus, string> = {
  live: 'Live on the test network',
  built: 'Built and tested, not deployed',
  waiting: 'Waiting on the issuer',
};

export const FUNDING_TOKENS: FundingToken[] = [
  {
    id: 'tusd',
    symbol: 'tUSD',
    name: 'OpenPalm test dollar',
    holds: 'A shielded test token',
    route: 'direct',
    status: 'live',
    statusNote: 'All three demonstration campaigns use it.',
    body: 'Our own test token, with no monetary value. It stands in for a shielded stablecoin so the whole pledge path can be exercised today.',
  },
  {
    id: 'snight',
    symbol: 'NIGHT',
    name: 'Midnight’s native token, shielded through the gateway',
    holds: 'NIGHT, which is public',
    route: 'gateway',
    status: 'built',
    statusNote: 'The gateway contract compiles and passes its simulator tests. It is not deployed yet.',
    body: 'A giver pays NIGHT into the gateway and receives the same amount as a shielded token, which is pledged like any other. NIGHT’s price moves, so a campaign funded this way has a target in NIGHT, not in dollars.',
  },
  {
    id: 'susdm',
    symbol: 'USDM',
    name: 'Bridged dollar stablecoin, shielded through the gateway',
    holds: 'USDM, which is public',
    route: 'gateway',
    status: 'built',
    statusNote: 'Same gateway contract, deployed once per token. It also depends on contracts being able to hold USDM, which builders report works on some setups and not others.',
    body: 'USDM is the dollar stablecoin that is live on Midnight today, and it is a public token by design. Through the gateway it becomes a shielded token backed one for one, so a pledge in dollars can be private.',
  },
  {
    id: 'shieldusd',
    symbol: 'ShieldUSD',
    name: 'A natively shielded dollar stablecoin',
    holds: 'A shielded stablecoin',
    route: 'direct',
    status: 'waiting',
    statusNote: 'Announced for Midnight; no public contract address or documentation yet.',
    body: 'If it ships as a native shielded token, a campaign names it as its funding token at registration and nothing else changes. No gateway is needed.',
  },
];
