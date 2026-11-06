// POST /api/admin/profiles/[id] — admin sets a user's role and/or verification status.
import { PROFILE_COLUMNS } from '@/lib/database/columns';
import { toProfile } from '@/lib/database/mappers';
import type { ProfileRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { adminProfileUpdateSchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Profile');
  const { userId } = await requireUser(['admin']);
  const body = await parseJsonBody(req, adminProfileUpdateSchema, 4096);
  if (id === userId && body.role !== undefined && body.role !== 'admin') {
    throw new HttpError(409, 'CONFLICT', 'You cannot remove your own admin role.');
  }
  const admin = requireAdminClient();
  const update: Record<string, string> = {};
  if (body.role) update.role = body.role;
  if (body.verificationStatus) update.verification_status = body.verificationStatus;
  const { data, error } = await admin.from('profiles').update(update).eq('id', id).select(PROFILE_COLUMNS).maybeSingle();
  if (error) dbError('profile admin update', error);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Profile not found.');
  await audit(admin, { campaignId: null, type: 'profile.updated', actorId: userId, metadata: { profileId: id, ...body } });
  return jsonResponse({ profile: toProfile(data as unknown as ProfileRow) });
});
