-- OpenPalm — grants, row-level security, public views.
--
-- Supabase grants ALL on new public tables to anon/authenticated by default
-- privileges, so we revoke first and grant back exactly what each role needs
-- (including column-level grants that hide storage_path / reported_by / actor_id).
--
-- Matrix (S = select, I/U/D = insert/update/delete; "—" = no access):
--   table            anon                      authenticated (RLS-scoped)                                 service_role
--   profiles         —                         S own (admin: all) · U own display_name only               all
--   campaigns        S live                    S live/own/assigned/beneficiary/admin · I own draft (any user) ·      all
--                                              U/D own draft|changes_requested (admin: U all)
--   milestones       S readable campaigns      S readable · I/U/D own editable campaign (admin: all)       all
--   reviewers        — (use view)              S own assignment / organizer of campaign / admin · W admin all
--   evidence         — (use view)              S organizer/assigned reviewer/admin (no storage_path) · W admin   all
--   transactions     S readable campaigns      S readable campaigns (no reported_by) · no writes          all
--   audit_events     S readable campaigns      S readable campaigns, admin all (no actor_id) · no writes  all
--   indexer_cursors  —                         —                                                          all

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

alter table public.profiles enable row level security;
alter table public.campaigns enable row level security;
alter table public.milestones enable row level security;
alter table public.reviewers enable row level security;
alter table public.evidence enable row level security;
alter table public.transactions enable row level security;
alter table public.audit_events enable row level security;
alter table public.indexer_cursors enable row level security;

-- Functions: helper predicates are harmless to call; privileged ones are locked down.
revoke execute on function public.bootstrap_admin(text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.sync_organizer_verification() from public, anon, authenticated;
revoke execute on function public.reviewer_not_organizer() from public, anon, authenticated;

-- service_role gets everything (it also has BYPASSRLS on Supabase).
grant all on all tables in schema public to service_role;
grant execute on function public.bootstrap_admin(text) to service_role;

-- ───────────── profiles ─────────────
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ───────────── campaigns ─────────────
grant select on public.campaigns to anon;
grant select, insert, update, delete on public.campaigns to authenticated;

create policy campaigns_select_live on public.campaigns
  for select to anon, authenticated
  using (app_status = 'live');

create policy campaigns_select_member on public.campaigns
  for select to authenticated
  using (
    organizer_id = auth.uid()
    or public.is_campaign_reviewer(id)
    or public.is_campaign_beneficiary(id)
    or public.is_admin()
  );

create policy campaigns_insert_own_draft on public.campaigns
  for insert to authenticated
  with check (organizer_id = auth.uid() and app_status = 'draft');

create policy campaigns_update_own_draft on public.campaigns
  for update to authenticated
  using (organizer_id = auth.uid() and app_status in ('draft', 'changes_requested'))
  with check (organizer_id = auth.uid() and app_status in ('draft', 'changes_requested'));

create policy campaigns_update_admin on public.campaigns
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy campaigns_delete_own_draft on public.campaigns
  for delete to authenticated
  using (organizer_id = auth.uid() and app_status = 'draft');

-- ───────────── milestones ─────────────
grant select on public.milestones to anon;
grant select, insert, update, delete on public.milestones to authenticated;

create policy milestones_select_readable on public.milestones
  for select to anon, authenticated
  using (public.can_read_campaign(campaign_id));

create policy milestones_write_own_editable on public.milestones
  for all to authenticated
  using (public.is_campaign_editable_by_organizer(campaign_id) or public.is_admin())
  with check (public.is_campaign_editable_by_organizer(campaign_id) or public.is_admin());

-- ───────────── reviewers ─────────────
grant select, insert, update, delete on public.reviewers to authenticated;

create policy reviewers_select_related on public.reviewers
  for select to authenticated
  using (reviewer_profile_id = auth.uid() or public.is_campaign_organizer(campaign_id) or public.is_admin());

create policy reviewers_write_admin on public.reviewers
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ───────────── evidence ─────────────
-- storage_path is deliberately NOT granted: object paths are resolved server-side only.
grant select (
  id, campaign_id, milestone_id, position, file_name, mime_type, size_bytes, sha256,
  uploaded_by, submission_status, commit_tx_hash, created_at, updated_at
) on public.evidence to authenticated;

create policy evidence_select_private on public.evidence
  for select to authenticated
  using (public.can_access_evidence(campaign_id));

-- ───────────── transactions ─────────────
grant select (
  id, campaign_id, milestone_position, tx_hash, circuit_name, operation, confirmation_status,
  block_height, source, created_at, finalized_at
) on public.transactions to anon, authenticated;

create policy transactions_select_readable on public.transactions
  for select to anon, authenticated
  using (public.can_read_campaign(campaign_id));

-- ───────────── audit_events ─────────────
grant select (id, campaign_id, event_type, tx_hash, metadata, created_at)
  on public.audit_events to anon, authenticated;

create policy audit_events_select_readable on public.audit_events
  for select to anon, authenticated
  using ((campaign_id is not null and public.can_read_campaign(campaign_id)) or public.is_admin());

-- indexer_cursors: RLS on, no policies, no grants → service role only.

-- ───────────── Public views (run as owner; filter explicitly) ─────────────
-- Reviewer roster: name + slot + whether a key is registered. Profile ids are
-- shown only to the organizer, admins and the reviewer themself.
create view public.reviewer_assignments_public as
select
  r.id,
  r.campaign_id,
  r.slot,
  case
    when public.is_admin() or public.is_campaign_organizer(r.campaign_id) or r.reviewer_profile_id = auth.uid()
      then r.reviewer_profile_id
  end as reviewer_profile_id,
  coalesce(nullif(p.display_name, ''), 'Reviewer ' || (r.slot + 1)) as reviewer_name,
  r.reviewer_commitment,
  r.status
from public.reviewers r
join public.profiles p on p.id = r.reviewer_profile_id
where r.status <> 'removed' and public.can_read_campaign(r.campaign_id);

-- Evidence metadata + hash, never the storage path. File names can carry personal
-- details, so the public sees a neutral name; organizer/reviewers/admins see the real one.
create view public.evidence_public as
select
  e.id,
  e.campaign_id,
  e.milestone_id,
  e.position,
  case
    when public.can_access_evidence(e.campaign_id) then e.file_name
    else 'milestone-' || (e.position + 1) || '-evidence' ||
      case e.mime_type
        when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg'
        when 'image/png' then '.png' else '.webp'
      end
  end as file_name,
  e.mime_type,
  e.size_bytes,
  e.sha256,
  e.uploaded_by,
  e.submission_status,
  e.commit_tx_hash,
  e.created_at
from public.evidence e
where public.can_read_campaign(e.campaign_id);

revoke all on public.reviewer_assignments_public, public.evidence_public from anon, authenticated;
grant select on public.reviewer_assignments_public, public.evidence_public to anon, authenticated, service_role;
