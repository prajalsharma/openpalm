// The browser ChainAdapter. Loaded lazily by getChainAdapter() (./index.ts):
// importing this module pulls in the ledger/runtime WASM.
//
// Every write resolves only after midnight-js has seen the transaction in
// the indexer with status SucceedEntirely (submitCallTx / deployContract wait
// on publicDataProvider.watchForTxData), and returns that real TxRef.
'use client';

import type { ConnectedAPI } from '@midnight-ntwrk/dapp-connector-api';
import { connectWallet, listWallets, rememberWallet, WalletConnectError } from './discovery';
import { networkLabel } from '@/lib/auth/siwm';
import { deployContract, submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { encodeCoinPublicKey, encodeShieldedCoinInfo } from '@midnight-ntwrk/midnight-js-protocol/compact-runtime';
import { Transaction, createShieldedCoinInfo, rawTokenType } from '@midnight-ntwrk/midnight-js-protocol/ledger';
import type { FinalizedTxData, PublicDataProvider } from '@midnight-ntwrk/midnight-js-types';
import { getMidnightConfig } from '@/lib/midnight/config';
import {
  CompiledEscrow,
  CompiledRegistry,
  CompiledToken,
  REGISTRY_PRIVATE_STATE_ID_B,
  REGISTRY_ZK_PATH,
  createRegistryPrivateStateB,
  ESCROW_PRIVATE_STATE_ID,
  ESCROW_ZK_PATH,
  TOKEN_ZK_PATH,
  createPrivateState,
  escrowPure,
  type CampaignPrivateState,
  type EscrowCircuit,
} from '@/lib/midnight/contracts';
import { TUSD_DOMAIN, fromHex, isHex, normalizeHex, pad32, randomBytes32, roleDomain, toHex } from '@/lib/midnight/encoding';
import { ChainFailure, fail, failure, ok, toChainError } from '@/lib/midnight/errors';
import { readStateVia } from '@/lib/midnight/read-core';
import { constructorArgs, validateDeployParams } from '@/lib/midnight/deploy-params';
import { stateFromJson } from '@/lib/midnight/state';
import {
  browserPublicDataProvider,
  createBrowserProviders,
  memoryPrivateStateProvider,
  walletKeys,
  withStages,
  type AnyProviders,
  type WalletKeys,
} from '@/lib/midnight/browser/providers';
import type {
  CampaignOnChainState,
  ChainAdapter,
  CircuitName,
  ContributionReceipt,
  DeployCampaignParams,
  Hex,
  OnStage,
  Result,
  Role,
  RoleIdentity,
  TxRef,
  WalletSession,
} from './types';
import { LocalVault, fromStored, toStored } from './vault';
import { OfferCodecError, decodeOffer, toDecodedOffer } from '@/lib/midnight/offers/codec';
import type { CampaignTerms, DecodedOffer, OfferStatus, PledgeReceipt } from '@/types/offers';

export type { OfferStatusView } from './types';
import type { OfferStatusView } from './types';

const OFFERS_API_BASE = (process.env.NEXT_PUBLIC_OFFERS_API_URL ?? '').replace(/\/$/, '');

/** How long we wait for a submitted transaction to be finalized before reporting TIMEOUT. */
const FINALIZE_TIMEOUT_MS = 15 * 60_000;
const MAX_MINT = 1_000_000_000n;

interface Connection {
  api: ConnectedAPI;
  walletId: string;
  walletName: string;
  walletIcon: string | null;
  unshieldedAddress: string | null;
  keys: WalletKeys & { shieldedAddress: string };
  indexerUrl: string;
  publicData: PublicDataProvider;
  escrow: AnyProviders;
  token: AnyProviders;
  registry: AnyProviders;
  registryPrivate: ReturnType<typeof memoryPrivateStateProvider<ReturnType<typeof createRegistryPrivateStateB>>>;
  escrowPrivate: ReturnType<typeof memoryPrivateStateProvider<CampaignPrivateState>>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () =>
        reject(
          failure(
            'TIMEOUT',
            'Still waiting for the network to finalize this. It may still go through; check again in a few minutes.',
          ),
        ),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export class OpenPalmChainAdapter implements ChainAdapter {
  readonly network;
  private readonly config = getMidnightConfig();
  private readonly tusdAddress: Hex;
  private readonly proofServerUrl: string | undefined;
  private readonly vault = new LocalVault();
  private conn: Connection | null = null;
  private session: WalletSession | null = null;
  private readOnlyPublicData: PublicDataProvider | null = null;

  constructor() {
    this.network = this.config.networkId;
    setNetworkId(this.network);
    this.tusdAddress = normalizeHex(process.env.NEXT_PUBLIC_TUSD_ADDRESS ?? '');
    // Optional: prove with a local proof server instead of the wallet.
    this.proofServerUrl = process.env.NEXT_PUBLIC_PROOF_SERVER_URL || undefined;
  }

  // ───────── wallet ─────────

  isWalletAvailable(): boolean {
    return listWallets().some((w) => w.supported);
  }

  async connect(walletId?: string): Promise<Result<WalletSession>> {
    const wallets = listWallets().filter((w) => w.supported);
    const chosen = walletId ? listWallets().find((w) => w.id === walletId) : wallets[0];
    if (!chosen) {
      return walletId
        ? fail('WALLET_NOT_FOUND', 'That wallet is not installed in this browser.')
        : fail('WALLET_NOT_FOUND', 'No Midnight wallet found. Install 1AM or Lace.');
    }
    let api: ConnectedAPI;
    try {
      ({ api } = await connectWallet(chosen.id, this.network, networkLabel(this.network)));
    } catch (e) {
      const w = e instanceof WalletConnectError ? e : null;
      const code = w?.code;
      const mapped =
        code === 'NOT_FOUND' ? 'WALLET_NOT_FOUND'
        : code === 'LOCKED' ? 'WALLET_LOCKED'
        : code === 'REJECTED' ? 'WALLET_REJECTED'
        : code === 'WRONG_NETWORK' ? 'WRONG_NETWORK'
        : code === 'UNSUPPORTED_VERSION' ? 'UNSUPPORTED_WALLET'
        : code === 'TIMEOUT' ? 'WALLET_TIMEOUT'
        : 'UNKNOWN';
      return fail(mapped, w?.message ?? 'The wallet did not connect.', w?.detail);
    }
    try {
      const cfg = await api.getConfiguration();
      const keys = await walletKeys(api, this.network);
      const publicData = browserPublicDataProvider(cfg.indexerUri, cfg.indexerWsUri);
      const escrowPrivate = memoryPrivateStateProvider<CampaignPrivateState>();
      const registryPrivate = memoryPrivateStateProvider<ReturnType<typeof createRegistryPrivateStateB>>();
      const [escrow, token, registry] = await Promise.all([
        createBrowserProviders(api, keys, ESCROW_ZK_PATH, publicData, escrowPrivate, this.proofServerUrl),
        createBrowserProviders(api, keys, TOKEN_ZK_PATH, publicData, memoryPrivateStateProvider(), this.proofServerUrl),
        createBrowserProviders(api, keys, REGISTRY_ZK_PATH, publicData, registryPrivate as never, this.proofServerUrl),
      ]);
      this.conn = {
        api,
        walletId: chosen.id,
        walletName: chosen.name,
        walletIcon: chosen.icon,
        unshieldedAddress: await api.getUnshieldedAddress().then((r) => r.unshieldedAddress, () => null),
        keys,
        indexerUrl: cfg.indexerUri,
        publicData,
        escrow,
        token,
        registry,
        registryPrivate,
        escrowPrivate,
      };
      rememberWallet(chosen.id);
      return this.refreshSession();
    } catch (e) {
      this.conn = null;
      return { ok: false, error: toChainError(e, 'Could not set up the wallet connection.') };
    }
  }

  async disconnect(): Promise<void> {
    if (this.conn) await this.conn.escrowPrivate.clear();
    this.conn = null;
    this.session = null;
  }

  getSession(): WalletSession | null {
    return this.session;
  }

  async refreshSession(): Promise<Result<WalletSession>> {
    const c = this.conn;
    if (!c) return fail('NOT_CONNECTED', 'Connect your wallet first.');
    try {
      const [balances, dust] = await Promise.all([c.api.getShieldedBalances(), c.api.getDustBalance()]);
      const color = this.tusdColorOrNull();
      this.session = {
        network: this.network,
        walletName: c.walletName,
        walletId: c.walletId,
        walletIcon: c.walletIcon,
        unshieldedAddress: c.unshieldedAddress,
        shieldedAddress: c.keys.shieldedAddress,
        coinPublicKey: normalizeHex(c.keys.coinPublicKey),
        tusdBalance: color ? (balances[color] ?? 0n) : 0n,
        canPayFees: dust.balance > 0n,
      };
      return ok(this.session);
    } catch (e) {
      return { ok: false, error: toChainError(e, 'Could not read your wallet.') };
    }
  }

  // ───────── role identities / vault ─────────

  async getOrCreateRoleIdentity(campaignId: Hex, role: Role): Promise<RoleIdentity> {
    const id = normalizeHex(campaignId);
    if (!isHex(id, 32)) throw new Error('Campaign id must be 32 bytes of hex.');
    const existing = await this.vault.getIdentity(id, role);
    if (existing) return existing;
    const secret = randomBytes32();
    const publicKey = toHex(escrowPure.roleKey(roleDomain(role), fromHex(id), secret));
    return this.vault.putIdentityIfAbsent({ campaignId: id, role, secret: toHex(secret), publicKey });
  }

  getRoleIdentity(campaignId: Hex, role: Role): Promise<RoleIdentity | null> {
    return this.vault.getIdentity(normalizeHex(campaignId), role);
  }

  exportLocalVault(): Promise<string> {
    return this.vault.exportJson();
  }

  async importLocalVault(json: string): Promise<Result<{ identities: number; receipts: number }>> {
    try {
      return ok(await this.vault.importJson(json));
    } catch (e) {
      return fail('UNKNOWN', 'That file is not a valid OpenPalm backup.', e instanceof Error ? e.name : undefined);
    }
  }

  async listReceipts(): Promise<ContributionReceipt[]> {
    const all = await this.vault.listStoredReceipts();
    // Reconcile receipts saved before a submit whose finalization we never saw.
    for (const r of all.filter((x) => x.pending)) {
      const s = await this.getCampaignState(r.contractAddress);
      if (s.ok && (s.value.pot.some((c) => c.nonce === r.coinNonce) || s.value.spent.some((c) => c.nonce === r.coinNonce))) {
        r.pending = false;
        await this.vault.putReceipt(r);
      }
    }
    return all
      .filter((r) => !r.pending && r.network === this.network)
      .map(fromStored)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ───────── reads ─────────

  async getCampaignState(address: Hex): Promise<Result<CampaignOnChainState>> {
    if (typeof address !== 'string' || !isHex(address, 32)) {
      return fail('NOT_FOUND', 'That is not a valid contract address.');
    }
    if (this.conn) return readStateVia(this.conn.publicData, this.conn.indexerUrl, address, this.network);
    if (this.config.indexerUsable) {
      this.readOnlyPublicData ??= browserPublicDataProvider(this.config.indexer, this.config.indexerWS);
      return readStateVia(this.readOnlyPublicData, this.config.indexer, address, this.network);
    }
    // Preprod without a wallet: the indexer needs a server-held key, so ask our server.
    try {
      const res = await fetch(`/api/chain/state/${normalizeHex(address)}`, { cache: 'no-store' });
      const body = (await res.json()) as unknown;
      if (!res.ok) {
        const e = (body as { error?: { code?: string; message?: string } }).error;
        const code = e?.code === 'NOT_FOUND' || res.status === 404 ? 'NOT_FOUND' : 'INDEXER_UNAVAILABLE';
        return fail(code, e?.message ?? 'Could not read the campaign.');
      }
      return ok(stateFromJson(body));
    } catch (e) {
      return fail('INDEXER_UNAVAILABLE', 'Could not reach the OpenPalm server to read the campaign.', String(e));
    }
  }

  private tusdColorOrNull(): Hex | null {
    if (!isHex(this.tusdAddress, 32)) return null;
    return normalizeHex(rawTokenType(pad32(TUSD_DOMAIN), this.tusdAddress));
  }

  tokenColor(): Hex {
    const c = this.tusdColorOrNull();
    if (!c) throw new Error('tUSD is not configured for this network (NEXT_PUBLIC_TUSD_ADDRESS).');
    return c;
  }

  // ───────── writes ─────────

  private requireConn(): Connection {
    if (!this.conn) throw failure('NOT_CONNECTED', 'Connect your wallet first.');
    return this.conn;
  }

  private txRef(d: FinalizedTxData, circuit: CircuitName, contractAddress: Hex): TxRef {
    return {
      txId: normalizeHex(d.txId),
      txHash: normalizeHex(d.txHash),
      blockHeight: typeof d.blockHeight === 'number' ? d.blockHeight : null,
      circuit,
      contractAddress: normalizeHex(contractAddress),
      network: this.network,
      finalizedAt: new Date().toISOString(),
    };
  }

  /** Runs one tx with stages, timeout and error mapping. */
  private async run<T>(
    onStage: OnStage | undefined,
    body: (stage: OnStage, submitted: () => boolean) => Promise<T>,
  ): Promise<Result<T>> {
    let wasSubmitted = false;
    const stage: OnStage = (s) => {
      if (s === 'submitting') wasSubmitted = true;
      try {
        onStage?.(s);
      } catch {
        /* UI callback errors never break a tx */
      }
    };
    try {
      stage('building');
      const v = await withTimeout(body(stage, () => wasSubmitted), FINALIZE_TIMEOUT_MS);
      stage('finalized');
      void this.refreshSession();
      return ok(v);
    } catch (e) {
      return { ok: false, error: e instanceof ChainFailure ? e.chainError : toChainError(e) };
    }
  }

  /** Private state for one campaign, built from this device's vault. */
  private async preparePrivateState(c: Connection, address: Hex, campaignId: Hex): Promise<void> {
    const ids = await Promise.all(
      (['organizer', 'admin', 'reviewer', 'beneficiary'] as const).map((r) => this.vault.getIdentity(campaignId, r)),
    );
    const sk = (i: RoleIdentity | null) => (i ? fromHex(i.secret) : undefined);
    const refundSecrets: Record<Hex, Uint8Array> = {};
    for (const r of await this.vault.listStoredReceipts()) {
      if (r.contractAddress === address) refundSecrets[r.coinNonce] = fromHex(r.refundSecret);
    }
    const ps = createPrivateState({
      ...(ids[0] ? { organizerSecretKey: sk(ids[0]) } : {}),
      ...(ids[1] ? { adminSecretKey: sk(ids[1]) } : {}),
      ...(ids[2] ? { reviewerSecretKey: sk(ids[2]) } : {}),
      ...(ids[3] ? { beneficiarySecretKey: sk(ids[3]) } : {}),
      refundSecrets,
    });
    c.escrowPrivate.setContractAddress(address);
    await c.escrowPrivate.set(ESCROW_PRIVATE_STATE_ID, ps);
  }

  private async readOrThrow(address: Hex): Promise<CampaignOnChainState> {
    const s = await this.getCampaignState(address);
    if (!s.ok) throw new ChainFailure(s.error);
    return s.value;
  }

  private async requireRole(state: CampaignOnChainState, role: Role, matches: (pk: Hex) => boolean): Promise<void> {
    const id = await this.vault.getIdentity(state.campaignId, role);
    if (!id || !matches(id.publicKey)) {
      throw failure('MISSING_SECRET', `This device does not hold the ${role} key for this campaign. Import your backup.`);
    }
  }

  private async escrowCall(
    circuit: Exclude<EscrowCircuit, never>,
    address: Hex,
    args: unknown[],
    onStage: OnStage | undefined,
    check?: (state: CampaignOnChainState) => Promise<void>,
  ): Promise<Result<TxRef>> {
    const addr = normalizeHex(address);
    return this.run(onStage, async (stage) => {
      const c = this.requireConn();
      const state = await this.readOrThrow(addr);
      if (check) await check(state);
      await this.preparePrivateState(c, addr, state.campaignId);
      const out = await submitCallTx(withStages(c.escrow, stage), {
        compiledContract: CompiledEscrow,
        contractAddress: addr,
        privateStateId: ESCROW_PRIVATE_STATE_ID,
        circuitId: circuit,
        args: args as never,
      } as never);
      return this.txRef((out as { public: FinalizedTxData }).public, circuit, addr);
    });
  }

  async mintTestTokens(amount: bigint, onStage?: OnStage): Promise<Result<TxRef>> {
    if (amount <= 0n || amount > MAX_MINT) {
      return fail('CONTRACT_REJECTED', `Mint between 1 and ${MAX_MINT} base units.`);
    }
    if (!isHex(this.tusdAddress, 32)) return fail('NOT_FOUND', 'tUSD is not deployed on this network yet.');
    return this.run(onStage, async (stage) => {
      const c = this.requireConn();
      const cpk = c.keys.coinPublicKey;
      const out = await submitCallTx(withStages(c.token, stage), {
        compiledContract: CompiledToken,
        contractAddress: this.tusdAddress,
        circuitId: 'mint',
        args: [{ bytes: encodeCoinPublicKey(cpk) }, amount, randomBytes32()],
        additionalCoinEncPublicKeyMappings: new Map([[cpk, c.keys.encryptionPublicKey]]),
      } as never);
      return this.txRef((out as { public: FinalizedTxData }).public, 'mint', this.tusdAddress);
    });
  }

  async deployCampaign(params: DeployCampaignParams, onStage?: OnStage): Promise<Result<{ address: Hex; tx: TxRef }>> {
    const bad = validateDeployParams(params);
    if (bad) return fail('CONTRACT_REJECTED', bad);
    return this.run(onStage, async (stage) => {
      const c = this.requireConn();
      const campaignId = normalizeHex(params.campaignId);
      const admin = await this.vault.getIdentity(campaignId, 'admin');
      const deployed = await deployContract(withStages(c.escrow, stage), {
        compiledContract: CompiledEscrow,
        privateStateId: ESCROW_PRIVATE_STATE_ID,
        initialPrivateState: createPrivateState(admin ? { adminSecretKey: fromHex(admin.secret) } : {}),
        args: constructorArgs({ ...params, tokenColor: normalizeHex(params.tokenColor) }),
      } as never);
      const pub = (deployed as { deployTxData: { public: FinalizedTxData & { contractAddress: string } } }).deployTxData.public;
      const address = normalizeHex(pub.contractAddress);
      return { address, tx: this.txRef(pub, 'deploy', address) };
    });
  }

  async contribute(
    args: { address: Hex; campaignSlug: string; milestone: 0 | 1 | 2; amount: bigint },
    onStage?: OnStage,
  ): Promise<Result<{ tx: TxRef; receipt: ContributionReceipt }>> {
    const addr = normalizeHex(args.address);
    if (args.amount <= 0n) return fail('CONTRACT_REJECTED', 'A contribution must be greater than zero');
    const res = await this.run(onStage, async (stage, submitted) => {
      const c = this.requireConn();
      const state = await this.readOrThrow(addr);
      const balances = await c.api.getShieldedBalances();
      if ((balances[state.tokenColor] ?? 0n) < args.amount) {
        throw failure('INSUFFICIENT_FUNDS', 'Not enough tUSD in your wallet for this.');
      }
      // A NEW coin with a fresh random nonce (never a wallet coin's nonce).
      const coin = encodeShieldedCoinInfo(createShieldedCoinInfo(state.tokenColor, args.amount));
      const secret = randomBytes32();
      const refundCommit = escrowPure.refundKey(coin.nonce, secret);
      const receipt: ContributionReceipt = {
        contractAddress: addr,
        network: this.network,
        campaignSlug: args.campaignSlug,
        milestone: args.milestone,
        value: args.amount,
        coinNonce: toHex(coin.nonce),
        refundSecret: toHex(secret),
        txId: '',
        createdAt: new Date().toISOString(),
      };
      // Saved before submitting, so the refund secret survives a crash.
      await this.vault.putReceipt(toStored(receipt, true));
      try {
        await this.preparePrivateState(c, addr, state.campaignId);
        const out = await submitCallTx(withStages(c.escrow, stage), {
          compiledContract: CompiledEscrow,
          contractAddress: addr,
          privateStateId: ESCROW_PRIVATE_STATE_ID,
          circuitId: 'submitContribution',
          args: [coin, BigInt(args.milestone), refundCommit],
        } as never);
        const tx = this.txRef((out as { public: FinalizedTxData }).public, 'submitContribution', addr);
        const final = { ...receipt, txId: tx.txId };
        await this.vault.putReceipt(toStored(final, false));
        return { tx, receipt: final };
      } catch (e) {
        // Never submitted → the coin can't exist on chain; drop the pending receipt.
        if (!submitted()) {
          await this.vault.deleteReceipt(addr, receipt.coinNonce);
        }
        throw e;
      }
    });
    // A submitted-but-unconfirmed receipt stays pending; listReceipts() reconciles it.
    return res;
  }

  finalizeFunding(address: Hex, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('finalizeFunding', address, [], onStage);
  }

  submitEvidence(args: { address: Hex; milestone: 0 | 1 | 2; sha256: Hex }, onStage?: OnStage): Promise<Result<TxRef>> {
    if (!isHex(args.sha256, 32)) return Promise.resolve(fail('CONTRACT_REJECTED', 'Evidence hash must be a SHA-256 (32 bytes hex).'));
    return this.escrowCall('submitMilestoneEvidence', args.address, [BigInt(args.milestone), fromHex(args.sha256)], onStage, (s) =>
      this.requireRole(s, 'organizer', (pk) => pk === s.organizerKey),
    );
  }

  approveMilestone(args: { address: Hex; milestone: 0 | 1 | 2 }, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('approveMilestone', args.address, [BigInt(args.milestone)], onStage, (s) =>
      this.requireRole(s, 'reviewer', (pk) => s.reviewerKeys.includes(pk)),
    );
  }

  rejectMilestone(args: { address: Hex; milestone: 0 | 1 | 2 }, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('rejectMilestone', args.address, [BigInt(args.milestone)], onStage, (s) =>
      this.requireRole(s, 'reviewer', (pk) => s.reviewerKeys.includes(pk)),
    );
  }

  claimMilestoneCoin(args: { address: Hex; coinNonce: Hex }, onStage?: OnStage): Promise<Result<TxRef>> {
    const nonce = normalizeHex(args.coinNonce);
    if (!isHex(nonce, 32)) return Promise.resolve(fail('NOT_FOUND', 'That is not a valid coin id.'));
    return this.escrowCall('claimMilestoneCoin', args.address, [fromHex(nonce)], onStage, (s) =>
      this.requireRole(s, 'beneficiary', (pk) => s.milestones.some((m) => m.beneficiaryKey === pk)),
    );
  }

  refundContribution(args: { address: Hex; coinNonce: Hex }, onStage?: OnStage): Promise<Result<TxRef>> {
    const addr = normalizeHex(args.address);
    const nonce = normalizeHex(args.coinNonce);
    if (!isHex(nonce, 32)) return Promise.resolve(fail('NOT_FOUND', 'That is not a valid coin id.'));
    return this.escrowCall('refundContribution', addr, [fromHex(nonce)], onStage, async () => {
      if (!(await this.vault.getReceipt(addr, nonce))) {
        throw failure('MISSING_SECRET', 'The refund secret for this contribution is not on this device. Import your backup.');
      }
    });
  }

  completeCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('completeCampaign', address, [], onStage);
  }

  /** Anyone may call once the review deadline has passed (the circuit checks block time). */
  expireCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('expireCampaign', address, [], onStage);
  }

  cancelCampaign(address: Hex, onStage?: OnStage): Promise<Result<TxRef>> {
    return this.escrowCall('cancelCampaign', address, [], onStage, (s) => this.requireRole(s, 'admin', (pk) => pk === s.adminKey));
  }

  // ───────── Offer File pledges ─────────
  //
  // A pledge is a proven, imbalanced transaction the WALLET builds and proves:
  // makeIntent(give funding colour, want allocation colour to self,
  // {intentId:'random', payFees:false}). The giver pays no DUST; the settler
  // balances. The connector chooses which coin backs the offer (DApps cannot
  // name a coin), so "same coin to three campaigns" is up to the wallet's coin
  // selection: inputNullifiers in the receipt show what it picked.

  async buildPledgeOffer(
    args: { terms: CampaignTerms; giveAmount: bigint; wantAmount: bigint; campaignSlug?: string },
    onStage?: OnStage,
  ): Promise<Result<{ bech32: string; decoded: DecodedOffer; receipt: PledgeReceipt }>> {
    const { terms, giveAmount, wantAmount } = args;
    if (giveAmount <= 0n || wantAmount <= 0n) return fail('CONTRACT_REJECTED', 'A pledge must give and receive more than zero.');
    if (giveAmount < terms.minPledge || giveAmount > terms.maxPledge) {
      return fail('CONTRACT_REJECTED', 'That amount is outside this campaign’s pledge limits.');
    }
    if (giveAmount * terms.priceDenominator !== wantAmount * terms.priceNumerator) {
      return fail('CONTRACT_REJECTED', 'Pledge does not match the campaign price.');
    }
    if (terms.network !== this.network) return fail('WRONG_NETWORK', `This campaign is on ${terms.network}.`);
    const stage = (s: Parameters<OnStage>[0]) => {
      try {
        onStage?.(s);
      } catch {
        /* ignore UI errors */
      }
    };
    try {
      stage('building');
      const c = this.requireConn();
      const fundingColor = normalizeHex(terms.fundingColor);
      const allocColor = normalizeHex(terms.allocation.color);
      const balances = await c.api.getShieldedBalances();
      if ((balances[fundingColor] ?? 0n) < giveAmount) throw failure('INSUFFICIENT_FUNDS', 'Not enough tUSD in your wallet for this pledge.');
      stage('awaiting-signature');
      const { tx } = await c.api.makeIntent(
        [{ kind: 'shielded', type: fundingColor, value: giveAmount }],
        [{ kind: 'shielded', type: allocColor, value: wantAmount, recipient: c.keys.shieldedAddress }],
        { intentId: 'random', payFees: false },
      );
      stage('proving');
      const decodedFull = decodeOffer(fromHex(tx), { network: this.network });
      const decoded = toDecodedOffer(decodedFull);
      // The offer must say exactly what we asked: one give, one want, nothing else.
      const give = decoded.gives.find((l) => l.token === fundingColor);
      const want = decoded.wants.find((l) => l.token === allocColor);
      if (decoded.gives.length !== 1 || decoded.wants.length !== 1 || give?.amount !== giveAmount || want?.amount !== wantAmount) {
        throw failure('UNKNOWN', 'The wallet built a different offer than requested; nothing was saved.');
      }
      const receipt: PledgeReceipt = {
        offerId: decoded.offerId,
        campaignId: normalizeHex(terms.campaignId),
        campaignSlug: args.campaignSlug ?? '',
        network: this.network,
        give,
        want,
        inputNullifiers: decoded.inputs.map((i) => i.nullifier),
        bech32: decoded.bech32,
        createdAt: new Date().toISOString(),
        publishedAt: null,
      };
      await this.vault.putPledge(receipt);
      stage('finalized');
      return ok({ bech32: decoded.bech32, decoded, receipt });
    } catch (e) {
      if (e instanceof OfferCodecError) return fail('UNKNOWN', 'The wallet returned an offer we could not read.', `${e.code}: ${e.message}`);
      return { ok: false, error: e instanceof ChainFailure ? e.chainError : toChainError(e) };
    }
  }

  /** POST /v1/offers. Publishing reveals nullifiers + legs (public by design), never who pledged. */
  async publishOffer(bech32: string): Promise<Result<{ offerId: Hex; status: OfferStatus; statusReason: string | null }>> {
    try {
      const res = await fetch(`${OFFERS_API_BASE}/v1/offers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offer: bech32 }),
      });
      const body = (await res.json()) as { offerId?: Hex; status?: OfferStatus; statusReason?: string | null; error?: { message?: string } };
      if (!res.ok || !body.offerId || !body.status) {
        return fail('INDEXER_UNAVAILABLE', body.error?.message ?? 'The offer service did not accept this pledge.', `HTTP ${res.status}`);
      }
      const r = await this.vault.getPledge(body.offerId);
      if (r && !r.publishedAt) await this.vault.putPledge({ ...r, publishedAt: new Date().toISOString() });
      return ok({ offerId: body.offerId, status: body.status, statusReason: body.statusReason ?? null });
    } catch (e) {
      return fail('INDEXER_UNAVAILABLE', 'Could not reach the offer service.', String(e));
    }
  }

  async listPledgeReceipts(): Promise<PledgeReceipt[]> {
    return (await this.vault.listPledges())
      .filter((r) => r.network === this.network)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** GET /v1/offers/[offerId]: the service's derived status (LIVE / CONSUMED / SETTLED / EXPIRED …). */
  async readOfferStatus(offerId: Hex): Promise<Result<OfferStatusView>> {
    const id = normalizeHex(offerId);
    if (!isHex(id, 32)) return fail('NOT_FOUND', 'That is not an offer id.');
    try {
      const res = await fetch(`${OFFERS_API_BASE}/v1/offers/${id}`, { cache: 'no-store' });
      if (res.status === 404) return fail('NOT_FOUND', 'The offer service does not know this pledge.');
      const body = (await res.json()) as { offerId?: Hex; status?: OfferStatus; statusReason?: string | null; campaignId?: Hex | null };
      if (!res.ok || !body.status) return fail('INDEXER_UNAVAILABLE', 'Could not read the pledge status.', `HTTP ${res.status}`);
      return ok({ offerId: id, status: body.status, statusReason: body.statusReason ?? null, campaignId: body.campaignId ?? null, raw: body });
    } catch (e) {
      return fail('INDEXER_UNAVAILABLE', 'Could not reach the offer service.', String(e));
    }
  }

  /**
   * Kill every offer backed by the coin with `nullifier` by spending it.
   * The connector cannot spend a chosen coin, so we self-transfer the WHOLE
   * balance of that pledge's funding colour, which spends every coin of it
   * (the backing coin included). The giver pays DUST for this one transaction.
   * Confirm with readOfferStatus → CONSUMED.
   */
  async cancelByRespend(nullifier: Hex, onStage?: OnStage): Promise<Result<{ txId: Hex; respentAmount: bigint; color: Hex }>> {
    const n = normalizeHex(nullifier);
    const receipt = (await this.vault.listPledges()).find((r) => r.inputNullifiers.includes(n));
    if (!receipt) return fail('MISSING_SECRET', 'No pledge on this device uses that coin.');
    return this.run(onStage, async (stage) => {
      const c = this.requireConn();
      const color = receipt.give.token;
      const balance = (await c.api.getShieldedBalances())[color] ?? 0n;
      if (balance <= 0n) throw failure('INSUFFICIENT_FUNDS', 'That coin is already spent.');
      stage('awaiting-signature');
      const { tx } = await c.api.makeTransfer(
        [{ kind: 'shielded', type: color, value: balance, recipient: c.keys.shieldedAddress }],
        { payFees: true },
      );
      const bytes = fromHex(tx);
      const [txId] = Transaction.deserialize('signature', 'proof', 'binding', bytes).identifiers();
      stage('submitting');
      await c.api.submitTransaction(tx);
      stage('confirming');
      return { txId: normalizeHex(txId ?? ''), respentAmount: balance, color };
    });
  }

  /**
   * Registry `cancel`: return `alloc` allocation tokens and receive the matching
   * tUSD from the campaign vault, while the campaign is not locked. The wallet
   * supplies the allocation input and pays DUST.
   */
  async cancelAllocation(args: { terms: CampaignTerms; alloc: bigint }, onStage?: OnStage): Promise<Result<TxRef>> {
    const { terms, alloc } = args;
    if (alloc <= 0n) return Promise.resolve(fail('CONTRACT_REJECTED', 'Nothing to return'));
    if ((alloc * terms.priceNumerator) % terms.priceDenominator !== 0n) {
      return fail('CONTRACT_REJECTED', 'Refund does not equal price times allocation');
    }
    const pay = (alloc * terms.priceNumerator) / terms.priceDenominator;
    const addr = normalizeHex(terms.registryAddress);
    return this.run(onStage, async (stage) => {
      const c = this.requireConn();
      c.registryPrivate.setContractAddress(addr);
      await c.registryPrivate.set(REGISTRY_PRIVATE_STATE_ID_B, createRegistryPrivateStateB());
      const out = await submitCallTx(withStages(c.registry, stage), {
        compiledContract: CompiledRegistry,
        contractAddress: addr,
        privateStateId: REGISTRY_PRIVATE_STATE_ID_B,
        circuitId: 'cancel',
        args: [fromHex(normalizeHex(terms.campaignId)), alloc, pay, encodeCoinPublicKey(c.keys.coinPublicKey)],
      } as never);
      return this.txRef((out as { public: FinalizedTxData }).public, 'cancel', addr);
    });
  }
}

export function createChainAdapter(): ChainAdapter {
  return new OpenPalmChainAdapter();
}
