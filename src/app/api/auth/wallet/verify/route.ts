// POST /api/auth/wallet/verify
//   { message, signature, verifyingKey, scheme?, next?, intent: 'signin' | 'link' }
//   signin → starts a Supabase session (httpOnly cookies) → { redirectTo }
//   link   → adds this wallet to the signed-in account     → { linked: true }
// The signature and key are used for this check only; they are never stored.
import { z } from 'zod';
import { requireAdminClient } from '@/server/auth';
import { HttpError, jsonResponse, parseJsonBody, route } from '@/server/http';
import { clientKey, enforceRateLimit, walletVerifyLimiter } from '@/server/rate-limit';
import { auditSignIn, linkIdentity, resolveAccount, startSession, type VerifiedIdentity } from '@/server/signin/accounts';
import { assertSameOrigin, currentUserId, requestOrigin, serverClient } from '@/server/signin/request';
import { defaultVerifyDeps, verifyWalletSignIn, walletSignInDisabled, walletSignInEnabled } from '@/server/signin/wallet';
import { compactAddress, shortAddress } from '@/lib/auth/siwm';
import { sanitizeNext } from '@/lib/auth/redirect';
import { expectedNetwork } from '@/lib/offer-indexer/codec';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z
  .object({
    message: z.string().min(1).max(2000),
    signature: z.string().min(1).max(512),
    verifyingKey: z.string().min(1).max(256),
    scheme: z.string().max(64).optional(),
    next: z.string().max(512).optional(),
    intent: z.enum(['signin', 'link']).default('signin'),
  })
  .strict();

export const POST = route(async (req: Request) => {
  if (!walletSignInEnabled()) throw walletSignInDisabled();
  assertSameOrigin(req);
  enforceRateLimit(walletVerifyLimiter, clientKey(req));
  const body = await parseJsonBody(req, schema, 8192);
  const admin = requireAdminClient();
  const server = await serverClient();

  // For linking, require the session first so a signature is never spent for nothing.
  const linkTo = body.intent === 'link' ? await currentUserId(server) : null;
  if (body.intent === 'link' && !linkTo) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to link a wallet.');

  const { host, origin } = requestOrigin(req);
  const fields = await verifyWalletSignIn(
    { message: body.message, signature: body.signature, verifyingKey: body.verifyingKey, scheme: body.scheme },
    { host, origin, networkId: expectedNetwork(), now: Date.now() },
    defaultVerifyDeps(admin),
  );

  const short = shortAddress(fields.address);
  const identity: VerifiedIdentity = { provider: 'midnight', subject: fields.address, label: short, displayName: compactAddress(fields.address) };

  if (linkTo) {
    await linkIdentity(admin, linkTo, identity);
    return jsonResponse({ linked: true });
  }
  const account = await resolveAccount(admin, identity);
  await startSession(admin, server, account.email);
  await auditSignIn(admin, account.userId, 'midnight', account.created);
  return jsonResponse({ redirectTo: sanitizeNext(body.next) });
});
