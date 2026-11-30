// POST /api/auth/email/unlink  {}  → { ok: true }   (never the last sign-in method)
import { requireAdminClient, requireUser } from '@/server/auth';
import { jsonResponse, route } from '@/server/http';
import { accountChangeLimiter, enforceRateLimit } from '@/server/rate-limit';
import { assertSameOrigin } from '@/server/signin/request';
import { unlinkEmail } from '@/server/signin/accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const { userId } = await requireUser();
  enforceRateLimit(accountChangeLimiter, `u:${userId}`);
  await unlinkEmail(requireAdminClient(), userId);
  return jsonResponse({ ok: true });
});
