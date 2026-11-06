// GET /api/evidence/[id]/url — 5-minute signed URL for organizer, assigned reviewers, admins.
import { EVIDENCE_COLUMNS_WITH_PATH } from '@/lib/database/columns';
import type { EvidenceRow } from '@/lib/database/rows';
import { canAccessEvidence, getCampaignAccess } from '@/server/access';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseParam, route } from '@/server/http';
import { uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const EXPIRES_IN = 300;

export const GET = route(async (_req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Evidence');
  const { userId, profile } = await requireUser();
  const admin = requireAdminClient();
  const { data: ev, error } = await admin.from('evidence').select(EVIDENCE_COLUMNS_WITH_PATH).eq('id', id).maybeSingle();
  if (error) dbError('evidence read', error);
  const notFound = new HttpError(404, 'NOT_FOUND', 'Evidence not found.');
  if (!ev) throw notFound;
  const row = ev as unknown as EvidenceRow;
  const { data: c, error: cErr } = await admin.from('campaigns').select('id,organizer_id').eq('id', row.campaign_id).maybeSingle();
  if (cErr) dbError('campaign read', cErr);
  if (!c) throw notFound;
  const access = await getCampaignAccess(admin, c as { id: string; organizer_id: string }, userId, profile.role);
  if (!canAccessEvidence(access) || !row.storage_path) throw notFound;

  const { data: signed, error: sErr } = await admin.storage.from('evidence').createSignedUrl(row.storage_path, EXPIRES_IN, {
    download: row.file_name,
  });
  if (sErr || !signed?.signedUrl) {
    console.error('[evidence] sign failed', sErr?.name ?? '');
    throw new HttpError(502, 'INTERNAL', 'Could not create a download link.');
  }
  await audit(admin, { campaignId: row.campaign_id, type: 'evidence.accessed', actorId: userId, metadata: { position: row.position } });
  return jsonResponse({ url: signed.signedUrl, expiresIn: EXPIRES_IN });
});
