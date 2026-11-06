-- OpenPalm — schema (types, tables, helper functions, triggers).
-- RLS + grants: 0002_rls.sql. Storage bucket + policies: 0003_storage.sql.
--
-- The blockchain is authoritative for escrow, votes, releases and refunds.
-- This database holds app metadata, private evidence files and off-chain
-- workflow only. It NEVER stores wallet seeds, private keys, role secrets,
-- refund secrets or Midnight private state: only public role keys
-- (roleKey commitments) and public tx hashes.
--
-- Only core Postgres functions are used (gen_random_uuid, sha256) so the
-- migrations also run in PGlite for tests (tests/api/harness.ts).

-- ───────────── Types ─────────────
create type public.user_role as enum ('contributor', 'organizer', 'reviewer', 'admin');
create type public.verification_status as enum ('unverified', 'pending', 'verified', 'rejected');
create type public.campaign_category as enum ('medical', 'emergency', 'community', 'humanitarian');
create type public.campaign_app_status as enum (
  'draft', 'submitted', 'changes_requested', 'approved', 'ready_to_deploy', 'live', 'rejected', 'suspended'
);
create type public.confirmation_status as enum ('pending', 'finalized', 'failed');
create type public.evidence_submission_status as enum ('uploaded', 'committed_on_chain', 'superseded');
create type public.reviewer_status as enum ('invited', 'key_registered', 'removed');
create type public.tx_source as enum ('client', 'indexer');

-- 32 bytes, lowercase hex, no 0x (campaign ids, role keys, sha256, tx hashes, contract addresses).
create domain public.hex32 as text check (value ~ '^[0-9a-f]{64}$');
-- Token base units as a decimal string (Uint<128> fits in 39 digits). Text keeps bigint precision through JSON.
create domain public.base_units as text check (value ~ '^(0|[1-9][0-9]{0,38})$');

-- ───────────── Generic trigger: updated_at ─────────────
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- True when the current database role is NOT an end-user role
-- (i.e. service_role / postgres / migrations). Triggers use it to let the
-- server's service-role client perform workflow transitions.
create function public.is_privileged_role() returns boolean
language sql stable set search_path = '' as $$
  select current_user not in ('anon', 'authenticated')
$$;

-- ───────────── profiles ─────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text check (email is null or char_length(email) <= 320),
  display_name text not null default '' check (char_length(display_name) <= 80),
  role public.user_role not null default 'contributor',
  verification_status public.verification_status not null default 'unverified',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ───────────── Helper predicates (SECURITY DEFINER: bypass RLS, no recursion) ─────────────
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
$$;

create function public.has_role(r public.user_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = r)
$$;

create function public.profile_verification(pid uuid) returns public.verification_status
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.verification_status from public.profiles p where p.id = pid), 'unverified'::public.verification_status)
$$;

-- ───────────── campaigns ─────────────
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (char_length(slug) between 3 and 96 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(title) between 3 and 120),
  category public.campaign_category not null,
  summary text not null default '' check (char_length(summary) <= 600),
  description text not null default '' check (char_length(description) <= 20000),
  problem_statement text not null default '' check (char_length(problem_statement) <= 5000),
  cover_image_url text check (cover_image_url is null or (cover_image_url ~ '^https://' and char_length(cover_image_url) <= 2048)),
  organizer_id uuid not null references public.profiles (id) on delete restrict,
  organizer_name text not null check (char_length(organizer_name) between 1 and 120),
  organizer_bio text not null default '' check (char_length(organizer_bio) <= 2000),
  -- Denormalized from profiles.verification_status (kept in sync by trigger) so anon can read it.
  organizer_verification public.verification_status not null default 'unverified',
  target_amount public.base_units not null check (target_amount <> '0'),
  token_color public.hex32,
  deadline timestamptz not null,
  -- After it, anyone may expire the campaign on chain. Server-assigned: deadline + REVIEW_WINDOW_DAYS (default 90).
  review_deadline timestamptz check (review_deadline is null or review_deadline > deadline),
  chain_campaign_id public.hex32 not null unique,
  contract_address public.hex32 unique,
  deploy_tx_hash public.hex32,
  metadata_hash public.hex32,
  app_status public.campaign_app_status not null default 'draft',
  network text not null default 'undeployed' check (network in ('undeployed', 'preview', 'preprod')),
  budget jsonb not null default '[]'::jsonb check (jsonb_typeof(budget) = 'array'),
  faq jsonb not null default '[]'::jsonb check (jsonb_typeof(faq) = 'array'),
  organizer_key public.hex32,
  admin_key public.hex32,
  -- The admin who approved the campaign; registers the admin key and deploys.
  admin_profile_id uuid references public.profiles (id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  suspended_reason text check (suspended_reason is null or char_length(suspended_reason) <= 2000),
  featured boolean not null default false,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  live_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaigns_live_requires_chain check (
    app_status <> 'live'
    or (contract_address is not null and metadata_hash is not null and organizer_key is not null and admin_key is not null
        and token_color is not null and review_deadline is not null)
  )
);
create index campaigns_status_idx on public.campaigns (app_status);
create index campaigns_organizer_idx on public.campaigns (organizer_id);
create index campaigns_deadline_idx on public.campaigns (deadline);
create trigger campaigns_updated_at before update on public.campaigns
  for each row execute function public.set_updated_at();

-- ───────────── milestones ─────────────
create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  position smallint not null check (position between 0 and 2),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 5000),
  allocated_amount public.base_units not null check (allocated_amount <> '0'),
  beneficiary_label text not null default '' check (char_length(beneficiary_label) <= 120),
  beneficiary_profile_id uuid references public.profiles (id) on delete set null,
  beneficiary_key public.hex32,
  evidence_requirements text[] not null default '{}' check (cardinality(evidence_requirements) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milestones_campaign_position_key unique (campaign_id, position),
  -- Target of evidence's composite FK: evidence (milestone, campaign, position) must agree.
  constraint milestones_id_campaign_position_key unique (id, campaign_id, position)
);
create index milestones_beneficiary_idx on public.milestones (beneficiary_profile_id);
create trigger milestones_updated_at before update on public.milestones
  for each row execute function public.set_updated_at();

-- ───────────── reviewers ─────────────
create table public.reviewers (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  slot smallint not null check (slot between 0 and 2),
  reviewer_profile_id uuid not null references public.profiles (id) on delete restrict,
  reviewer_commitment public.hex32,
  status public.reviewer_status not null default 'invited',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviewers_key_status check (status <> 'key_registered' or reviewer_commitment is not null)
);
-- One active reviewer per slot, and a person holds at most one active slot per campaign.
create unique index reviewers_campaign_slot_active on public.reviewers (campaign_id, slot) where status <> 'removed';
create unique index reviewers_campaign_profile_active on public.reviewers (campaign_id, reviewer_profile_id) where status <> 'removed';
create index reviewers_profile_idx on public.reviewers (reviewer_profile_id);
create trigger reviewers_updated_at before update on public.reviewers
  for each row execute function public.set_updated_at();

-- ───────────── evidence ─────────────
create table public.evidence (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  milestone_id uuid not null,
  position smallint not null check (position between 0 and 2),
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  sha256 public.hex32 not null,
  -- Object name inside the private `evidence` bucket: <campaign_id>/<uuid>. Never granted to anon/authenticated.
  storage_path text not null unique,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  submission_status public.evidence_submission_status not null default 'uploaded',
  commit_tx_hash public.hex32,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint evidence_milestone_fk foreign key (milestone_id, campaign_id, position)
    references public.milestones (id, campaign_id, position) on delete cascade,
  constraint evidence_storage_path_format check (
    storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and split_part(storage_path, '/', 1) = campaign_id::text
  ),
  constraint evidence_committed_has_tx check (submission_status <> 'committed_on_chain' or commit_tx_hash is not null)
);
create index evidence_campaign_idx on public.evidence (campaign_id, position);
create trigger evidence_updated_at before update on public.evidence
  for each row execute function public.set_updated_at();

-- ───────────── transactions ─────────────
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  milestone_position smallint check (milestone_position between 0 and 2),
  tx_hash public.hex32 not null,
  circuit_name text not null check (circuit_name in (
    'deploy', 'mint', 'submitContribution', 'finalizeFunding', 'submitMilestoneEvidence', 'approveMilestone',
    'rejectMilestone', 'claimMilestoneCoin', 'refundContribution', 'completeCampaign', 'cancelCampaign', 'expireCampaign'
  )),
  operation text not null default '' check (char_length(operation) <= 80),
  confirmation_status public.confirmation_status not null default 'pending',
  block_height bigint check (block_height is null or block_height >= 0),
  source public.tx_source not null default 'client',
  -- Who reported it (null for anon or indexer). Not granted to anon/authenticated.
  reported_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  constraint transactions_tx_circuit_key unique (tx_hash, circuit_name),
  -- A row is finalized/failed only on indexer evidence; client reports are always pending.
  constraint transactions_final_needs_indexer check (confirmation_status = 'pending' or source = 'indexer'),
  constraint transactions_finalized_has_block check (confirmation_status <> 'finalized' or block_height is not null)
);
create index transactions_campaign_idx on public.transactions (campaign_id, created_at desc);
create index transactions_pending_idx on public.transactions (confirmation_status) where confirmation_status = 'pending';

-- ───────────── audit_events ─────────────
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.campaigns (id) on delete cascade,
  event_type text not null check (event_type ~ '^[a-z][a-zA-Z0-9_.]{1,63}$'),
  tx_hash public.hex32,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  -- Not granted to anon/authenticated.
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Chain-derived events are idempotent per (campaign, type, tx). NULLs are distinct in a
  -- unique constraint, so rows without tx_hash never conflict — equivalent to a partial
  -- index "where tx_hash is not null", but usable by PostgREST upsert (ON CONFLICT).
  constraint audit_events_campaign_type_tx_key unique (campaign_id, event_type, tx_hash)
);
create index audit_events_campaign_idx on public.audit_events (campaign_id, created_at desc);

-- ───────────── indexer cursor (service role only) ─────────────
create table public.indexer_cursors (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  contract_address public.hex32 not null,
  last_block_height bigint not null default 0 check (last_block_height >= 0),
  last_tx_hash public.hex32,
  updated_at timestamptz not null default now()
);

-- ───────────── More helper predicates ─────────────
create function public.is_campaign_organizer(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.campaigns c where c.id = cid and c.organizer_id = auth.uid())
$$;

create function public.is_campaign_reviewer(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.reviewers r
    where r.campaign_id = cid and r.reviewer_profile_id = auth.uid() and r.status <> 'removed'
  )
$$;

create function public.is_campaign_beneficiary(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.milestones m where m.campaign_id = cid and m.beneficiary_profile_id = auth.uid())
$$;

-- Organizer may edit content only while the campaign is a draft or has changes requested.
create function public.is_campaign_editable_by_organizer(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaigns c
    where c.id = cid and c.organizer_id = auth.uid() and c.app_status in ('draft', 'changes_requested')
  )
$$;

create function public.can_read_campaign(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.campaigns c where c.id = cid and c.app_status = 'live')
      or public.is_campaign_organizer(cid)
      or public.is_campaign_reviewer(cid)
      or public.is_campaign_beneficiary(cid)
      or public.is_admin()
$$;

-- Private evidence (files, storage paths): organizer, assigned reviewers, admins.
create function public.can_access_evidence(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or public.is_campaign_organizer(cid) or public.is_campaign_reviewer(cid)
$$;

-- ───────────── Triggers: auth.users → profiles ─────────────
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1),
      ''
    ), 80)
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Triggers: column guards for end-user roles ─────────────
-- RLS decides WHICH rows a user may write; these decide WHICH columns.
-- Workflow columns change only through the server (service role) after
-- explicit checks, or by an admin.

create function public.guard_profiles() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged_role() or public.is_admin() then
    return new;
  end if;
  if new.id <> old.id or new.role <> old.role or new.verification_status <> old.verification_status
     or new.email is distinct from old.email or new.created_at <> old.created_at then
    raise exception 'only display_name can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profiles();

create function public.sync_organizer_verification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.verification_status is distinct from old.verification_status then
    update public.campaigns set organizer_verification = new.verification_status where organizer_id = new.id;
  end if;
  return new;
end $$;
create trigger profiles_sync_verification after update on public.profiles
  for each row execute function public.sync_organizer_verification();

create function public.guard_campaigns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.organizer_verification := public.profile_verification(new.organizer_id);
    if public.is_privileged_role() then
      return new;
    end if;
    -- End users always start a clean draft; everything chain-related is server-assigned.
    if new.organizer_id is distinct from auth.uid() then
      raise exception 'organizer_id must be the current user' using errcode = '42501';
    end if;
    if new.app_status <> 'draft' or new.contract_address is not null or new.deploy_tx_hash is not null
       or new.metadata_hash is not null or new.organizer_key is not null or new.admin_key is not null
       or new.admin_profile_id is not null or new.token_color is not null or new.review_deadline is not null or new.featured
       or new.live_at is not null or new.submitted_at is not null or new.reviewed_at is not null then
      raise exception 'workflow columns are server-assigned' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  -- Once live, the committed on-chain parameters are immutable for everyone.
  if old.app_status in ('live', 'suspended') and old.contract_address is not null then
    if new.chain_campaign_id <> old.chain_campaign_id
       or new.contract_address is distinct from old.contract_address
       or new.metadata_hash is distinct from old.metadata_hash
       or new.organizer_key is distinct from old.organizer_key
       or new.admin_key is distinct from old.admin_key
       or new.target_amount <> old.target_amount
       or new.deadline <> old.deadline
       or new.token_color is distinct from old.token_color
       or new.review_deadline is distinct from old.review_deadline then
      raise exception 'on-chain parameters of a deployed campaign are immutable' using errcode = '42501';
    end if;
  end if;
  if new.chain_campaign_id <> old.chain_campaign_id and old.app_status not in ('draft', 'changes_requested') then
    raise exception 'chain_campaign_id is fixed after submission' using errcode = '42501';
  end if;

  if public.is_privileged_role() or public.is_admin() then
    return new;
  end if;
  if new.organizer_id <> old.organizer_id
     or new.chain_campaign_id <> old.chain_campaign_id
     or new.app_status <> old.app_status
     or new.contract_address is distinct from old.contract_address
     or new.deploy_tx_hash is distinct from old.deploy_tx_hash
     or new.metadata_hash is distinct from old.metadata_hash
     or new.organizer_key is distinct from old.organizer_key
     or new.admin_key is distinct from old.admin_key
     or new.admin_profile_id is distinct from old.admin_profile_id
     or new.token_color is distinct from old.token_color
     or new.review_deadline is distinct from old.review_deadline
     or new.network <> old.network
     or new.organizer_verification <> old.organizer_verification
     or new.review_note is distinct from old.review_note
     or new.suspended_reason is distinct from old.suspended_reason
     or new.featured <> old.featured
     or new.submitted_at is distinct from old.submitted_at
     or new.reviewed_at is distinct from old.reviewed_at
     or new.live_at is distinct from old.live_at
     or new.created_at <> old.created_at then
    raise exception 'workflow columns are server-assigned' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger campaigns_guard before insert or update on public.campaigns
  for each row execute function public.guard_campaigns();

create function public.guard_milestones() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged_role() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.beneficiary_profile_id is not null or new.beneficiary_key is not null then
      raise exception 'beneficiary assignment is server-managed' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.campaign_id <> old.campaign_id
     or new.beneficiary_profile_id is distinct from old.beneficiary_profile_id
     or new.beneficiary_key is distinct from old.beneficiary_key then
    raise exception 'beneficiary assignment is server-managed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger milestones_guard before insert or update on public.milestones
  for each row execute function public.guard_milestones();

-- A reviewer can never be the campaign's organizer (applies to everyone, incl. service role).
create function public.reviewer_not_organizer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.organizer_id = new.reviewer_profile_id) then
    raise exception 'a campaign organizer cannot review their own campaign' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger reviewers_not_organizer before insert or update on public.reviewers
  for each row execute function public.reviewer_not_organizer();

-- ───────────── Admin bootstrap ─────────────
-- Run once from the Supabase SQL editor (as postgres) after the first sign-up:
--   select public.bootstrap_admin('you@example.org');
-- Or set ADMIN_EMAILS=you@example.org on the server: a confirmed-email user in
-- that list is promoted on their next authenticated request (src/server/auth.ts).
create function public.bootstrap_admin(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  select u.id into uid from auth.users u where lower(u.email) = lower(trim(p_email));
  if uid is null then
    raise exception 'no auth user with that email; sign up first';
  end if;
  update public.profiles set role = 'admin', verification_status = 'verified' where id = uid;
  insert into public.audit_events (campaign_id, event_type, metadata, actor_id)
  values (null, 'profile.admin_bootstrap', jsonb_build_object('source', 'sql'), uid);
  return uid;
end $$;
