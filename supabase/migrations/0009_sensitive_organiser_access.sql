-- Product correction to 0007: on sensitive_beneficiary campaigns the ORGANISER
-- keeps read access to their own campaign's evidence and beneficiary details
-- (the shelter or clinic is the organiser and already knows the recipient).
-- Public, non-assigned users and other organisers stay locked out as before.

-- Evidence rows, evidence_public real file names and storage reads: back to
-- organiser + assigned reviewers + admins (the 0001 rule), sensitive or not.
create or replace function public.can_access_evidence(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.is_campaign_organizer(cid) or public.is_campaign_reviewer(cid)
$$;

-- Milestone beneficiary details (milestones_public): organiser added.
create or replace function public.can_see_beneficiary(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_sensitive_campaign(cid)
      or public.is_admin()
      or public.is_campaign_organizer(cid)
      or public.is_campaign_reviewer(cid)
$$;

comment on column public.campaigns.sensitive_beneficiary is '2.0: evidence + beneficiary details visible to the campaign organiser, its assigned reviewers and admins only.';
