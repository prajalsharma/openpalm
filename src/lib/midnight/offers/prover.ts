// Proving for Ledger 9 transactions (offers, contract calls, deploys), node only.
//
// Two backends, chosen by env:
//   (a) PROOF_SERVER_URL set and reachable (and MIDNIGHT_PROVER != 'wasm')
//       → a proof server (Docker image midnightntwrk/proof-server 9.0.0).
//   (b) otherwise → the in-process WASM prover from
//       @midnightntwrk/wallet-sdk-prover-client (web-worker + zkir-v3). No Docker.
//       Native circuit keys (zswap spend/output/sign, dust spend) and the BLS SRS
//       are fetched from the ledger's key source (https://srs.midnight.network/,
//       integrity-checked by the SDK); contract circuit keys are read from
//       contracts/managed/<Contract>/{keys,zkir}.
//
// The same ledger ProvingProvider backs both `prove(tx)` (our own offer and
// settle transactions) and `proofProvider` (midnight-js deployContract /
// submitCallTx), via createLedger9ProofProvider.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Effect } from 'effect';
import { CostModel, type ProvingKeyMaterial, type ProvingProvider, type UnprovenTransaction } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { createLedger9ProofProvider, type ProofProvider } from '@midnight-ntwrk/midnight-js-types';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { WasmProver, HttpProverClient } from '@midnightntwrk/wallet-sdk-prover-client/effect';
import * as zkirV3 from '@midnightntwrk/zkir-v3';
import type { UnboundTransaction } from '../handles';

export type { UnboundTransaction };

export type ProverKind = 'proof-server' | 'wasm';

export interface ProverOptions {
  /** Force a backend; default: proof server when PROOF_SERVER_URL is set and reachable, else wasm. */
  kind?: ProverKind;
  proofServerUrl?: string;
  /** Compiled contract dirs (`contracts/managed/<Name>`) whose circuit keys may be needed. */
  contractKeysDirs?: string[];
}

export interface Prover {
  kind: ProverKind;
  /** Low-level ledger proving provider. */
  provingProvider: ProvingProvider;
  /** For midnight-js (deployContract / submitCallTx). Proof-server mode: needs `zkDir`. */
  proofProvider(zkDir?: string): ProofProvider;
  /** Proves an unbalanced, unproven Ledger 9 transaction → proven, unbound. */
  prove(tx: UnprovenTransaction): Promise<UnboundTransaction>;
  proveTimed(tx: UnprovenTransaction): Promise<{ tx: UnboundTransaction; ms: number }>;
}

type KeyMaterialProvider = {
  lookupKey(keyLocation: string): Promise<ProvingKeyMaterial | undefined>;
  getParams(k: number): Promise<Uint8Array>;
};

/** Contract circuit keys from compiled dirs; native circuits + SRS from the SDK's Ledger 9 source. */
export function contractKeyMaterialProvider(dirs: string[]): KeyMaterialProvider {
  const base = WasmProver.makeV9KeyMaterialProvider() as unknown as KeyMaterialProvider;
  const cache = new Map<string, ProvingKeyMaterial>();
  return {
    async lookupKey(keyLocation) {
      if (process.env.OPENPALM_PROVER_DEBUG === '1') console.error(`[prover] lookupKey ${keyLocation}`);
      if (keyLocation.startsWith('midnight/')) return base.lookupKey(keyLocation);
      // Ledger 9 contract key locations look like `contract:<address>/<circuit>?vk=<verifier-key hash>`.
      const circuit = path.basename(keyLocation.split('?')[0]!);
      const hit = cache.get(keyLocation);
      if (hit) return hit;
      for (const dir of dirs) {
        try {
          const [proverKey, verifierKey, ir] = await Promise.all([
            readFile(path.join(dir, 'keys', `${circuit}.prover`)),
            readFile(path.join(dir, 'keys', `${circuit}.verifier`)),
            readFile(path.join(dir, 'zkir', `${circuit}.bzkir`)),
          ]);
          const km = { proverKey: new Uint8Array(proverKey), verifierKey: new Uint8Array(verifierKey), ir: new Uint8Array(ir) };
          cache.set(keyLocation, km);
          return km;
        } catch {
          /* not in this dir */
        }
      }
      return base.lookupKey(keyLocation);
    },
    getParams: (k) => base.getParams(k),
  };
}

export const MANAGED_DIR = path.resolve(process.cwd(), 'contracts', 'managed');
export const ALL_CONTRACT_DIRS = ['OpenPalmRegistry', 'MockShieldedUSD', 'CampaignEscrow'].map((c) => path.join(MANAGED_DIR, c));

async function proofServerReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(new URL('/health', url), { signal: AbortSignal.timeout(2_000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function makeProver(opts: ProverOptions = {}): Promise<Prover> {
  const url = opts.proofServerUrl ?? process.env.PROOF_SERVER_URL?.trim();
  let kind: ProverKind = opts.kind ?? 'wasm';
  if (!opts.kind && process.env.MIDNIGHT_PROVER !== 'wasm' && url && (await proofServerReachable(url))) kind = 'proof-server';
  let provingProvider: ProvingProvider;
  if (kind === 'proof-server') {
    const client = await Effect.runPromise(HttpProverClient.create({ url: new URL(url!) }) as never);
    provingProvider = (client as { asProvingProvider(): ProvingProvider }).asProvingProvider();
  } else {
    const km = contractKeyMaterialProvider(opts.contractKeysDirs ?? ALL_CONTRACT_DIRS);
    const svc = await Effect.runPromise(WasmProver.create({ keyMaterialProvider: km as never }) as never);
    const native = (svc as { asProvingProvider(): ProvingProvider }).asProvingProvider();
    // wallet-sdk-prover-client 2.0.0's worker checks IR with zkir-v2 only, but Compact 0.36
    // emits `ir-source[v3-generic]` for contract circuits. Contract circuits (key location
    // `contract:<address>/<circuit>?vk=…`) therefore go to zkir-v3 in-process; native
    // zswap/dust circuits stay on the SDK worker.
    const contract = zkirV3.provingProvider(km as never);
    const isContract = (loc: string) => loc.startsWith('contract:');
    provingProvider = {
      lookupKey: (loc) => km.lookupKey(loc),
      check: (pre, loc) => (isContract(loc) ? contract.check(pre, loc) : native.check(pre, loc)),
      prove: (pre, loc, b) => (isContract(loc) ? contract.prove(pre, loc, b) : native.prove(pre, loc, b)),
    };
  }
  if (process.env.OPENPALM_PROVER_DEBUG === '1') {
    // Logs key locations and error messages only — never preimages or witnesses.
    const inner = provingProvider;
    provingProvider = {
      lookupKey: async (loc) => {
        console.error(`[prover] provider.lookupKey ${loc}`);
        const r = await inner.lookupKey(loc);
        console.error(`[prover] provider.lookupKey ${loc} → ${r ? 'found' : 'MISSING'}`);
        return r;
      },
      check: async (pre, loc) => {
        console.error(`[prover] check ${loc}`);
        try {
          return await inner.check(pre, loc);
        } catch (e) {
          console.error(`[prover] check ${loc} failed: ${e instanceof Error ? e.message : String(e)}`);
          throw e;
        }
      },
      prove: async (pre, loc, b) => {
        const t0 = Date.now();
        console.error(`[prover] prove ${loc}`);
        try {
          const out = await inner.prove(pre, loc, b);
          console.error(`[prover] prove ${loc} ok ${Date.now() - t0} ms`);
          return out;
        } catch (e) {
          console.error(`[prover] prove ${loc} failed: ${e instanceof Error ? e.message : String(e)}`);
          throw e;
        }
      },
    };
  }
  const prove = (tx: UnprovenTransaction) => tx.prove(provingProvider, CostModel.initialCostModel()) as Promise<UnboundTransaction>;
  return {
    kind,
    provingProvider,
    proofProvider(zkDir?: string) {
      if (kind === 'proof-server' && zkDir) return httpClientProofProvider(url!, new NodeZkConfigProvider<string>(zkDir));
      return createLedger9ProofProvider(provingProvider);
    },
    prove,
    async proveTimed(tx) {
      const t0 = Date.now();
      const out = await prove(tx);
      return { tx: out, ms: Date.now() - t0 };
    },
  };
}
