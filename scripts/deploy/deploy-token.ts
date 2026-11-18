// Deploys MockShieldedUSD (tUSD, test token, no value) and prints its address,
// token color and deploy tx. Put the address in NEXT_PUBLIC_TUSD_ADDRESS.
import { deployContract } from '@midnight-ntwrk/midnight-js-contracts';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { TUSD_DOMAIN, pad32 } from '../../src/lib/midnight/encoding';
import { NodeCompiledToken } from '../../src/lib/midnight/node/contracts';
import { TOKEN_ZK_DIR, openNodeSession } from '../../src/lib/midnight/node/session';
import { main, txSummary } from './common';

void main(async () => {
  const s = await openNodeSession();
  try {
    const deployed = await deployContract(s.providers(TOKEN_ZK_DIR), { compiledContract: NodeCompiledToken } as never);
    const pub = (deployed as { deployTxData: { public: FinalizedTxData & { contractAddress: string } } }).deployTxData.public;
    console.log(
      JSON.stringify(
        {
          network: s.config.networkId,
          contract: 'MockShieldedUSD',
          address: pub.contractAddress,
          tokenColor: rawTokenType(pad32(TUSD_DOMAIN), pub.contractAddress),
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
