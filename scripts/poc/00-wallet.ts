// Experiment 0: the Preview wallet.
//   npx tsx scripts/poc/00-wallet.ts            addresses + faucet instructions (no network)
//   npx tsx scripts/poc/00-wallet.ts --sync     + sync and print balances (tNIGHT, DUST, tUSD)
//   npx tsx scripts/poc/00-wallet.ts --sync --register-dust   + register tNIGHT for DUST and wait
// Seed: MIDNIGHT_SEED in .env.local (created, mode 600, if empty). NEVER printed.
import { unshieldedToken } from '@midnight-ntwrk/ledger-v8';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { WebSocket } from 'ws';
import { NodeWallet, deriveAddresses, loadOrCreateSeed } from '../../src/lib/midnight/wallet/node';
import { makeProver } from '../../src/lib/midnight/offers/prover';
import { ENV_FILE, previewConfig, run, tusdColor } from './common';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WebSocket;
const flag = (f: string) => process.argv.includes(f);

void run('00-wallet', async () => {
  const c = previewConfig();
  setNetworkId(c.networkId);
  const { seed, created } = loadOrCreateSeed(ENV_FILE);
  const addr = deriveAddresses(seed, c.networkId);
  const base = {
    network: c.networkId,
    seedCreated: created,
    seedLocation: '.env.local MIDNIGHT_SEED (gitignored, mode 600; not printed)',
    unshieldedAddress: addr.unshielded,
    shieldedAddress: addr.shielded,
    faucet: c.faucet,
    faucetInstructions: [
      `Open ${c.faucet} in a browser (Cloudflare Turnstile captcha: no programmatic API).`,
      `Paste the UNSHIELDED address ${addr.unshielded} and request tNIGHT.`,
      'Then run: npx tsx scripts/poc/00-wallet.ts --sync --register-dust',
    ],
  };
  if (!flag('--sync')) return base;

  const prover = await makeProver();
  const w = await NodeWallet.open(seed, c, prover.service);
  try {
    const t0 = Date.now();
    let last = 0;
    const s = await w.waitSynced(Number(process.env.SYNC_TIMEOUT_MS ?? 45 * 60_000), (st) => {
      if (Date.now() - last > 30_000) {
        last = Date.now();
        console.error(`sync… shielded=${JSON.stringify(st.shielded.state.progress)}`.slice(0, 200));
      }
    });
    const syncMs = Date.now() - t0;
    const night = unshieldedToken().raw;
    const color = tusdColor();
    let reg: string | null = null;
    if (flag('--register-dust')) {
      const unreg = s.unshielded.availableCoins.filter((x) => x.utxo.type === night && !x.meta.registeredForDustGeneration);
      if (unreg.length) {
        const recipe = await w.facade.registerNightUtxosForDustGeneration(unreg, w.keystore.getPublicKey(), (p) => w.keystore.signData(p));
        reg = await w.submit(await w.facade.finalizeRecipe(recipe));
        console.error(`DUST registration submitted ${reg}; waiting for DUST…`);
        await w.facade.waitForGeneratedDust(unreg, 1n, { timeoutMs: 30 * 60_000 }).catch((e) => console.error(String(e)));
      }
    }
    const fin = await w.state();
    return {
      ...base,
      prover: prover.kind,
      syncMs,
      balances: {
        tNIGHT: fin.unshielded.balances[night] ?? 0n,
        DUST: fin.dust.balance(new Date()),
        dustCoins: fin.dust.availableCoins.length,
        tUSD: color ? (fin.shielded.balances[color] ?? 0n) : 'tUSD address not configured',
        shieldedCoins: fin.shielded.availableCoins.length,
      },
      dustRegistrationTx: reg,
      funded: (fin.unshielded.balances[night] ?? 0n) > 0n,
    };
  } finally {
    await w.stop();
  }
});
