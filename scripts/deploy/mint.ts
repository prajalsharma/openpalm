// Mints tUSD to a wallet.
//   npx tsx scripts/deploy/mint.ts --amount 1000 --address mn_shield-addr_…      (preferred: carries both keys)
//   npx tsx scripts/deploy/mint.ts --amount 1000 --coin-public-key <hex> [--enc-public-key <hex>]
//   npx tsx scripts/deploy/mint.ts --amount 1000 --self
// Token: --token <address> or NEXT_PUBLIC_TUSD_ADDRESS.
// Without the recipient's encryption key the coin is created but their wallet can't see it.
import { randomBytes } from 'node:crypto';
import { submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { encodeCoinPublicKey } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { MidnightBech32m, ShieldedAddress } from '@midnightntwrk/wallet-sdk-address-format';
import { isHex, normalizeHex } from '../../src/lib/midnight/encoding';
import { NodeCompiledToken } from '../../src/lib/midnight/node/contracts';
import { TOKEN_ZK_DIR, openNodeSession } from '../../src/lib/midnight/node/session';
import { arg, main, txSummary } from './common';

void main(async () => {
  const token = normalizeHex(arg('token') ?? process.env.NEXT_PUBLIC_TUSD_ADDRESS ?? '');
  if (!isHex(token, 32)) throw new Error('Pass --token <address> or set NEXT_PUBLIC_TUSD_ADDRESS.');
  const amount = BigInt(arg('amount') ?? '0');
  if (amount <= 0n || amount > 1_000_000_000n) throw new Error('--amount must be 1..1000000000 base units.');

  const s = await openNodeSession();
  try {
    let coinPk: string;
    let encPk: string | undefined;
    const address = arg('address');
    if (process.argv.includes('--self')) {
      coinPk = s.wallet.getCoinPublicKey();
      encPk = s.wallet.getEncryptionPublicKey();
    } else if (address) {
      const a = ShieldedAddress.codec.decode(s.config.networkId, MidnightBech32m.parse(address.trim()));
      coinPk = a.coinPublicKeyString();
      encPk = a.encryptionPublicKeyString();
    } else {
      coinPk = normalizeHex(arg('coin-public-key') ?? '');
      encPk = arg('enc-public-key') ? normalizeHex(arg('enc-public-key')!) : undefined;
      if (!isHex(coinPk, 32)) throw new Error('Pass --address, --self, or --coin-public-key <hex>.');
      if (!encPk) console.error('warning: no --enc-public-key; the recipient wallet will not detect this coin.');
    }
    const out = await submitCallTx(s.providers(TOKEN_ZK_DIR), {
      compiledContract: NodeCompiledToken,
      contractAddress: token,
      circuitId: 'mint',
      args: [{ bytes: encodeCoinPublicKey(coinPk) }, amount, new Uint8Array(randomBytes(32))],
      ...(encPk ? { additionalCoinEncPublicKeyMappings: new Map([[coinPk, encPk]]) } : {}),
    } as never);
    const pub = (out as { public: FinalizedTxData }).public;
    console.log(JSON.stringify({ network: s.config.networkId, token, recipientCoinPublicKey: coinPk, amount: amount.toString(), ...txSummary(pub) }, null, 2));
  } finally {
    await s.stop();
  }
});
