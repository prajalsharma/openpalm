// POST /api/campaigns/[id]/evidence — organizer uploads milestone evidence (multipart:
// file + position). Type from magic bytes (pdf/jpeg/png/webp), ≤10 MB, sha256 computed
// here, stored privately at evidence/<campaignId>/<uuid>.
import { randomUUID } from 'node:crypto';
import { EVIDENCE_COLUMNS } from '@/lib/database/columns';
import { toEvidenceRecord } from '@/lib/database/mappers';
import type { EvidenceRow } from '@/lib/database/rows';
import { requireAdminClient, requireUser } from '@/server/auth';
import { audit, loadCampaignRow, requireStatus } from '@/server/campaigns';
import { HttpError, dbError, jsonResponse, parseParam, route } from '@/server/http';
import { clientKey, enforceRateLimit, evidenceUploadLimiter } from '@/server/rate-limit';
import { positionParam, uuid } from '@/server/schemas';
import { MAX_EVIDENCE_BYTES, sanitizeFileName, sha256OfBytes, sniffEvidenceMime } from '@/server/upload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const MULTIPART_OVERHEAD = 64 * 1024;

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId } = await requireUser();
  enforceRateLimit(evidenceUploadLimiter, clientKey(req, userId));

  const len = Number(req.headers.get('content-length') ?? '0');
  if (len > MAX_EVIDENCE_BYTES + MULTIPART_OVERHEAD) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Evidence files can be at most 10 MB.');
  }
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the file as multipart/form-data.');
  }

  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  if (row.organizer_id !== userId) throw new HttpError(403, 'FORBIDDEN', 'Only the organizer can upload evidence.');
  requireStatus(row, ['live'], 'upload evidence');

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Could not read the uploaded form.');
  }
  const file = form.get('file');
  if (!(file instanceof Blob)) throw new HttpError(400, 'VALIDATION_ERROR', 'file is required.');
  const posRaw = form.get('position');
  const pos = positionParam.safeParse(typeof posRaw === 'string' ? posRaw : undefined);
  if (!pos.success) throw new HttpError(400, 'VALIDATION_ERROR', 'position must be 0, 1 or 2.');
  if (file.size === 0) throw new HttpError(400, 'VALIDATION_ERROR', 'The file is empty.');
  if (file.size > MAX_EVIDENCE_BYTES) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Evidence files can be at most 10 MB.');

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_EVIDENCE_BYTES) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Evidence files can be at most 10 MB.');
  const mime = sniffEvidenceMime(bytes);
  if (!mime) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only PDF, JPEG, PNG or WebP files are accepted.');
  const sha256 = sha256OfBytes(bytes);
  const fileName = sanitizeFileName(file instanceof File ? file.name : 'evidence', mime);

  const { data: ms, error: mErr } = await admin
    .from('milestones')
    .select('id')
    .eq('campaign_id', id)
    .eq('position', pos.data)
    .maybeSingle();
  if (mErr) dbError('milestone read', mErr);
  if (!ms) throw new HttpError(404, 'NOT_FOUND', 'Milestone not found.');

  const storagePath = `${id}/${randomUUID()}`;
  const { error: upErr } = await admin.storage.from('evidence').upload(storagePath, bytes, { contentType: mime, upsert: false });
  if (upErr) {
    console.error('[evidence] storage upload failed', upErr.name ?? '');
    throw new HttpError(502, 'INTERNAL', 'Could not store the file. Try again.');
  }

  const { data, error } = await admin
    .from('evidence')
    .insert({
      campaign_id: id,
      milestone_id: ms.id,
      position: pos.data,
      file_name: fileName,
      mime_type: mime,
      size_bytes: bytes.byteLength,
      sha256,
      storage_path: storagePath,
      uploaded_by: userId,
    })
    .select(EVIDENCE_COLUMNS)
    .single();
  if (error || !data) {
    await admin.storage.from('evidence').remove([storagePath]);
    dbError('evidence insert', error);
  }
  await audit(admin, { campaignId: id, type: 'evidence.uploaded', actorId: userId, metadata: { position: pos.data, sha256 } });
  return jsonResponse({ evidence: toEvidenceRecord(data as unknown as EvidenceRow) }, 201);
});
