// POST /api/transactions — anyone (rate-limited) reports a tx hash for a campaign.
// Stored `pending` unless the indexer already shows it; never trusted as proof.
import { getOptionalUser, requireAdminClient } from '@/server/auth';
import { jsonResponse, parseJsonBody, route } from '@/server/http';
import { clientKey, enforceRateLimit, transactionReportLimiter } from '@/server/rate-limit';
import { reportTransactionSchema } from '@/server/schemas';
import { reportTransaction } from '@/server/transactions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request) => {
  const user = await getOptionalUser();
  enforceRateLimit(transactionReportLimiter, clientKey(req, user?.userId));
  const body = await parseJsonBody(req, reportTransactionSchema, 4096);
  const admin = requireAdminClient();
  const { transaction, created } = await reportTransaction(body, { admin, reporterId: user?.userId ?? null });
  return jsonResponse({ transaction }, created ? 201 : 200);
});
