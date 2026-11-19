// DELETE /api/auth/identities/[id]  → { ok: true }   (never the last sign-in method)
import { z } from 'zod';
import { requireAdminClient, requireUser } from '@/server/auth';
import { jsonResponse, parseParam, route } from '@/server/http';
import { accountChangeLimiter, enforceRateLimit } from '@/server/rate-limit';
import { assertSameOrigin } from '@/server/signin/request';
import { unlinkIdentity } from '@/server/signin/accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  assertSameOrigin(req);
  const { userId } = await requireUser();
  enforceRateLimit(accountChangeLimiter, `u:${userId}`);
  const id = parseParam((await ctx.params).id, z.string().uuid(), 'Sign-in method');
  await unlinkIdentity(requireAdminClient(), userId, id);
  return jsonResponse({ ok: true });
});
