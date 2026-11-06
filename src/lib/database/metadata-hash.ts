// Canonical campaign metadata + its sha256 commitment (committed on chain as
// CampaignEscrow.metadataCommitment).
//
// Canonical JSON: objects with keys sorted by UTF-16 code unit order
// (Array.prototype.sort default), no whitespace, arrays in order, `undefined`
// members dropped, only finite safe-integer numbers allowed (amounts are
// decimal strings). Anyone can recompute the hash from the public campaign
// page data: sha256(utf8(canonicalJson(campaignMetadataDocument(...)))).
import { createHash } from 'node:crypto';

export type CanonicalValue =
  | null
  | boolean
  | number
  | string
  | CanonicalValue[]
  | { [key: string]: CanonicalValue | undefined };

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) throw new TypeError('canonicalJson: only safe integers are allowed');
      return String(value);
    case 'string':
      return JSON.stringify(value);
    case 'bigint':
      throw new TypeError('canonicalJson: encode bigints as decimal strings');
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('canonicalJson: only plain objects are allowed');
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

export interface MetadataSource {
  chainCampaignId: string;
  network: string;
  title: string;
  category: string;
  summary: string;
  description: string;
  problemStatement: string;
  coverImageUrl: string | null;
  organizerName: string;
  targetAmount: string;
  deadline: string; // ISO; committed as unix seconds
  budget: { item: string; amount: string; note?: string }[];
  faq: { question: string; answer: string }[];
  milestones: {
    position: number;
    title: string;
    description: string;
    allocatedAmount: string;
    beneficiaryLabel: string;
    evidenceRequirements: string[];
  }[];
}

export const METADATA_SCHEMA_VERSION = 1;

export function deadlineToUnixSeconds(iso: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new TypeError('invalid deadline');
  return Math.floor(ms / 1000);
}

/** The public document whose hash is committed on chain. Field set is versioned. */
export function campaignMetadataDocument(src: MetadataSource) {
  return {
    schema: 'openpalm.campaign',
    version: METADATA_SCHEMA_VERSION,
    campaignId: src.chainCampaignId,
    network: src.network,
    title: src.title,
    category: src.category,
    summary: src.summary,
    description: src.description,
    problemStatement: src.problemStatement,
    coverImageUrl: src.coverImageUrl,
    organizerName: src.organizerName,
    targetAmount: src.targetAmount,
    deadline: deadlineToUnixSeconds(src.deadline),
    budget: src.budget.map((b) => ({ item: b.item, amount: b.amount, note: b.note ?? '' })),
    faq: src.faq.map((f) => ({ question: f.question, answer: f.answer })),
    milestones: [...src.milestones]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({
        position: m.position,
        title: m.title,
        description: m.description,
        allocatedAmount: m.allocatedAmount,
        beneficiaryLabel: m.beneficiaryLabel,
        evidenceRequirements: [...m.evidenceRequirements],
      })),
  };
}

export function computeMetadataCommitment(src: MetadataSource): string {
  return sha256Hex(canonicalJson(campaignMetadataDocument(src)));
}
