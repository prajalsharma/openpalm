// POST /api/auth/email/link  { email }  → { sent: true }
// Adds an email to the signed-in account: Supabase emails a confirmation link
// to the new address; the email is linked once it is opened.
import { z } from 'zod';
import { requireUser } from '@/server/auth';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { accountChangeLimiter, enforceRateLimit, magicLinkIpLimiter, clientKey } from '@/server/rate-limit';
import { assertSameOrigin, requestOrigin, serverClient } from '@/server/signin/request';
import { normaliseEmail } from '@/server/signin/accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ email: z.string().min(3).max(320) }).strict();

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const { userId } = await requireUser();
  enforceRateLimit(accountChangeLimiter, `u:${userId}`);
  enforceRateLimit(magicLinkIpLimiter, clientKey(req));
  const body = await parseJsonBody(req, schema, 2048);
  const email = normaliseEmail(body.email);
  if (!email || email.endsWith('.invalid')) throw new HttpError(400, 'VALIDATION_ERROR', 'Enter a valid email address.');

  const server = await serverClient();
  const redirect = new URL('/auth/callback', requestOrigin(req).origin);
  redirect.searchParams.set('next', '/dashboard/account');
  const { error } = await server.auth.updateUser({ email }, { emailRedirectTo: redirect.toString() });
  if (error) {
    // Same reply for "address taken" and other failures: no account enumeration.
    console.error('[signin] email link failed', error.status ?? '', error.code ?? '');
    throw new HttpError(409, 'EMAIL_NOT_LINKED', "We couldn't add that email. Check it, or use another one.");
  }
  return jsonResponse({ sent: true });
});
