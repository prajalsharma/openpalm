// Node-only headless wallet for the Offer File PoC and the settler.
// Same construction as testkit's FluentWalletBuilder.buildWithoutStarting()
// (WalletSeeds → WalletFactory → WalletFacade), with one change: the facade's
// proving service is injectable, so balancing (DUST spend proofs) works with
// the Docker-free WASM prover. Never logs seeds or secret keys.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import {
  DustSecretKey,
  LedgerParameters,
  ZswapSecretKeys,
  type CoinPublicKey,
  type EncPublicKey,
  type FinalizedTransaction,
} from '@midnight-ntwrk/ledger-v8';
import {
  InMemoryTransactionHistoryStorage,
  MidnightBech32m,
  ShieldedAddress,
  ShieldedCoinPublicKey,
  ShieldedEncryptionPublicKey,
  WalletEntrySchema,
  WalletFacade,
  createKeystore,
  mergeWalletEntries,
  type DefaultConfiguration,
  type FacadeState,
  type UnshieldedKeystore,
} from '@midnight-ntwrk/wallet-sdk';
import { WalletFactory, WalletSeeds } from '@midnight-ntwrk/testkit-js';
import type { ProvingService, UnboundTransaction } from '@midnight-ntwrk/wallet-sdk-capabilities/proving';
import * as Rx from 'rxjs';
import type { NetworkConfig } from '../config';

export interface WalletAddresses {
  shielded: string;
  unshielded: string;
  coinPublicKey: CoinPublicKey;
  encryptionPublicKey: EncPublicKey;
}

/** Read KEY from an env file; '' when absent/empty. */
export function readEnvKey(file: string, key: string): string {
  if (!existsSync(file)) return '';
  const line = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * The seed in `file` under `key`; generates 32 random bytes and writes them
 * (mode 600) if missing. Returns { seed, created }. The caller must never print it.
 */
export function loadOrCreateSeed(file: string, key = 'MIDNIGHT_SEED'): { seed: string; created: boolean } {
  const existing = process.env[key]?.trim() || readEnvKey(file, key);
  if (existing) {
    if (!/^[0-9a-fA-F]{64}$/.test(existing)) throw new Error(`${key} must be 64 hex chars.`);
    return { seed: existing.toLowerCase(), created: false };
  }
  const seed = randomBytes(32).toString('hex');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  const next = re.test(text) ? text.replace(re, `${key}=${seed}`) : `${text}${text.endsWith('\n') || !text ? '' : '\n'}${key}=${seed}\n`;
  writeFileSync(file, next, { mode: 0o600 });
  chmodSync(file, 0o600);
  return { seed, created: true };
}

export function seedsOf(seedHex: string) {
  return WalletSeeds.fromMasterSeed(seedHex);
}

/** Addresses derive from the seed alone (no network calls). */
export function deriveAddresses(seedHex: string, networkId: string): WalletAddresses {
  const seeds = seedsOf(seedHex);
  const zsk = ZswapSecretKeys.fromSeed(seeds.shielded);
  const shielded = MidnightBech32m.encode(
    networkId,
    new ShieldedAddress(
      ShieldedCoinPublicKey.fromHexString(zsk.coinPublicKey),
      ShieldedEncryptionPublicKey.fromHexString(zsk.encryptionPublicKey),
    ),
  ).asString();
  const unshielded = createKeystore(seeds.unshielded, networkId).getBech32Address().asString();
  return { shielded, unshielded, coinPublicKey: zsk.coinPublicKey, encryptionPublicKey: zsk.encryptionPublicKey };
}

export class NodeWallet {
  private constructor(
    readonly facade: WalletFacade,
    readonly zswapSecretKeys: ZswapSecretKeys,
    readonly dustSecretKey: DustSecretKey,
    readonly keystore: UnshieldedKeystore,
    readonly addresses: WalletAddresses,
  ) {}

  static async open(
    seedHex: string,
    c: NetworkConfig,
    provingService?: ProvingService<UnboundTransaction>,
  ): Promise<NodeWallet> {
    const seeds = seedsOf(seedHex);
    const config = {
      indexerClientConnection: { indexerHttpUrl: c.indexer, indexerWsUrl: c.indexerWS },
      provingServerUrl: new URL(c.proofServer),
      networkId: c.networkId,
      relayURL: new URL(c.nodeWS),
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
      costParameters: { feeBlocksMargin: 5, additionalFeeOverhead: 1_000n, ledgerParams: LedgerParameters.initialParameters() },
    } as unknown as DefaultConfiguration;
    const keystore = createKeystore(seeds.unshielded, c.networkId);
    const shielded = WalletFactory.createShieldedWallet(config as never, seeds.shielded);
    const unshielded = WalletFactory.createUnshieldedWallet(config as never, keystore);
    const dust = WalletFactory.createDustWallet(config as never, seeds.dust, {
      ledgerParams: LedgerParameters.initialParameters(),
      additionalFeeOverhead: 1_000n,
      feeBlocksMargin: 5,
    });
    const facade = await WalletFacade.init({
      configuration: config,
      shielded: () => shielded,
      unshielded: () => unshielded,
      dust: () => dust,
      ...(provingService ? { provingService: () => provingService } : {}),
    });
    const zsk = ZswapSecretKeys.fromSeed(seeds.shielded);
    const dsk = DustSecretKey.fromSeed(seeds.dust);
    await facade.start(zsk, dsk);
    return new NodeWallet(facade, zsk, dsk, keystore, deriveAddresses(seedHex, c.networkId));
  }

  state(): Promise<FacadeState> {
    return Rx.firstValueFrom(this.facade.state());
  }

  /** Wait until shielded+unshielded+dust report strictly complete sync. */
  async waitSynced(timeoutMs: number, onTick?: (s: FacadeState) => void): Promise<FacadeState> {
    const done = (p: unknown) =>
      !!p && typeof (p as { isStrictlyComplete?: () => boolean }).isStrictlyComplete === 'function' &&
      (p as { isStrictlyComplete: () => boolean }).isStrictlyComplete();
    return Rx.firstValueFrom(
      this.facade.state().pipe(
        Rx.tap((s) => onTick?.(s)),
        Rx.filter((s) => done(s.shielded.state.progress) && done(s.unshielded.progress) && done(s.dust.state.progress)),
        Rx.timeout({ first: timeoutMs }),
      ),
    );
  }

  /** Balance an UNBOUND proven tx with DUST (and any missing tokens), sign, bind. */
  async balance(tx: UnboundTransaction, ttl: Date = new Date(Date.now() + 30 * 60_000)): Promise<FinalizedTransaction> {
    const recipe = await this.facade.balanceUnboundTransaction(
      tx,
      { shieldedSecretKeys: this.zswapSecretKeys, dustSecretKey: this.dustSecretKey },
      { ttl },
    );
    const signed = await this.facade.signRecipe(recipe, (p) => this.keystore.signData(p));
    return this.facade.finalizeRecipe(signed);
  }

  submit(tx: FinalizedTransaction): Promise<string> {
    return this.facade.submitTransaction(tx).then(String);
  }

  /** Self-transfer of `amount` (proves via the facade's proving service, pays DUST). */
  async selfTransfer(tokenType: string, amount: bigint, ttl = new Date(Date.now() + 30 * 60_000)): Promise<FinalizedTransaction> {
    const recipe = await this.facade.transferTransaction(
      [{ type: 'shielded', outputs: [{ type: tokenType, receiverAddress: this.ownShieldedAddress(), amount }] }],
      { shieldedSecretKeys: this.zswapSecretKeys, dustSecretKey: this.dustSecretKey },
      { ttl, payFees: true },
    );
    const signed = await this.facade.signRecipe(recipe, (p) => this.keystore.signData(p));
    return this.facade.finalizeRecipe(signed);
  }

  ownShieldedAddress(): ShieldedAddress {
    return new ShieldedAddress(
      ShieldedCoinPublicKey.fromHexString(this.zswapSecretKeys.coinPublicKey),
      ShieldedEncryptionPublicKey.fromHexString(this.zswapSecretKeys.encryptionPublicKey),
    );
  }

  stop(): Promise<void> {
    return this.facade.stop();
  }
}

/** Adapter: a synced NodeWallet as the PledgeWallet the offer builder needs. */
export function pledgeWalletOf(w: NodeWallet, networkId: import('@/lib/chain/types').NetworkId) {
  return {
    networkId,
    secretKeys: w.zswapSecretKeys,
    async snapshot() {
      const s = await w.state();
      return { localState: s.shielded.state.state, coins: s.shielded.availableCoins.map((c) => c.coin) };
    },
  };
}
