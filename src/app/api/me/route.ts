// GET /api/me — own profile. PATCH /api/me — change display name.
import { PROFILE_COLUMNS } from '@/lib/database/columns';
import { toProfile } from '@/lib/database/mappers';
import type { ProfileRow } from '@/lib/database/rows';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/server/auth';
import { HttpError, dbError, jsonResponse, parseJsonBody, route, supabaseNotConfigured } from '@/server/http';
import { updateMeSchema } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  const { profile } = await requireUser();
  return jsonResponse({ profile });
});

export const PATCH = route(async (req: Request) => {
  const { userId } = await requireUser();
  const body = await parseJsonBody(req, updateMeSchema, 4096);
  // User-scoped client: RLS + the column grant allow display_name only.
  const db = await createSupabaseServerClient();
  if (!db) throw supabaseNotConfigured();
  const { data, error } = await db
    .from('profiles')
    .update({ display_name: body.displayName })
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (error) dbError('profile update', error);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'Profile not found.');
  return jsonResponse({ profile: toProfile(data as unknown as ProfileRow) });
});
