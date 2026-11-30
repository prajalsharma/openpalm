// POST /api/auth/privy  { accessToken, next?, intent: 'signin' | 'link' }
//   Verifies the Privy access token with the Privy server SDK, maps the Privy
//   DID to an OpenPalm identity, then signs in (Supabase session) or links.
//   The client logs out of Privy right after: Privy is only the login moment.
import { z } from 'zod';
import { requireAdminClient } from '@/server/auth';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { clientKey, enforceRateLimit, privyLimiter } from '@/server/rate-limit';
import { auditSignIn, linkIdentity, resolveAccount, startSession } from '@/server/signin/accounts';
import { createPrivyGateway, privyConfig, privyNotConfigured, verifyPrivyLogin } from '@/server/signin/privy';
import { assertSameOrigin, currentUserId, serverClient } from '@/server/signin/request';
import { sanitizeNext } from '@/lib/auth/redirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z
  .object({
    accessToken: z.string().min(20).max(4096),
    next: z.string().max(512).optional(),
    intent: z.enum(['signin', 'link']).default('signin'),
  })
  .strict();

export const POST = route(async (req: Request) => {
  const cfg = privyConfig();
  if (!cfg) throw privyNotConfigured();
  assertSameOrigin(req);
  enforceRateLimit(privyLimiter, clientKey(req));
  const body = await parseJsonBody(req, schema, 8192);
  const admin = requireAdminClient();
  const server = await serverClient();

  const linkTo = body.intent === 'link' ? await currentUserId(server) : null;
  if (body.intent === 'link' && !linkTo) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to link an account.');

  const identity = await verifyPrivyLogin(await createPrivyGateway(cfg), cfg, body.accessToken);
  if (linkTo) {
    await linkIdentity(admin, linkTo, identity);
    return jsonResponse({ linked: true });
  }
  const account = await resolveAccount(admin, identity);
  await startSession(admin, server, account.email);
  await auditSignIn(admin, account.userId, 'privy', account.created);
  return jsonResponse({ redirectTo: sanitizeNext(body.next) });
});
