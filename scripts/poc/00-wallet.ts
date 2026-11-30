// Experiment 0: the Preview wallet (Ledger 9 / wallet-sdk 2).
//   npx tsx scripts/poc/00-wallet.ts            addresses + faucet instructions (no network)
//   npx tsx scripts/poc/00-wallet.ts --sync     + sync and print balances (tNIGHT, DUST, tUSD)
//   npx tsx scripts/poc/00-wallet.ts --sync --register-dust   + register tNIGHT for DUST and wait for usable DUST
// Seed: MIDNIGHT_SEED in .env.local (created, mode 600, if empty). NEVER printed.
import { unshieldedToken } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { NodeWallet, deriveAddresses, loadOrCreateSeed } from '../../src/lib/midnight/wallet/node';
import { ENV_FILE, previewConfig, run, tusdColor } from './common';

const flag = (f: string) => process.argv.includes(f);

void run('00-wallet', async () => {
  const c = previewConfig();
  const { seed, created } = loadOrCreateSeed(ENV_FILE);
  const addr = deriveAddresses(seed, c.networkId);
  const base = {
    network: c.networkId,
    seedCreated: created,
    seedLocation: '.env.local MIDNIGHT_SEED (gitignored, mode 600; not printed)',
    unshieldedAddress: addr.unshielded,
    shieldedAddress: addr.shielded,
    faucet: c.faucet,
  };
  if (!flag('--sync')) return base;

  const w = await NodeWallet.open(seed, c);
  try {
    const t0 = Date.now();
    await w.waitSynced(Number(process.env.SYNC_TIMEOUT_MS ?? 60 * 60_000));
    const syncMs = Date.now() - t0;
    let dustMs: number | null = null;
    if (flag('--register-dust')) {
      const t1 = Date.now();
      await w.ensureDust();
      dustMs = Date.now() - t1;
    }
    const s = await w.state();
    const night = unshieldedToken().raw;
    const color = tusdColor();
    return {
      ...base,
      syncMs,
      dustMs,
      balances: {
        tNIGHT: s.unshielded.balances[night] ?? 0n,
        DUST: s.dust.balance(new Date()),
        dustCoins: s.dust.availableCoins.length,
        tUSD: color ? (s.shielded.balances[color] ?? 0n) : 'tUSD address not configured',
        shieldedCoins: s.shielded.availableCoins.length,
      },
      nightUtxos: s.unshielded.availableCoins.length,
      registeredForDust: s.unshielded.availableCoins.filter((x) => x.meta.registeredForDustGeneration).length,
    };
  } finally {
    await w.stop();
  }
});
