// POST /api/auth/sign-out  { everywhere?: boolean }  → { ok: true }
// everywhere = revoke every session of this account (all devices).
import { z } from 'zod';
import { jsonResponse, parseJsonBody, route } from '@/server/http';
import { assertSameOrigin, currentUserId, serverClient } from '@/server/signin/request';
import { audit } from '@/server/campaigns';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ everywhere: z.boolean().default(false) }).strict();

export const POST = route(async (req: Request) => {
  assertSameOrigin(req);
  const { everywhere } = await parseJsonBody(req, schema, 256);
  const server = await serverClient();
  const userId = await currentUserId(server);
  await server.auth.signOut({ scope: everywhere ? 'global' : 'local' });
  const admin = getSupabaseAdminClient();
  if (admin && userId && everywhere) await audit(admin, { campaignId: null, type: 'auth.sign_out_everywhere', actorId: userId });
  return jsonResponse({ ok: true });
});
