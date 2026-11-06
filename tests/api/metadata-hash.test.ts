import { describe, expect, it } from 'vitest';
import {
  campaignMetadataDocument,
  canonicalJson,
  computeMetadataCommitment,
  deadlineToUnixSeconds,
  sha256Hex,
  type MetadataSource,
} from '@/lib/database/metadata-hash';

const src: MetadataSource = {
  chainCampaignId: 'ab'.repeat(32),
  network: 'preprod',
  title: 'Clinic roof',
  category: 'community',
  summary: 'Fix it',
  description: 'Long',
  problemStatement: 'Leaks',
  coverImageUrl: null,
  organizerName: 'Olga',
  targetAmount: '300',
  deadline: '2027-01-01T00:00:00.000Z',
  budget: [{ item: 'Tiles', amount: '200' }],
  faq: [{ question: 'Q?', answer: 'A.' }],
  milestones: [2, 0, 1].map((p) => ({
    position: p,
    title: `M${p}`,
    description: '',
    allocatedAmount: '100',
    beneficiaryLabel: 'Supplier',
    evidenceRequirements: ['Invoice'],
  })),
};

describe('canonicalJson', () => {
  it('sorts keys recursively and has no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: 'x' } })).toBe('{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  });
  it('is independent of key insertion order', () => {
    expect(canonicalJson({ x: 1, y: 2 })).toBe(canonicalJson({ y: 2, x: 1 }));
  });
  it('drops undefined members, keeps null', () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
  it('escapes strings like JSON and keeps unicode', () => {
    expect(canonicalJson({ s: 'a"b\n€' })).toBe('{"s":"a\\"b\\n€"}');
  });
  it('rejects non-integers, bigints and class instances', () => {
    expect(() => canonicalJson({ n: 1.5 })).toThrow();
    expect(() => canonicalJson({ n: Number.NaN })).toThrow();
    expect(() => canonicalJson({ n: 10n })).toThrow();
    expect(() => canonicalJson({ d: new Date() })).toThrow();
  });
});

describe('campaign metadata commitment', () => {
  it('commits deadline as unix seconds and sorts milestones by position', () => {
    const doc = campaignMetadataDocument(src);
    expect(doc.deadline).toBe(1798761600);
    expect(doc.milestones.map((m) => m.position)).toEqual([0, 1, 2]);
    expect(doc.budget[0]).toEqual({ item: 'Tiles', amount: '200', note: '' });
  });

  it('is a 64-hex sha256 of the canonical document and is stable', () => {
    const h = computeMetadataCommitment(src);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(sha256Hex(canonicalJson(campaignMetadataDocument(src))));
    expect(computeMetadataCommitment({ ...src, milestones: [...src.milestones].reverse() })).toBe(h);
  });

  it('changes when any public field changes', () => {
    const h = computeMetadataCommitment(src);
    expect(computeMetadataCommitment({ ...src, title: 'Clinic roof!' })).not.toBe(h);
    expect(computeMetadataCommitment({ ...src, targetAmount: '301' })).not.toBe(h);
    expect(computeMetadataCommitment({ ...src, chainCampaignId: 'cd'.repeat(32) })).not.toBe(h);
  });

  it('matches a known vector', () => {
    expect(sha256Hex(canonicalJson({ b: [1, 2], a: 'x' }))).toBe(sha256Hex('{"a":"x","b":[1,2]}'));
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('deadline seconds floor sub-second precision', () => {
    expect(deadlineToUnixSeconds('2027-01-01T00:00:00.999Z')).toBe(1798761600);
    expect(() => deadlineToUnixSeconds('nope')).toThrow();
  });
});
