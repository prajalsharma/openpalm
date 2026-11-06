// POST /api/campaigns/[id]/keys — the assigned party registers their per-campaign role PUBLIC key
// (roleKey commitment). Secrets never leave the browser. When all 8 constructor keys exist
// (organizer, admin, 3 reviewers, 3 beneficiaries) the campaign becomes ready_to_deploy.
import { requireAdminClient, requireUser } from '@/server/auth';
import {
  audit,
  loadActiveReviewers,
  loadCampaignRow,
  loadMilestoneRows,
  refreshKeyReadiness,
  requireStatus,
} from '@/server/campaigns';
import { zeroSecretRoleKey } from '@/server/chain-config';
import { HttpError, dbError, jsonResponse, parseJsonBody, parseParam, route } from '@/server/http';
import { registerKeySchema, uuid } from '@/server/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, ctx: Ctx) => {
  const id = parseParam((await ctx.params).id, uuid, 'Campaign');
  const { userId, profile } = await requireUser();
  const body = await parseJsonBody(req, registerKeySchema);
  const admin = requireAdminClient();
  const row = await loadCampaignRow(admin, id);
  requireStatus(row, ['approved', 'ready_to_deploy'], 'register keys');
  const [ms, rv] = await Promise.all([loadMilestoneRows(admin, id), loadActiveReviewers(admin, id)]);
  const forbidden = () => new HttpError(403, 'FORBIDDEN', 'You are not assigned to that role on this campaign.');

  // Authorization: only the party assigned to the role/slot.
  switch (body.role) {
    case 'organizer':
      if (row.organizer_id !== userId) throw forbidden();
      break;
    case 'admin':
      if (profile.role !== 'admin' || row.admin_profile_id !== userId) throw forbidden();
      break;
    case 'reviewer':
      if (rv.find((r) => r.slot === body.slot)?.reviewer_profile_id !== userId) throw forbidden();
      break;
    case 'beneficiary':
      if (ms.find((m) => m.position === body.slot)?.beneficiary_profile_id !== userId) throw forbidden();
      break;
  }

  // The key derivable from an all-zero secret is public knowledge: refuse it (the contract does too).
  if (body.publicKey === (await zeroSecretRoleKey(body.role, row.chain_campaign_id))) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'That key was made from an empty secret. Generate a new key on your device.');
  }

  // A key may not be reused across different roles (role keys are domain-separated hashes,
  // so a collision means a client bug). One beneficiary for several milestones may reuse its key.
  const others: { role: string; slot: number | null; key: string | null }[] = [
    { role: 'organizer', slot: null, key: row.organizer_key },
    { role: 'admin', slot: null, key: row.admin_key },
    ...rv.map((r) => ({ role: 'reviewer', slot: r.slot, key: r.reviewer_commitment })),
    ...ms.map((m) => ({ role: 'beneficiary', slot: m.position, key: m.beneficiary_key })),
  ];
  const clash = others.find(
    (o) =>
      o.key === body.publicKey &&
      !(o.role === body.role && (o.slot ?? null) === (body.slot ?? null)) &&
      !(o.role === 'beneficiary' && body.role === 'beneficiary'),
  );
  if (clash) throw new HttpError(409, 'CONFLICT', 'That key is already registered for a different role on this campaign.');

  let error: { code?: string; message?: string } | null = null;
  switch (body.role) {
    case 'organizer':
      ({ error } = await admin.from('campaigns').update({ organizer_key: body.publicKey }).eq('id', id));
      break;
    case 'admin':
      ({ error } = await admin.from('campaigns').update({ admin_key: body.publicKey }).eq('id', id));
      break;
    case 'reviewer':
      ({ error } = await admin
        .from('reviewers')
        .update({ reviewer_commitment: body.publicKey, status: 'key_registered' })
        .eq('campaign_id', id)
        .eq('slot', body.slot!)
        .eq('reviewer_profile_id', userId)
        .neq('status', 'removed'));
      break;
    case 'beneficiary':
      ({ error } = await admin
        .from('milestones')
        .update({ beneficiary_key: body.publicKey })
        .eq('campaign_id', id)
        .eq('position', body.slot!)
        .eq('beneficiary_profile_id', userId));
      break;
  }
  if (error) dbError('key registration', error);

  const status = await refreshKeyReadiness(admin, id);
  await audit(admin, {
    campaignId: id,
    type: 'campaign.key_registered',
    actorId: userId,
    metadata: { role: body.role, ...(body.slot !== undefined ? { slot: body.slot } : {}) },
  });
  return jsonResponse({ ok: true, appStatus: status });
});
