// Shared bits for scripts/deploy/*. Run with tsx from the repo root, e.g.
//   MIDNIGHT_NETWORK=local npx tsx scripts/deploy/deploy-token.ts
// Wallet: MIDNIGHT_SEED / MIDNIGHT_MNEMONIC (local defaults to the public genesis seed).
// Proof server: PROOF_SERVER_URL (default http://127.0.0.1:6300).
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function txSummary(d: FinalizedTxData) {
  return { txId: d.txId, txHash: d.txHash, blockHeight: d.blockHeight, status: String(d.status) };
}

export async function main(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    process.exit(0);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
