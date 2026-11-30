// One-shot, resumable Preview setup for the OpenPalm demo (Ledger 9).
//   npx tsx scripts/deploy/demo-setup.ts [--only token|mint|registry|campaigns] [--slug <slug>]
//
// Steps (each skipped when already done; public progress in scripts/poc/out/demo-state.json):
//   1. secrets: OPENPALM_ADMIN_SECRET, OPENPALM_DEMO_ORGANIZER_SECRET, OPENPALM_DEMO_REVIEWER_{1,2,3}_SECRET
//      generated into .env.local (mode 600) when empty. NEVER printed.
//   2. deploy MockShieldedUSD (tUSD)            → NEXT_PUBLIC_TUSD_ADDRESS
//   3. mint tUSD to the wallet (one 100 tUSD coin for the demo pledge + one 500 tUSD coin)
//   4. deploy OpenPalmRegistry                   → OPENPALM_REGISTRY_ADDRESS, NEXT_PUBLIC_REGISTRY_ADDRESS
//   5. per demo campaign (Supabase rows seeded by slug):
//      a. write the PUBLIC role keys (organizer, campaign admin, reviewers 0..2) to the rows
//      b. registerCampaign with exactly buildRegisterParams() (what POST /registration verifies)
//      c. publication: organizer submitEvidence(id, 3, sha256(metadata)) + 2 reviewer attest(approve)
//      d. record the registration like POST /api/campaigns/[id]/registration (verify terms on chain, go live, audit)
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { deployContract, submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { encodeCoinPublicKey } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/v9';
import type { FinalizedTxRecord } from '@midnight-ntwrk/midnight-js-types';
import { TUSD_DOMAIN, fromHex, pad32 } from '../../src/lib/midnight/encoding';
import { NodeCompiledToken } from '../../src/lib/midnight/node/contracts';
import { TOKEN_ZK_DIR, openNodeSession, type NodeSession } from '../../src/lib/midnight/node/session';
import {
  NodeCompiledRegistry as NodeCompiledRegistryB,
  REGISTRY_ZK_DIR as REGISTRY_ZK_DIR_NODE,
  PUBLICATION_SUBJECT,
  REGISTRY_PRIVATE_STATE_ID,
  allocationColorFor,
  createRegistryPrivateState,
  registryRoleKey,
} from '../../src/lib/midnight/server/registry-contract';
import { loadOrCreateSecret, readEnvKey, writeEnvKey } from '../../src/lib/midnight/wallet/node';

const ROOT = process.cwd();
const ENV = path.join(ROOT, '.env.local');
const STATE = path.join(ROOT, 'scripts', 'poc', 'out', 'demo-state.json');
const SLUGS = ['demo-nepal-trishuli-footbridge', 'demo-bhutan-haa-shelter-water', 'demo-aceh-clean-water'] as const;

type Tx = { txId: string; txHash: string; blockHeight: number | null; status: string; at: string; ms: number };
interface State {
  network: string;
  tusd?: { address: string; color: string; deploy: Tx };
  mints?: { amount: string; tx: Tx }[];
  registry?: { address: string; salt: string; deploy: Tx };
  campaigns: Record<string, { campaignId: string; chainId: string; allocationColor?: string; register?: Tx; evidence?: Tx; attest?: Tx[]; recorded?: string }>;
}

const loadState = (): State => (existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as State) : { network: 'preview', campaigns: {} });
const saveState = (s: State) => {
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s, null, 2) + '\n');
};
const txOf = (d: FinalizedTxRecord, ms: number): Tx => ({
  txId: String(d.txId),
  txHash: String(d.txHash),
  blockHeight: typeof d.blockHeight === 'number' ? d.blockHeight : null,
  status: String(d.status),
  at: new Date().toISOString(),
  ms,
});
const log = (m: string) => console.error(`[demo-setup ${new Date().toISOString().slice(11, 19)}] ${m}`);
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

/** Load .env.local into process.env for keys not already set (scripts are run without --env-file). */
function loadEnvFile(): void {
  if (!existsSync(ENV)) return;
  for (const line of readFileSync(ENV, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
}

async function timed<T>(f: () => Promise<T>): Promise<[T, number]> {
  const t0 = Date.now();
  const v = await f();
  return [v, Date.now() - t0];
}

async function main() {
  loadEnvFile();
  process.env.MIDNIGHT_NETWORK = process.env.MIDNIGHT_NETWORK || 'preview';
  const only = arg('only');
  const want = (step: string) => !only || only === step;
  const st = loadState();

  // 1. secrets (never printed)
  const adminSecret = fromHex(loadOrCreateSecret(ENV, 'OPENPALM_ADMIN_SECRET').value);
  const orgSecret = fromHex(loadOrCreateSecret(ENV, 'OPENPALM_DEMO_ORGANIZER_SECRET').value);
  const revSecrets = [1, 2, 3].map((i) => fromHex(loadOrCreateSecret(ENV, `OPENPALM_DEMO_REVIEWER_${i}_SECRET`).value));

  const s: NodeSession = await openNodeSession({ network: 'preview' });
  try {
    // 2. tUSD
    if (want('token') && !st.tusd) {
      log('deploying MockShieldedUSD (tUSD)…');
      const [d, ms] = await timed(() => deployContract(s.providers(TOKEN_ZK_DIR), { compiledContract: NodeCompiledToken } as never));
      const pub = (d as { deployTxData: { public: FinalizedTxRecord & { contractAddress: string } } }).deployTxData.public;
      const address = String(pub.contractAddress).toLowerCase();
      st.tusd = { address, color: rawTokenType(pad32(TUSD_DOMAIN), address), deploy: txOf(pub, ms) };
      writeEnvKey(ENV, 'NEXT_PUBLIC_TUSD_ADDRESS', address);
      process.env.NEXT_PUBLIC_TUSD_ADDRESS = address;
      saveState(st);
      log(`tUSD at ${address} (tx ${st.tusd.deploy.txHash})`);
    }
    const tusd = st.tusd?.address ?? readEnvKey(ENV, 'NEXT_PUBLIC_TUSD_ADDRESS');
    if (!tusd) throw new Error('tUSD not deployed');
    process.env.NEXT_PUBLIC_TUSD_ADDRESS = tusd;

    // 3. mint (two coins: exactly 100 tUSD for the demo pledge, and 500 tUSD spare)
    if (want('mint') && !(st.mints?.length)) {
      st.mints = [];
      const cpk = s.wallet.getCoinPublicKey();
      const epk = s.wallet.getEncryptionPublicKey();
      for (const amount of [100_000_000n, 500_000_000n]) {
        log(`minting ${amount} base units of tUSD to self…`);
        const [out, ms] = await timed(() =>
          submitCallTx(s.providers(TOKEN_ZK_DIR), {
            compiledContract: NodeCompiledToken,
            contractAddress: tusd,
            circuitId: 'mint',
            args: [{ bytes: encodeCoinPublicKey(cpk) }, amount, new Uint8Array(randomBytes(32))],
            additionalCoinEncPublicKeyMappings: new Map([[cpk, epk]]),
          } as never),
        );
        st.mints.push({ amount: amount.toString(), tx: txOf((out as { public: FinalizedTxRecord }).public, ms) });
        saveState(st);
        log(`minted (tx ${st.mints.at(-1)!.tx.txHash})`);
      }
    }

    // 4. registry
    if (want('registry') && !st.registry) {
      const salt = randomBytes(32);
      log('deploying OpenPalmRegistry…');
      const [d, ms] = await timed(() =>
        deployContract(s.providers(REGISTRY_ZK_DIR_NODE), {
          compiledContract: NodeCompiledRegistryB,
          privateStateId: REGISTRY_PRIVATE_STATE_ID,
          initialPrivateState: createRegistryPrivateState({ adminSecretKey: adminSecret }),
          args: [new Uint8Array(salt)],
        } as never),
      );
      const pub = (d as { deployTxData: { public: FinalizedTxRecord & { contractAddress: string } } }).deployTxData.public;
      const address = String(pub.contractAddress).toLowerCase();
      st.registry = { address, salt: salt.toString('hex'), deploy: txOf(pub, ms) };
      writeEnvKey(ENV, 'OPENPALM_REGISTRY_ADDRESS', address);
      writeEnvKey(ENV, 'NEXT_PUBLIC_REGISTRY_ADDRESS', address);
      saveState(st);
      log(`registry at ${address} (tx ${st.registry.deploy.txHash})`);
    }
    const registry = st.registry?.address ?? readEnvKey(ENV, 'OPENPALM_REGISTRY_ADDRESS');
    if (!registry) return;
    process.env.OPENPALM_REGISTRY_ADDRESS = registry;
    process.env.NEXT_PUBLIC_REGISTRY_ADDRESS = registry;

    if (!want('campaigns')) return;
    // 5. campaigns
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { buildRegisterParams, compareRegistration } = await import('../../src/server/registry');
    const { loadCampaignRow } = await import('../../src/server/campaigns');
    const { requireTokenColor } = await import('../../src/server/chain-config');
    const { readCampaignTerms } = await import('../../src/lib/midnight/server/read-registry');
    const { audit } = await import('../../src/server/campaigns');
    const registerArgs = (p: Awaited<ReturnType<typeof buildRegisterParams>>) => [
      fromHex(p.id), fromHex(p.metaCommitment), fromHex(p.fundingTokenColor),
      p.pNum, p.pDen, p.target, p.maxAlloc, p.minPledgeUnits, p.maxPledgeUnits,
      p.selfServe, p.deadlineSecs, fromHex(p.orgKey), fromHex(p.adminKey),
      p.revKeys.map(fromHex), p.requirePublication, BigInt(p.fee),
    ];
    const regProviders = () => s.providers(REGISTRY_ZK_DIR_NODE);
    const call = async (ps: Parameters<typeof createRegistryPrivateState>[0], circuitId: string, args: unknown[]) => {
      const p = regProviders();
      await p.privateStateProvider.forContract(registry).set(REGISTRY_PRIVATE_STATE_ID, createRegistryPrivateState(ps));
      const [out, ms] = await timed(() =>
        submitCallTx(p, { compiledContract: NodeCompiledRegistryB, contractAddress: registry, privateStateId: REGISTRY_PRIVATE_STATE_ID, circuitId, args } as never),
      );
      return txOf((out as { public: FinalizedTxRecord }).public, ms);
    };

    const slugs = arg('slug') ? [arg('slug')!] : [...SLUGS];
    for (const slug of slugs) {
      const { data: row0, error } = await db.from('campaigns').select('id,chain_campaign_id,app_status').eq('slug', slug).maybeSingle();
      if (error || !row0) throw new Error(`campaign ${slug} not found in Supabase: ${error?.message ?? 'no row'}`);
      const id = row0.id as string;
      const chainId = String(row0.chain_campaign_id).toLowerCase();
      const c = (st.campaigns[slug] ??= { campaignId: id, chainId });
      log(`${slug}: ${id} / chain id ${chainId.slice(0, 12)}…`);

      // a. public role keys (campaign-scoped); secrets stay in .env.local
      const orgKey = registryRoleKey('organizer', chainId, orgSecret);
      const adminKey = registryRoleKey('admin', chainId, adminSecret);
      const revKeys = revSecrets.map((sk) => registryRoleKey('reviewer', chainId, sk));
      const up = await db.from('campaigns').update({ organizer_key: orgKey, admin_key: adminKey }).eq('id', id).select('id');
      if (up.error) throw new Error(`role keys: ${up.error.message}`);
      for (const [slot, k] of revKeys.entries()) {
        const r = await db.from('reviewers').update({ reviewer_commitment: k }).eq('campaign_id', id).eq('slot', slot).select('slot');
        if (r.error || !r.data?.length) throw new Error(`reviewer ${slot} key: ${r.error?.message ?? 'no reviewer row'}`);
      }

      // b. register with exactly the params the registration route will expect
      const row = await loadCampaignRow(db as never, id);
      const expected = await buildRegisterParams(db as never, row, await requireTokenColor());
      if (!c.register) {
        log(`${slug}: registerCampaign…`);
        c.register = await call({ adminSecretKey: adminSecret }, 'registerCampaign', registerArgs(expected));
        c.allocationColor = allocationColorFor(registry, chainId);
        saveState(st);
        log(`${slug}: registered (tx ${c.register.txHash})`);
      }

      // c. publication: organizer evidence + 2-of-3 reviewer approvals
      // registerCampaign opens the publication round itself (over the metadata commitment),
      // so the organiser submits nothing here; submitEvidence(3) is only for a re-submission after rejection.
      if (process.env.DEMO_RESUBMIT_PUBLICATION === '1' && !c.evidence) {
        const sha = createHash('sha256').update(expected.metaCommitment, 'hex').digest();
        log(`${slug}: submitEvidence(publication)…`);
        c.evidence = await call({ organizerSecretKey: orgSecret }, 'submitEvidence', [fromHex(chainId), BigInt(PUBLICATION_SUBJECT), new Uint8Array(sha)]);
        saveState(st);
      }
      c.attest ??= [];
      for (let i = c.attest.length; i < 2; i++) {
        log(`${slug}: reviewer ${i + 1} attest(approve)…`);
        c.attest.push(await call({ reviewerSecretKey: revSecrets[i]! }, 'attest', [fromHex(chainId), BigInt(PUBLICATION_SUBJECT), true]));
        saveState(st);
      }

      // d. record registration (same checks + update as POST /registration)
      if (!c.recorded) {
        const read = await readCampaignTerms(registry, chainId);
        if (!read.ok) throw new Error(`registry read: ${read.error.message}`);
        const chain = read.value as Parameters<typeof compareRegistration>[1];
        const mismatches = compareRegistration(expected, chain);
        if (mismatches.length) throw new Error(`terms mismatch: ${JSON.stringify(mismatches)}`);
        const now = new Date().toISOString();
        const u = await db
          .from('campaigns')
          .update({
            app_status: 'live',
            registry_address: registry,
            campaign_registered_tx: c.register!.txHash,
            registered_at: now,
            funding_color: chain.fundingColor,
            allocation_color: chain.allocation.color,
            metadata_hash: expected.metaCommitment,
            live_at: now,
          })
          .eq('id', id)
          .eq('app_status', 'ready_to_deploy')
          .select('id');
        if (u.error) throw new Error(`go-live: ${u.error.message}`);
        await audit(db as never, {
          campaignId: id,
          type: 'campaign.registered',
          actorId: null,
          txHash: c.register!.txHash,
          metadata: { registryAddress: registry, allocationColor: chain.allocation.color, txVerifiedOnIndexer: true, by: 'scripts/deploy/demo-setup.ts' },
        });
        c.recorded = now;
        saveState(st);
        log(`${slug}: live`);
      }
    }
  } finally {
    await s.stop();
  }
  console.log(JSON.stringify(loadState(), null, 2));
}

main().then(
  () => process.exit(0),
  (e) => {
    let cur: unknown = e;
    for (let i = 0; cur && i < 6; i++) {
      const er = cur as { message?: string; name?: string; cause?: unknown; _tag?: string };
      console.error(`${'  '.repeat(i)}${er.name ?? er._tag ?? 'Error'}: ${er.message ?? String(cur)}`);
      cur = er.cause;
    }
    process.exit(1);
  },
);
