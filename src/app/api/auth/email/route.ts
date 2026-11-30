// POST /api/auth/email  { email, next? }  → { sent: true }
// Sends a Supabase magic link. Rate-limited per IP and per address. The reply
// is the same whether or not the address already has an account.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { clientKey, enforceRateLimit, magicLinkEmailLimiter, magicLinkIpLimiter } from '@/server/rate-limit';
import { assertSameOrigin, requestOrigin, serverClient } from '@/server/signin/request';
import { normaliseEmail } from '@/server/signin/accounts';
import { sanitizeNext } from '@/lib/auth/redirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ email: z.string().min(3).max(320), next: z.string().max(512).optional() }).strict();

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  enforceRateLimit(magicLinkIpLimiter, clientKey(req));
  const body = await parseJsonBody(req, schema, 2048);
  const email = normaliseEmail(body.email);
  if (!email || email.endsWith('.invalid')) throw new HttpError(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
  enforceRateLimit(magicLinkEmailLimiter, `email:${createHash('sha256').update(email).digest('hex')}`);

  const redirect = new URL('/auth/callback', requestOrigin(req).origin);
  redirect.searchParams.set('next', sanitizeNext(body.next));
  const server = await serverClient();
  const { error } = await server.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect.toString() } });
  if (error) {
    console.error('[signin] magic link failed', error.status ?? '', error.code ?? '');
    throw new HttpError(503, 'EMAIL_UNAVAILABLE', "We couldn't send the link right now. Retry in a moment.");
  }
  return jsonResponse({ sent: true });
});
