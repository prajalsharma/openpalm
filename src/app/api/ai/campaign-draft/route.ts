// POST /api/ai/campaign-draft — organizer/admin. Advisory AI campaign draft.
// Body: { prompt: string (≤4000), current?: Partial<CampaignDraft> } → CampaignCopilotResult
// Without ANTHROPIC_API_KEY (or on AI failure) returns `source: 'fallback'`, never an error page.

import { requireUser } from '@/server/auth';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { generateCampaignDraft } from '@/lib/ai/campaign-copilot';
import { AI_LIMITS } from '@/lib/ai/config';
import { AI_RATE_LIMITS, checkRateLimit } from '@/lib/ai/rate-limit';
import { campaignDraftRequestSchema } from '@/lib/ai/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export const POST = route(async (req: Request) => {
  const { userId } = await requireUser(['organizer', 'admin']);

  const rl = checkRateLimit(`campaign-draft:${userId}`, AI_RATE_LIMITS.campaignDraft);
  if (!rl.allowed) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many AI draft requests. Try again shortly.', {
      retryAfter: rl.retryAfterSec,
    });
  }

  const body = await parseJsonBody(req, campaignDraftRequestSchema, AI_LIMITS.bodyMaxBytes);
  const result = await generateCampaignDraft({ prompt: body.prompt, current: body.current });
  return jsonResponse(result, 200);
});
