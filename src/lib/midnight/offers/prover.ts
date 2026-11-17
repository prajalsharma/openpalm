// Proving for UNBALANCED transactions (offers and settlement calls), node only.
//
// Two providers, chosen by env:
//   (a) PROOF_SERVER_URL set  → the usual proof server (Docker, port 6300).
//   (b) otherwise             → `makeWasmProvingService()` from
//       @midnight-ntwrk/wallet-sdk-capabilities: proves IN-PROCESS in a Node
//       worker (web-worker + zkir-v2 WASM). No Docker. It fetches the Zswap/Dust
//       prover keys and the BLS SRS (`bls_midnight_2p<k>`) from Midnight's public
//       S3 bucket on first use (no MIDNIGHT_PARAM_SOURCE env; the URL is fixed in
//       the SDK), then caches them in memory for the process lifetime.
//       Measured on this Mac (M-series, Node 22): 1-in/2-out offer ≈ 208 s cold
//       (downloads included); see docs/OFFER_FILE_VALIDATION_REPORT.md for warm.
//
// Contract calls: the WASM key-material provider only knows the native circuits
// (midnight/zswap/{spend,output,sign}, midnight/dust/spend). To prove a Compact
// circuit (e.g. the registry's `settle`) without Docker, pass `contractKeysDir`
// and we serve `<circuit>.prover/.verifier` + `zkir/<circuit>.bzkir` from the
// compiled `contracts/managed/<Contract>` directory, falling back to S3 for the
// native ones.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ProvingKeyMaterial, UnprovenTransaction } from '@midnight-ntwrk/ledger-v8';
import {
  makeServerProvingService,
  makeWasmProvingService,
  type ProvingService,
  type UnboundTransaction,
} from '@midnight-ntwrk/wallet-sdk-capabilities/proving';
import { WasmProver } from '@midnight-ntwrk/wallet-sdk-prover-client/effect';

export type { UnboundTransaction };

export type ProverKind = 'proof-server' | 'wasm';

export interface ProverOptions {
  /** Force a kind; default: 'proof-server' when PROOF_SERVER_URL is set and reachable, else 'wasm'. */
  kind?: ProverKind;
  proofServerUrl?: string;
  /** Directory of a compiled Compact contract (`contracts/managed/<Name>`) whose circuit keys the WASM prover may need. */
  contractKeysDir?: string;
}

export interface Prover {
  kind: ProverKind;
  service: ProvingService<UnboundTransaction>;
  /** Proves an unbalanced, unproven transaction. Returns the UNBOUND proven tx (markers signature/proof/pre-binding). */
  prove(tx: UnprovenTransaction): Promise<UnboundTransaction>;
  /** Same, with wall-clock timing. */
  proveTimed(tx: UnprovenTransaction): Promise<{ tx: UnboundTransaction; ms: number }>;
}

type KeyMaterialProvider = {
  lookupKey(keyLocation: string): Promise<ProvingKeyMaterial | undefined>;
  getParams(k: number): Promise<Uint8Array>;
};

/** Key material for a compiled contract dir, falling back to the SDK's S3 provider for native circuits. */
export function contractKeyMaterialProvider(contractKeysDir: string): KeyMaterialProvider {
  const base = WasmProver.makeDefaultKeyMaterialProvider() as KeyMaterialProvider;
  const cache = new Map<string, ProvingKeyMaterial>();
  return {
    async lookupKey(keyLocation) {
      // Native circuits keep their S3 location ("midnight/zswap/spend" …).
      if (keyLocation.startsWith('midnight/')) return base.lookupKey(keyLocation);
      const circuit = path.basename(keyLocation);
      const hit = cache.get(circuit);
      if (hit) return hit;
      try {
        const [proverKey, verifierKey, ir] = await Promise.all([
          readFile(path.join(contractKeysDir, 'keys', `${circuit}.prover`)),
          readFile(path.join(contractKeysDir, 'keys', `${circuit}.verifier`)),
          readFile(path.join(contractKeysDir, 'zkir', `${circuit}.bzkir`)),
        ]);
        const km = { proverKey: new Uint8Array(proverKey), verifierKey: new Uint8Array(verifierKey), ir: new Uint8Array(ir) };
        cache.set(circuit, km);
        return km;
      } catch {
        return undefined;
      }
    },
    getParams: (k) => base.getParams(k),
  };
}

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
  if (!opts.kind && url && (await proofServerReachable(url))) kind = 'proof-server';
  const service =
    kind === 'proof-server'
      ? makeServerProvingService({ provingServerUrl: new URL(url!) })
      : makeWasmProvingService(
          opts.contractKeysDir ? { keyMaterialProvider: contractKeyMaterialProvider(opts.contractKeysDir) } : undefined,
        );
  const prove = (tx: UnprovenTransaction) => service.prove(tx);
  return {
    kind,
    service,
    prove,
    async proveTimed(tx) {
      const t0 = Date.now();
      const out = await prove(tx);
      return { tx: out, ms: Date.now() - t0 };
    },
  };
}
