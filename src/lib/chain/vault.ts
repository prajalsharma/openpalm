// Local vault: role secrets and contribution receipts, in this browser's
// IndexedDB only. Nothing here is ever sent to a server, an LLM or the chain
// (only the derived role PUBLIC key and the refund COMMITMENT go on chain).
//
// Stores
//   identities  key `${campaignId}:${role}`          → RoleIdentity
//   receipts    key `${contractAddress}:${coinNonce}` → StoredReceipt  (escrow-v1)
//   pledges     key `${offerId}`                      → StoredPledge   (Offer File pledge receipts;
//               public data only: legs, nullifiers, bech32. No key or coin secret.)
//
// A receipt is written as `pending` BEFORE its contribution is submitted, so
// a crash between "transaction landed" and "receipt saved" can't lose the
// refund secret. It is marked final once the transaction is finalized.
import { z } from 'zod';
import type { ContributionReceipt, Hex, NetworkId, Role, RoleIdentity } from './types';
import type { PledgeReceipt } from '@/types/offers';

const DB_NAME = 'openpalm-vault';
const DB_VERSION = 2;
const IDS = 'identities';
const RECEIPTS = 'receipts';
const PLEDGES = 'pledges';

/** PledgeReceipt with bigint amounts as decimal strings (IndexedDB/JSON safe). */
export interface StoredPledge extends Omit<PledgeReceipt, 'give' | 'want'> {
  give: { token: Hex; amount: string; type: 'SHIELDED' | 'UNSHIELDED' };
  want: { token: Hex; amount: string; type: 'SHIELDED' | 'UNSHIELDED' };
}
export const pledgeToStored = (r: PledgeReceipt): StoredPledge => ({
  ...r,
  give: { ...r.give, amount: r.give.amount.toString() },
  want: { ...r.want, amount: r.want.amount.toString() },
});
export const pledgeFromStored = (r: StoredPledge): PledgeReceipt => ({
  ...r,
  give: { ...r.give, amount: BigInt(r.give.amount) },
  want: { ...r.want, amount: BigInt(r.want.amount) },
});

export interface StoredReceipt extends Omit<ContributionReceipt, 'value'> {
  value: string; // bigint as decimal string
  pending: boolean;
}

export const toStored = (r: ContributionReceipt, pending: boolean): StoredReceipt => ({
  ...r,
  value: r.value.toString(),
  pending,
});
export const fromStored = ({ pending: _p, ...r }: StoredReceipt): ContributionReceipt => ({ ...r, value: BigInt(r.value) });

const hex32 = z.string().regex(/^[0-9a-f]{64}$/);
const hexAny = z.string().regex(/^([0-9a-f]{2})*$/);
const network = z.enum(['undeployed', 'preview', 'preprod']);
const role = z.enum(['organizer', 'admin', 'reviewer', 'beneficiary']);

const identitySchema = z.object({ campaignId: hex32, role, secret: hex32, publicKey: hex32 });
const receiptSchema = z.object({
  contractAddress: hexAny,
  network,
  campaignSlug: z.string().max(200),
  milestone: z.number().int().min(0).max(2),
  value: z.string().regex(/^\d+$/),
  coinNonce: hex32,
  refundSecret: hex32,
  txId: hexAny,
  createdAt: z.string(),
  pending: z.boolean().optional(),
});
const legSchema = z.object({ token: hexAny, amount: z.string().regex(/^\d+$/), type: z.enum(['SHIELDED', 'UNSHIELDED']) });
const pledgeSchema = z.object({
  offerId: hex32,
  campaignId: hexAny,
  campaignSlug: z.string().max(200),
  network,
  give: legSchema,
  want: legSchema,
  inputNullifiers: z.array(hex32),
  bech32: z.string().startsWith('swapoffer1').max(200_000),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
});
const exportSchema = z.object({
  format: z.literal('openpalm-vault'),
  version: z.literal(1),
  identities: z.array(identitySchema),
  receipts: z.array(receiptSchema),
  pledges: z.array(pledgeSchema).optional(),
});

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class LocalVault {
  private dbp: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (this.dbp) return this.dbp;
    this.dbp = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('This browser has no IndexedDB; secrets cannot be stored on this device.'));
        return;
      }
      const open = indexedDB.open(DB_NAME, DB_VERSION);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(IDS)) db.createObjectStore(IDS);
        if (!db.objectStoreNames.contains(RECEIPTS)) db.createObjectStore(RECEIPTS);
        if (!db.objectStoreNames.contains(PLEDGES)) db.createObjectStore(PLEDGES);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return this.dbp;
  }

  private async store(name: string, mode: IDBTransactionMode): Promise<IDBObjectStore> {
    return (await this.db()).transaction(name, mode).objectStore(name);
  }

  // ── identities ──
  async getIdentity(campaignId: Hex, r: Role): Promise<RoleIdentity | null> {
    return ((await req((await this.store(IDS, 'readonly')).get(`${campaignId}:${r}`))) as RoleIdentity | undefined) ?? null;
  }

  /** Writes only if absent (never overwrites a secret). Returns what is stored. */
  async putIdentityIfAbsent(id: RoleIdentity): Promise<RoleIdentity> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDS, 'readwrite');
      const s = tx.objectStore(IDS);
      const key = `${id.campaignId}:${id.role}`;
      let result: RoleIdentity = id;
      const g = s.get(key);
      g.onsuccess = () => {
        if (g.result) result = g.result as RoleIdentity;
        else s.put(id, key);
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
    });
  }

  async listIdentities(): Promise<RoleIdentity[]> {
    return (await req((await this.store(IDS, 'readonly')).getAll())) as RoleIdentity[];
  }

  // ── receipts ──
  async putReceipt(r: StoredReceipt): Promise<void> {
    await req((await this.store(RECEIPTS, 'readwrite')).put(r, `${r.contractAddress}:${r.coinNonce}`));
  }

  async getReceipt(address: Hex, nonce: Hex): Promise<StoredReceipt | null> {
    return ((await req((await this.store(RECEIPTS, 'readonly')).get(`${address}:${nonce}`))) as StoredReceipt | undefined) ?? null;
  }

  async deleteReceipt(address: Hex, nonce: Hex): Promise<void> {
    await req((await this.store(RECEIPTS, 'readwrite')).delete(`${address}:${nonce}`));
  }

  async listStoredReceipts(): Promise<StoredReceipt[]> {
    return (await req((await this.store(RECEIPTS, 'readonly')).getAll())) as StoredReceipt[];
  }

  // ── pledge receipts (Offer Files) ──
  async putPledge(r: PledgeReceipt): Promise<void> {
    await req((await this.store(PLEDGES, 'readwrite')).put(pledgeToStored(r), r.offerId));
  }

  async getPledge(offerId: Hex): Promise<PledgeReceipt | null> {
    const r = (await req((await this.store(PLEDGES, 'readonly')).get(offerId))) as StoredPledge | undefined;
    return r ? pledgeFromStored(r) : null;
  }

  async listPledges(): Promise<PledgeReceipt[]> {
    return ((await req((await this.store(PLEDGES, 'readonly')).getAll())) as StoredPledge[]).map(pledgeFromStored);
  }

  // ── backup ──
  async exportJson(): Promise<string> {
    const [identities, receipts, pledges] = await Promise.all([this.listIdentities(), this.listStoredReceipts(), this.listPledges()]);
    return JSON.stringify(
      {
        format: 'openpalm-vault',
        version: 1,
        exportedAt: new Date().toISOString(),
        warning: 'Contains secrets that control your OpenPalm roles and refunds. Keep it private.',
        identities,
        receipts,
        pledges: pledges.map(pledgeToStored),
      },
      null,
      2,
    );
  }

  /** Merges a backup. Existing entries are never overwritten. Throws on invalid input. */
  async importJson(json: string): Promise<{ identities: number; receipts: number }> {
    const parsed = exportSchema.parse(JSON.parse(json));
    let identities = 0;
    let receipts = 0;
    for (const id of parsed.identities) {
      const stored = await this.putIdentityIfAbsent(id as RoleIdentity);
      if (stored.secret === id.secret) identities++;
    }
    for (const r of parsed.receipts) {
      if (await this.getReceipt(r.contractAddress, r.coinNonce)) continue;
      await this.putReceipt({ ...r, network: r.network as NetworkId, pending: r.pending ?? false });
      receipts++;
    }
    for (const p of parsed.pledges ?? []) {
      if (await this.getPledge(p.offerId)) continue;
      await req((await this.store(PLEDGES, 'readwrite')).put(p as StoredPledge, p.offerId));
    }
    return { identities, receipts };
  }
}
