import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '@/server/http';
import { campaignCopilotResultSchema, evidenceSummaryResultSchema } from '@/lib/ai/schemas';
import { resetRateLimits } from '@/lib/ai/rate-limit';
import { PDF_BYTES, validCopilotOutput, validEvidenceOutput, textMessage } from './helpers';

const auth = vi.hoisted(() => ({ requireUser: vi.fn() }));
const evidence = vi.hoisted(() => ({ loadEvidenceForAI: vi.fn() }));
const ai = vi.hoisted(() => ({ client: null as unknown, create: undefined as unknown }));

vi.mock('@/server/auth', () => auth);
vi.mock('@/server/evidence-access', () => evidence);
vi.mock('@/lib/ai/client', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/lib/ai/client')>();
  return { ...orig, getAnthropicClient: () => ai.client };
});

const { POST: draftPOST } = await import('@/app/api/ai/campaign-draft/route');
const { POST: evidencePOST } = await import('@/app/api/ai/evidence-summary/route');

function req(body: unknown, raw?: string) {
  return new Request('http://localhost/api/ai/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw ?? JSON.stringify(body),
  });
}

function organizer(role = 'organizer') {
  auth.requireUser.mockImplementation(async (roles?: string[]) => {
    if (roles && !roles.includes(role)) throw new HttpError(403, 'FORBIDDEN', 'Not allowed.');
    return { userId: `user-${role}`, profile: { id: `user-${role}`, role } };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimits();
  ai.client = null;
  organizer();
});

describe('POST /api/ai/campaign-draft', () => {
  it('requires organizer/admin', async () => {
    organizer('contributor');
    const res = await draftPOST(req({ prompt: 'x' }));
    expect(res.status).toBe(403);
    expect(auth.requireUser).toHaveBeenCalledWith(['organizer', 'admin']);
  });

  it('401 passes through', async () => {
    auth.requireUser.mockRejectedValueOnce(new HttpError(401, 'UNAUTHENTICATED', 'Sign in.'));
    const res = await draftPOST(req({ prompt: 'x' }));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('UNAUTHENTICATED');
  });

  it('validates input: empty, too long, bad JSON, unknown keys', async () => {
    for (const r of [req({ prompt: '' }), req({ prompt: 'x'.repeat(4001) }), req(null, '{nope'), req({ prompt: 'x', seed: 'abc' })]) {
      const res = await draftPOST(r);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toMatch(/VALIDATION_ERROR|INVALID_JSON/);
    }
  });

  it('returns a fallback result without an API key', async () => {
    const res = await draftPOST(req({ prompt: 'Community garden needs $3,000 for tools.' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(campaignCopilotResultSchema.safeParse(body).success).toBe(true);
    expect(body.source).toBe('fallback');
  });

  it('returns an llm result with a mocked client', async () => {
    const create = vi.fn().mockResolvedValue(textMessage(JSON.stringify(validCopilotOutput())));
    ai.client = { beta: { messages: { create } } };
    const res = await draftPOST(req({ prompt: 'Surgery for Ana, $10,000', current: { title: 'Ana' } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('llm');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rate limits per user with 429 + retry-after', async () => {
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) last = await draftPOST(req({ prompt: 'Garden $100' }));
    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).toBeTruthy();
    expect((await last!.json()).error.code).toBe('RATE_LIMITED');
    organizer('admin'); // different user still allowed
    expect((await draftPOST(req({ prompt: 'Garden $100' }))).status).toBe(200);
  });
});

describe('POST /api/ai/evidence-summary', () => {
  const record = { id: 'ev1', mimeType: 'application/pdf', fileName: 'invoice.pdf' };

  it('404 when loader returns null (missing or no access), passes userId', async () => {
    evidence.loadEvidenceForAI.mockResolvedValueOnce(null);
    const res = await evidencePOST(req({ evidenceId: 'ev1' }));
    expect(res.status).toBe(404);
    expect(evidence.loadEvidenceForAI).toHaveBeenCalledWith('ev1', 'user-organizer');
  });

  it('validates evidenceId', async () => {
    const res = await evidencePOST(req({ evidenceId: '../../x' }));
    expect(res.status).toBe(400);
    expect(evidence.loadEvidenceForAI).not.toHaveBeenCalled();
  });

  it('fallback without key; llm with mocked client', async () => {
    evidence.loadEvidenceForAI.mockResolvedValue({ record, bytes: PDF_BYTES, requirements: ['Invoice', 'Receipt'] });
    const fb = await (await evidencePOST(req({ evidenceId: 'ev1' }))).json();
    expect(evidenceSummaryResultSchema.safeParse(fb).success).toBe(true);
    expect(fb.source).toBe('fallback');

    const create = vi.fn().mockResolvedValue(textMessage(JSON.stringify(validEvidenceOutput())));
    ai.client = { beta: { messages: { create } } };
    const res = await evidencePOST(req({ evidenceId: 'ev1' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.source).toBe('llm');
    expect(body.disclaimer).toBe('AI summary — not a verification of authenticity');
  });
});
