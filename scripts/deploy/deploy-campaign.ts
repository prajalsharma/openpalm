// Deploys one CampaignEscrow from a params JSON (the body of
// GET /api/campaigns/[id]/deploy-params; bigints as decimal strings).
//   npx tsx scripts/deploy/deploy-campaign.ts --params ./params.json [--token <tUSD address> if params lacks tokenColor]
import { readFileSync } from 'node:fs';
import { deployContract } from '@midnight-ntwrk/midnight-js-contracts';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import type { FinalizedTxRecord as FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { createPrivateState } from '../../contracts/witnesses';
import { ESCROW_PRIVATE_STATE_ID } from '../../src/lib/midnight/contracts';
import { constructorArgs, parseDeployParams, validateDeployParams } from '../../src/lib/midnight/deploy-params';
import { TUSD_DOMAIN, isHex, normalizeHex, pad32 } from '../../src/lib/midnight/encoding';
import { NodeCompiledEscrow } from '../../src/lib/midnight/node/contracts';
import { ESCROW_ZK_DIR, openNodeSession } from '../../src/lib/midnight/node/session';
import { arg, main, txSummary } from './common';

void main(async () => {
  const file = arg('params');
  if (!file) throw new Error('Pass --params <file.json>.');
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  // Params from the API carry tokenColor; a hand-written file may give --token instead.
  if (raw.tokenColor === undefined) {
    const token = normalizeHex(arg('token') ?? process.env.NEXT_PUBLIC_TUSD_ADDRESS ?? '');
    if (!isHex(token, 32)) throw new Error('params has no tokenColor: pass --token <tUSD address> or set NEXT_PUBLIC_TUSD_ADDRESS.');
    raw.tokenColor = rawTokenType(pad32(TUSD_DOMAIN), token);
  }
  const params = parseDeployParams(raw);
  const bad = validateDeployParams(params);
  if (bad) throw new Error(bad);
  const color = params.tokenColor;

  const s = await openNodeSession();
  try {
    const deployed = await deployContract(s.providers(ESCROW_ZK_DIR), {
      compiledContract: NodeCompiledEscrow,
      privateStateId: ESCROW_PRIVATE_STATE_ID,
      initialPrivateState: createPrivateState(),
      args: constructorArgs(params),
    } as never);
    const pub = (deployed as { deployTxData: { public: FinalizedTxData & { contractAddress: string } } }).deployTxData.public;
    console.log(JSON.stringify({ network: s.config.networkId, contract: 'CampaignEscrow', address: pub.contractAddress, campaignId: params.campaignId, tokenColor: color, ...txSummary(pub) }, null, 2));
  } finally {
    await s.stop();
  }
});
