// Test helpers for tests/ai (Agent 4). Fake Anthropic client returning canned structured output.
import { vi } from 'vitest';
import type { AiClient } from '@/lib/ai/client';
import type { AiConfig } from '@/lib/ai/config';
import type { LlmCopilotOutput, LlmEvidenceOutput } from '@/lib/ai/schemas';

export const testConfig: AiConfig = {
  apiKey: 'test-key',
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  useRefusalFallback: true,
  copilotTimeoutMs: 1000,
  evidenceTimeoutMs: 1000,
};

export function textMessage(text: string, stop_reason = 'end_turn') {
  return { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text }], stop_reason, usage: {} };
}

export function fakeClient(...responses: Array<unknown | Error>) {
  const create = vi.fn();
  for (const r of responses) {
    if (r instanceof Error) create.mockRejectedValueOnce(r);
    else create.mockResolvedValueOnce(typeof r === 'string' ? textMessage(r) : r);
  }
  const client = { beta: { messages: { create } } } as unknown as AiClient;
  return { client, create };
}

export function validCopilotOutput(over: Partial<LlmCopilotOutput> = {}): LlmCopilotOutput {
  return {
    title: 'Hip surgery for Ana',
    category: 'medical',
    summary: 'Ana needs hip surgery after a fall.',
    description: 'Ana, 67, fractured her hip in March 2026. The surgery costs 9000 tUSD and recovery 1000 tUSD.',
    problemStatement: 'Without surgery Ana cannot walk.',
    targetAmount: '10000',
    budget: [
      { item: 'Surgery', amount: '9000', note: 'Hospital quote' },
      { item: 'Recovery', amount: '1000', note: '' },
    ],
    milestones: [
      { title: 'Deposit', description: 'Book surgery', allocatedAmount: '3000', evidenceRequirements: ['Hospital quote'], beneficiaryLabel: 'City Hospital billing' },
      { title: 'Surgery', description: 'Operation', allocatedAmount: '6000', evidenceRequirements: ['Invoice', 'Receipt'], beneficiaryLabel: 'City Hospital billing' },
      { title: 'Recovery', description: 'Physio', allocatedAmount: '1000', evidenceRequirements: ['Physio invoice'], beneficiaryLabel: 'Physio clinic' },
    ],
    faq: [{ question: 'When is the surgery?', answer: 'Planned for May 2026.' }],
    organizerBio: 'Ana’s daughter.',
    missingInformation: [],
    qualitySuggestions: ['Add the hospital name.'],
    ...over,
  };
}

export function validEvidenceOutput(over: Partial<LlmEvidenceOutput> = {}): LlmEvidenceOutput {
  return {
    summary: 'An invoice from City Hospital dated 2 May 2026 for 9000 tUSD.',
    requirements: [
      { index: 0, addressed: 'yes', note: 'Itemized invoice present.' },
      { index: 1, addressed: 'no', note: 'No payment receipt in this file.' },
    ],
    missingDocuments: ['Payment receipt'],
    concerns: [],
    ...over,
  };
}

/** Minimal valid PDF-ish bytes (content not parsed by tests). */
export const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF');
