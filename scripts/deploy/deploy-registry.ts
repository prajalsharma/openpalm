// Deploys the shared OpenPalmRegistry (Agent 2) and prints its address + deploy tx.
//   OPENPALM_ADMIN_SECRET=<32-byte hex> MIDNIGHT_NETWORK=preview npx tsx scripts/deploy/deploy-registry.ts [--salt <32-byte hex>]
// The admin secret seals the platform-admin commitment; it is read from env for
// this command only and never printed. Keep it (it is needed to register
// campaigns and withdraw fees). The salt is public (default: random).
import { deployContract } from '@midnight-ntwrk/midnight-js-contracts';
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { fromHex, isHex, randomBytes32, toHex } from '../../src/lib/midnight/encoding';
import { openNodeSession } from '../../src/lib/midnight/node/session';
import {
  NodeCompiledRegistry,
  REGISTRY_PRIVATE_STATE_ID,
  REGISTRY_ZK_DIR,
  createRegistryPrivateState,
  registryRoleKey,
} from '../../src/lib/midnight/server/registry-contract';
import { arg, main, txSummary } from './common';

export function adminSecretFromEnv(): Uint8Array {
  const s = process.env.OPENPALM_ADMIN_SECRET?.trim() ?? '';
  if (!isHex(s, 32) || /^(0x)?0+$/.test(s)) throw new Error('Set OPENPALM_ADMIN_SECRET to 32 bytes of non-zero hex.');
  return fromHex(s);
}

void main(async () => {
  const adminSecretKey = adminSecretFromEnv();
  const saltArg = arg('salt');
  if (saltArg !== undefined && !isHex(saltArg, 32)) throw new Error('--salt must be 32 bytes of hex.');
  const salt = saltArg ? fromHex(saltArg) : randomBytes32();

  const s = await openNodeSession();
  try {
    const deployed = await deployContract(s.providers(REGISTRY_ZK_DIR), {
      compiledContract: NodeCompiledRegistry,
      privateStateId: REGISTRY_PRIVATE_STATE_ID,
      initialPrivateState: createRegistryPrivateState({ adminSecretKey }),
      args: [salt],
    } as never);
    const pub = (deployed as { deployTxData: { public: FinalizedTxData & { contractAddress: string } } }).deployTxData.public;
    console.log(
      JSON.stringify(
        {
          network: s.config.networkId,
          contract: 'OpenPalmRegistry',
          address: pub.contractAddress,
          registrySalt: toHex(salt),
          // Public commitment only (persistentHash of role, salt, secret).
          platformAdminKey: registryRoleKey('admin', toHex(salt), adminSecretKey),
          ...txSummary(pub),
        },
        null,
        2,
      ),
    );
  } finally {
    await s.stop();
  }
});
