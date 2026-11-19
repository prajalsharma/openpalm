// POST /api/auth/wallet/nonce  { address }  → { nonce, issuedAt, expirationTime, networkId }
// Issues a single-use, 5-minute nonce bound to this unshielded address and network.
import { z } from 'zod';
import { requireAdminClient } from '@/server/auth';
import { jsonResponse, parseJsonBody, route } from '@/server/http';
import { clientKey, enforceRateLimit, walletNonceLimiter } from '@/server/rate-limit';
import { assertSameOrigin } from '@/server/signin/request';
import { issueNonce, walletSignInDisabled, walletSignInEnabled } from '@/server/signin/wallet';
import { expectedNetwork } from '@/lib/offer-indexer/codec';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ address: z.string().min(10).max(200) }).strict();

export const POST = route(async (req: Request) => {
  if (!walletSignInEnabled()) throw walletSignInDisabled();
  assertSameOrigin(req);
  enforceRateLimit(walletNonceLimiter, clientKey(req));
  const { address } = await parseJsonBody(req, schema, 2048);
  const networkId = expectedNetwork();
  const issued = await issueNonce(requireAdminClient(), address, networkId);
  return jsonResponse({ ...issued, networkId });
});
