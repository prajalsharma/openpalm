// POST /api/ai/evidence-summary — organizer / assigned reviewer / admin (access enforced by
// loadEvidenceForAI). Body: { evidenceId } → EvidenceSummaryResult. Advisory only.

import { requireUser } from '@/server/auth';
import { loadEvidenceForAI } from '@/server/evidence-access';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { summarizeEvidence } from '@/lib/ai/evidence-assistant';
import { AI_RATE_LIMITS, checkRateLimit } from '@/lib/ai/rate-limit';
import { evidenceSummaryRequestSchema } from '@/lib/ai/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export const POST = route(async (req: Request) => {
  const { userId } = await requireUser();

  const rl = checkRateLimit(`evidence-summary:${userId}`, AI_RATE_LIMITS.evidenceSummary);
  if (!rl.allowed) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many AI summary requests. Try again shortly.', {
      retryAfter: rl.retryAfterSec,
    });
  }

  const { evidenceId } = await parseJsonBody(req, evidenceSummaryRequestSchema, 4 * 1024);
  const loaded = await loadEvidenceForAI(evidenceId, userId);
  // null = missing OR not allowed; same 404 so ids cannot be probed.
  if (!loaded) throw new HttpError(404, 'NOT_FOUND', 'Evidence not found.');

  const result = await summarizeEvidence({
    bytes: loaded.bytes,
    mimeType: loaded.record.mimeType,
    requirements: loaded.requirements,
    fileName: loaded.record.fileName,
  });
  return jsonResponse(result, 200);
});
