import { describe, expect, it } from 'vitest';
import {
  campaignCopilotResultSchema,
  campaignDraftRequestSchema,
  campaignDraftSchema,
  evidenceSummaryRequestSchema,
  evidenceSummaryResultSchema,
  llmCopilotOutputSchema,
} from '@/lib/ai/schemas';
import { buildFallbackResult } from '@/lib/ai/campaign-copilot';
import type { CampaignDraft } from '@/types/domain';
import { validCopilotOutput } from './helpers';

function draft(over: Partial<CampaignDraft> = {}): CampaignDraft {
  return {
    title: 'T',
    category: 'community',
    summary: 's',
    description: 'd',
    problemStatement: 'p',
    targetAmount: '1000',
    deadline: '2027-01-01T00:00:00.000Z',
    budget: [{ item: 'x', amount: '1000' }],
    milestones: [
      { position: 0, title: 'a', description: '', allocatedAmount: '300', evidenceRequirements: ['r'], beneficiaryLabel: 'b' },
      { position: 1, title: 'b', description: '', allocatedAmount: '400', evidenceRequirements: ['r'], beneficiaryLabel: 'b' },
      { position: 2, title: 'c', description: '', allocatedAmount: '300', evidenceRequirements: ['r'], beneficiaryLabel: 'b' },
    ],
    faq: [],
    organizerName: 'O',
    organizerBio: '',
    ...over,
  };
}

describe('campaignDraftSchema', () => {
  it('accepts a consistent draft', () => {
    expect(campaignDraftSchema.safeParse(draft()).success).toBe(true);
  });

  it('rejects allocations that do not sum to the target (refine)', () => {
    const r = campaignDraftSchema.safeParse(draft({ targetAmount: '1001' }));
    expect(r.success).toBe(false);
    expect(r.error!.issues.some((i) => /sum to 1000 but targetAmount is 1001/.test(i.message))).toBe(true);
  });

  it('rejects wrong milestone positions', () => {
    const d = draft();
    const ms = [...d.milestones] as unknown as CampaignDraft['milestones'];
    ms[0] = { ...ms[0], position: 1 };
    expect(campaignDraftSchema.safeParse({ ...d, milestones: ms }).success).toBe(false);
  });

  it('requires exactly 3 milestones', () => {
    const d = draft();
    expect(campaignDraftSchema.safeParse({ ...d, milestones: d.milestones.slice(0, 2) }).success).toBe(false);
    expect(campaignDraftSchema.safeParse({ ...d, milestones: [...d.milestones, d.milestones[0]] }).success).toBe(false);
  });

  it('rejects non-integer / negative / formatted amounts', () => {
    for (const bad of ['-1', '1.5', '1,000', '01', '1e3', '', ' 10']) {
      expect(campaignDraftSchema.safeParse(draft({ targetAmount: bad })).success, bad).toBe(false);
    }
  });

  it('handles amounts beyond Number precision', () => {
    const big = '123456789012345678901234567890';
    const d = draft({ targetAmount: big });
    const ms = d.milestones.map((m, i) => ({ ...m, allocatedAmount: i === 0 ? big : '0' })) as unknown as CampaignDraft['milestones'];
    expect(campaignDraftSchema.safeParse({ ...d, milestones: ms }).success).toBe(true);
  });
});

describe('LLM output schema', () => {
  it('accepts valid model output', () => {
    expect(llmCopilotOutputSchema.safeParse(validCopilotOutput()).success).toBe(true);
  });
  it('rejects 2 milestones', () => {
    const o = validCopilotOutput();
    expect(llmCopilotOutputSchema.safeParse({ ...o, milestones: o.milestones.slice(0, 2) }).success).toBe(false);
  });
});

describe('result schemas', () => {
  it('copilot result requires advisory:true', () => {
    const r = buildFallbackResult({ prompt: 'Fix the community garden, need $2,000' });
    expect(campaignCopilotResultSchema.safeParse(r).success).toBe(true);
    expect(campaignCopilotResultSchema.safeParse({ ...r, advisory: false }).success).toBe(false);
    expect(campaignCopilotResultSchema.safeParse({ ...r, source: 'human' }).success).toBe(false);
  });
  it('evidence result requires advisory:true and a valid addressed value', () => {
    const base = {
      summary: 's',
      matchedRequirements: [{ requirement: 'r', addressed: 'yes', note: '' }],
      missingDocuments: [],
      concerns: [],
      disclaimer: 'AI summary — not a verification of authenticity',
      advisory: true,
      source: 'llm',
    };
    expect(evidenceSummaryResultSchema.safeParse(base).success).toBe(true);
    expect(evidenceSummaryResultSchema.safeParse({ ...base, advisory: false }).success).toBe(false);
    expect(
      evidenceSummaryResultSchema.safeParse({ ...base, matchedRequirements: [{ requirement: 'r', addressed: 'approved', note: '' }] }).success,
    ).toBe(false);
  });
});

describe('request schemas', () => {
  it('limits prompt to 4000 chars and requires non-empty', () => {
    expect(campaignDraftRequestSchema.safeParse({ prompt: 'x'.repeat(4000) }).success).toBe(true);
    expect(campaignDraftRequestSchema.safeParse({ prompt: 'x'.repeat(4001) }).success).toBe(false);
    expect(campaignDraftRequestSchema.safeParse({ prompt: '   ' }).success).toBe(false);
  });
  it('rejects unknown keys (no smuggling wallet data)', () => {
    expect(campaignDraftRequestSchema.safeParse({ prompt: 'x', walletSecret: 'abc' }).success).toBe(false);
    expect(campaignDraftRequestSchema.safeParse({ prompt: 'x', current: { refundSecret: 'abc' } }).success).toBe(false);
  });
  it('validates evidenceId', () => {
    expect(evidenceSummaryRequestSchema.safeParse({ evidenceId: '3f1c2a9e-1111-4a4a-9b9b-123456789abc' }).success).toBe(true);
    expect(evidenceSummaryRequestSchema.safeParse({ evidenceId: '../etc/passwd' }).success).toBe(false);
    expect(evidenceSummaryRequestSchema.safeParse({}).success).toBe(false);
  });
});
