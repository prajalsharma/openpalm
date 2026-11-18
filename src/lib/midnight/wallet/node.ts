// Node-only wallet helpers for the Offer File PoC, deploy scripts and the settler
// (Ledger 9 / wallet-sdk 2). The wallet itself is MidnightWalletProvider
// (../node/wallet.ts, adapted from midnight-examples). Never logs seeds or keys.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import pino from 'pino';
import { WebSocket } from 'ws';
import * as Option from 'effect/Option';
import {
  ZswapSecretKeys,
  type FinalizedTransaction,
  type QualifiedShieldedCoinInfo,
  type ZswapLocalState,
} from '@midnight-ntwrk/midnight-js-protocol/v9';
import {
  MidnightBech32m,
  ShieldedAddress,
  ShieldedCoinPublicKey,
  ShieldedEncryptionPublicKey,
  VariantState,
  createKeystore,
  type FacadeState,
} from '@midnightntwrk/wallet-sdk';
import { V2Tag, type CoreWallet } from '@midnightntwrk/wallet-sdk-shielded/v2';
import { WalletSeeds } from '@midnight-ntwrk/testkit-js';
import * as Rx from 'rxjs';
import type { NetworkId } from '@/lib/chain/types';
import type { NetworkConfig } from '../config';
import { MidnightWalletProvider, syncWallet, waitForNightThenDust } from '../node/wallet';
import { envConfigOf } from '../node/session';
import { finalizedFromHandle, unboundHandle, type UnboundTransaction } from '../handles';
import type { PledgeWallet } from '../offers/build';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WebSocket;

export interface WalletAddresses {
  shielded: string;
  unshielded: string;
  coinPublicKey: string;
  encryptionPublicKey: string;
}

/** Read KEY from an env file; '' when absent/empty. */
export function readEnvKey(file: string, key: string): string {
  if (!existsSync(file)) return '';
  const line = readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') : '';
}

/** Write KEY=value into an env file (mode 600), replacing an existing line. */
export function writeEnvKey(file: string, key: string, value: string): void {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  const next = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text}${text.endsWith('\n') || !text ? '' : '\n'}${key}=${value}\n`;
  writeFileSync(file, next, { mode: 0o600 });
  chmodSync(file, 0o600);
}

/** The 32-byte hex secret under `key`; generated (and written, mode 600) when empty. Never print it. */
export function loadOrCreateSecret(file: string, key: string): { value: string; created: boolean } {
  const existing = process.env[key]?.trim() || readEnvKey(file, key);
  if (existing) {
    if (!/^[0-9a-fA-F]{64}$/.test(existing)) throw new Error(`${key} must be 64 hex chars.`);
    return { value: existing.toLowerCase(), created: false };
  }
  const value = randomBytes(32).toString('hex');
  writeEnvKey(file, key, value);
  return { value, created: true };
}

export function loadOrCreateSeed(file: string, key = 'MIDNIGHT_SEED'): { seed: string; created: boolean } {
  const r = loadOrCreateSecret(file, key);
  return { seed: r.value, created: r.created };
}

/** Addresses derive from the seed alone (no network calls). */
export function deriveAddresses(seedHex: string, networkId: string): WalletAddresses {
  const seeds = WalletSeeds.fromMasterSeed(seedHex);
  const zsk = ZswapSecretKeys.fromSeed(seeds.shielded);
  const shielded = MidnightBech32m.encode(
    networkId,
    new ShieldedAddress(
      ShieldedCoinPublicKey.fromHexString(zsk.coinPublicKey),
      ShieldedEncryptionPublicKey.fromHexString(zsk.encryptionPublicKey),
    ),
  ).asString();
  const unshielded = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, networkId as never).getBech32Address().asString();
  return { shielded, unshielded, coinPublicKey: zsk.coinPublicKey, encryptionPublicKey: zsk.encryptionPublicKey };
}

/** Ledger 9 local Zswap state + spendable coins from a facade state (wallet-sdk 2 seals the core state per variant). */
export function shieldedSnapshotOf(s: FacadeState): { localState: ZswapLocalState; coins: QualifiedShieldedCoinInfo[] } {
  const core = Option.getOrThrowWith(VariantState.unwrapFor<CoreWallet>(s.shielded.state, V2Tag), () => new Error('shielded wallet is not on the Ledger 9 variant yet'));
  return { localState: core.state as unknown as ZswapLocalState, coins: s.shielded.availableCoins.map((c) => c.coin as unknown as QualifiedShieldedCoinInfo) };
}

const isDone = (p: unknown) =>
  !!p && typeof (p as { isStrictlyComplete?: () => boolean }).isStrictlyComplete === 'function' &&
  (p as { isStrictlyComplete: () => boolean }).isStrictlyComplete();

export class NodeWallet {
  private constructor(
    readonly provider: MidnightWalletProvider,
    readonly config: NetworkConfig,
    readonly addresses: WalletAddresses,
  ) {}

  static async open(seedHex: string, c: NetworkConfig): Promise<NodeWallet> {
    const logger = pino({ level: process.env.LOG_LEVEL ?? 'warn' });
    const provider = await MidnightWalletProvider.build(logger, envConfigOf(c), { kind: 'seed', value: seedHex });
    await provider.start();
    return new NodeWallet(provider, c, deriveAddresses(seedHex, c.networkId));
  }

  get facade() {
    return this.provider.wallet;
  }
  get keystore() {
    return this.provider.unshieldedKeystore;
  }
  get zswapSecretKeys(): ZswapSecretKeys {
    return this.provider.shieldedSecretKeys;
  }

  state(): Promise<FacadeState> {
    return Rx.firstValueFrom(this.facade.state());
  }

  /** Sync all three sub-wallets (and save state to .wallet-state/). */
  async waitSynced(timeoutMs: number): Promise<FacadeState> {
    const logger = pino({ level: process.env.LOG_LEVEL ?? 'warn' });
    return syncWallet(logger, this.facade, timeoutMs);
  }

  progressSummary(s: FacadeState) {
    return { shielded: isDone(s.shielded.progress), unshielded: isDone(s.unshielded.progress), dust: isDone(s.dust.progress) };
  }

  /** Wait for NIGHT, register it for DUST and wait for usable DUST (tip-jar funding gate). */
  async ensureDust(): Promise<void> {
    const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
    await waitForNightThenDust(logger, this.facade, this.keystore, envConfigOf(this.config), this.config.faucet);
  }

  /** The wallet's local Zswap state (spend witnesses) and its spendable coins. */
  async shieldedSnapshot(): Promise<{ localState: ZswapLocalState; coins: QualifiedShieldedCoinInfo[] }> {
    return shieldedSnapshotOf(await this.state());
  }

  /** Balance an UNBOUND proven tx (DUST + any missing tokens), sign, bind. */
  async balance(tx: UnboundTransaction, ttl: Date = new Date(Date.now() + 30 * 60_000)): Promise<FinalizedTransaction> {
    const answer = await this.provider.balanceTx(unboundHandle(tx) as never, ttl);
    const bytes = answer instanceof Uint8Array ? answer : answer.serialize();
    return finalizedFromHandle({ era: 'v9', serialize: () => bytes } as never);
  }

  submit(tx: FinalizedTransaction): Promise<string> {
    return this.provider.submitTx(tx);
  }

  ownShieldedAddress(): ShieldedAddress {
    return this.provider.getShieldedAddress();
  }

  stop(): Promise<void> {
    return this.provider.stop();
  }
}

/** Adapter: a synced NodeWallet as the PledgeWallet the offer builder needs. */
export function pledgeWalletOf(w: NodeWallet, networkId: NetworkId): PledgeWallet {
  return {
    networkId,
    secretKeys: w.zswapSecretKeys,
    snapshot: () => w.shieldedSnapshot(),
  };
}
