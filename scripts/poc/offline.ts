// Synthetic backing coins for offline experiments: a coin inserted into a LOCAL
// Zswap state only. Its proof is real (WASM prover) but the Merkle root it cites
// is a local tree root, not a chain root, so such an offer can never land on
// chain. Every result produced from one is labelled coinSource:"synthetic".
import { ZswapLocalState, ZswapSecretKeys, createShieldedCoinInfo, sampleRawTokenType, type QualifiedShieldedCoinInfo } from '@midnight-ntwrk/ledger-v8';
import { createHash } from 'node:crypto';

export function syntheticWallet(values: bigint[], label = 'openpalm-poc') {
  const sk = ZswapSecretKeys.fromSeed(createHash('sha256').update(label).digest());
  const color = sampleRawTokenType();
  let ls = new ZswapLocalState();
  for (const v of values) ls = ls.insertCoin(sk, createShieldedCoinInfo(color, v));
  return { sk, ls, color, coins: [...ls.coins] as QualifiedShieldedCoinInfo[] };
}

export const campaignColors = () => ({ bridge: sampleRawTokenType(), clinic: sampleRawTokenType(), school: sampleRawTokenType() });
