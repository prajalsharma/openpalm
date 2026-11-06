-- OpenPalm — private evidence bucket + storage policies.
-- Objects live at evidence/<campaign_id>/<uuid> (bucket "evidence", object name
-- "<campaign_id>/<uuid>"). The server uploads with the service role after
-- magic-byte + size checks and hands out 5-minute signed URLs; these policies
-- are defense-in-depth for direct Storage API calls with a user JWT.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Campaign id of an evidence object name, or null if the name is malformed.
create function public.evidence_object_campaign(object_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(object_name, '/', 1)::uuid
  end
$$;

-- Organizer may upload only while the campaign is live (evidence follows funding).
create function public.can_upload_evidence_object(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaigns c
    where c.id = public.evidence_object_campaign(object_name)
      and c.organizer_id = auth.uid()
      and c.app_status = 'live'
  )
$$;

create policy evidence_objects_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'evidence'
    and public.evidence_object_campaign(name) is not null
    and public.can_access_evidence(public.evidence_object_campaign(name))
  );

create policy evidence_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'evidence' and public.can_upload_evidence_object(name));

-- No update/delete policies: evidence files are append-only for end users
-- (a new upload supersedes; the old file stays for the audit trail).
