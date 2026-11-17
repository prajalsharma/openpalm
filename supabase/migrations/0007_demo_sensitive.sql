-- OpenPalm 2.0 — demo labelling, sensitive beneficiaries, sources.
--
-- is_demo               server-assigned flag: the campaign is a test-network
--                       demonstration, not a real appeal. The UI must label it.
-- sensitive_beneficiary when true, evidence (files + real file names) and the
--                       milestone beneficiary details are readable only by the
--                       campaign's assigned reviewers and admins. The public
--                       still sees attestations and each file's SHA-256.
--                       Organisers can switch it ON at any time but only an
--                       admin can switch it OFF once the campaign is submitted.
-- source_urls           https links backing the campaign's factual claims.

alter table public.campaigns
  add column is_demo boolean not null default false,
  add column sensitive_beneficiary boolean not null default false,
  add column source_urls text[] not null default '{}';

-- Every source must be an https URL (checked per element).
create function public.all_https(urls text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(u ~ '^https://[^\s]{4,2040}$'), true) from unnest(urls) as u
$$;
alter table public.campaigns add constraint campaigns_source_urls_check
  check (cardinality(source_urls) <= 10 and public.all_https(source_urls));

create index campaigns_is_demo_idx on public.campaigns (is_demo) where is_demo;

-- Column guard for the new flags (runs alongside guard_campaigns).
create function public.guard_campaign_flags() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged_role() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.is_demo then
      raise exception 'is_demo is server-assigned' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.is_demo is distinct from old.is_demo and not public.is_admin() then
    raise exception 'is_demo is server-assigned' using errcode = '42501';
  end if;
  -- Turning protection OFF after submission would expose details reviewers were promised stay private.
  if old.sensitive_beneficiary and not new.sensitive_beneficiary
     and old.app_status not in ('draft', 'changes_requested') and not public.is_admin() then
    raise exception 'only an admin can lift beneficiary protection after submission' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger campaigns_guard_flags before insert or update on public.campaigns
  for each row execute function public.guard_campaign_flags();

create function public.is_sensitive_campaign(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.sensitive_beneficiary from public.campaigns c where c.id = cid), false)
$$;

-- Evidence: organiser loses read access on sensitive campaigns (reviewers + admins only).
-- Used by the evidence select policy, evidence_public (real file names) and storage reads.
create or replace function public.can_access_evidence(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or public.is_campaign_reviewer(cid)
      or (public.is_campaign_organizer(cid) and not public.is_sensitive_campaign(cid))
$$;

-- Beneficiary details: may the caller see milestone beneficiary label / profile?
create function public.can_see_beneficiary(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_sensitive_campaign(cid)
      or public.is_admin()
      or public.is_campaign_reviewer(cid)
$$;

-- Milestones: the base table no longer exposes beneficiary label / profile to
-- end users; reads go through milestones_public, which masks them on
-- sensitive campaigns. Everything else on milestones is unchanged.
revoke select on public.milestones from anon, authenticated;
grant select (
  id, campaign_id, position, title, description, allocated_amount, beneficiary_key, evidence_requirements, created_at, updated_at
) on public.milestones to anon, authenticated;

create view public.milestones_public as
select
  m.id,
  m.campaign_id,
  m.position,
  m.title,
  m.description,
  m.allocated_amount,
  case when public.can_see_beneficiary(m.campaign_id) then m.beneficiary_label else 'Withheld to protect the recipient' end as beneficiary_label,
  case when public.can_see_beneficiary(m.campaign_id) then m.beneficiary_profile_id end as beneficiary_profile_id,
  m.beneficiary_key,
  m.evidence_requirements,
  m.created_at
from public.milestones m
where public.can_read_campaign(m.campaign_id);

revoke all on public.milestones_public from anon, authenticated;
grant select on public.milestones_public to anon, authenticated, service_role;

comment on column public.campaigns.is_demo is '2.0: test-network demonstration, not a real appeal (server-assigned; UI must label it).';
comment on column public.campaigns.sensitive_beneficiary is '2.0: evidence + beneficiary details visible to assigned reviewers and admins only.';
comment on column public.campaigns.source_urls is '2.0: https sources for the campaign''s factual claims.';
