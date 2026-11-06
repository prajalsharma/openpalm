// Evidence loader for the AI evidence assistant (Agent 4).
//
//   loadEvidenceForAI(evidenceId, userId) →
//     { record, bytes, requirements } | null
//
// null = no such evidence OR the user is not the campaign organizer, an
// assigned reviewer, or an admin (existence is not revealed). Throws
// HttpError(503) when Supabase is not configured and HttpError(409) when the
// stored file no longer matches its recorded sha256.
import 'server-only';
import { createHash } from 'node:crypto';
import type { EvidenceRecord } from '@/types/domain';
import { EVIDENCE_COLUMNS_WITH_PATH } from '@/lib/database/columns';
import { toEvidenceRecord } from '@/lib/database/mappers';
import type { EvidenceRow } from '@/lib/database/rows';
import { canAccessEvidence, getCampaignAccess, getUserRole } from './access';
import { requireAdminClient } from './auth';
import { HttpError, dbError } from './http';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadEvidenceForAI(
  evidenceId: string,
  userId: string,
): Promise<{ record: EvidenceRecord; bytes: Uint8Array; requirements: string[] } | null> {
  if (!UUID_RE.test(evidenceId) || !UUID_RE.test(userId)) return null;
  const admin = requireAdminClient();

  const { data: ev, error } = await admin
    .from('evidence')
    .select(EVIDENCE_COLUMNS_WITH_PATH)
    .eq('id', evidenceId)
    .maybeSingle();
  if (error) dbError('evidence read', error);
  if (!ev) return null;
  const row = ev as unknown as EvidenceRow;

  const [{ data: campaign, error: cErr }, role] = await Promise.all([
    admin.from('campaigns').select('id,organizer_id').eq('id', row.campaign_id).maybeSingle(),
    getUserRole(admin, userId),
  ]);
  if (cErr) dbError('campaign read', cErr);
  if (!campaign || !role) return null;
  const access = await getCampaignAccess(admin, campaign as { id: string; organizer_id: string }, userId, role);
  if (!canAccessEvidence(access)) return null;

  const { data: ms, error: mErr } = await admin
    .from('milestones')
    .select('evidence_requirements')
    .eq('id', row.milestone_id)
    .maybeSingle();
  if (mErr) dbError('milestone read', mErr);

  if (!row.storage_path) return null;
  const { data: blob, error: sErr } = await admin.storage.from('evidence').download(row.storage_path);
  if (sErr || !blob) {
    console.error('[evidence] download failed', sErr?.name ?? '');
    throw new HttpError(502, 'INTERNAL', 'Could not load the evidence file from storage.');
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== row.sha256) {
    throw new HttpError(409, 'INTEGRITY_ERROR', 'The stored evidence file does not match its recorded hash.');
  }
  return {
    record: toEvidenceRecord(row),
    bytes,
    requirements: ((ms?.evidence_requirements as string[] | null | undefined) ?? []).slice(),
  };
}
