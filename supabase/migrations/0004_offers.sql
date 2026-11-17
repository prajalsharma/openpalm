-- OpenPalm 2.0 — Offer File pledges (docs/ARCHITECTURE_MIGRATION.md, D4/D7/D9).
--
-- Adds the registry-era campaign terms and the shared offer-discovery tables
-- (MIP-0006 shaped). Nothing from 0001–0003 is removed; escrow-era columns
-- stay for the `escrow-v1` tag and are marked legacy in 0005.
--
-- Public-data rule: offers, their inputs (nullifiers), settlements, batches
-- and attestations are chain-public facts and readable by anyone. Writes are
-- service-role only. No column holds a secret (tests/api/rls.test.ts
-- "no secret columns" scans every column name).
--
-- Only core Postgres is used so the migrations also run in PGlite.

-- ───────────── Types ─────────────
create type public.offer_status as enum (
  'RECEIVED', 'DECODING', 'VERIFYING', 'ROOT_PENDING', 'LIVE', 'SETTLEMENT_PENDING',
  'SETTLED', 'CONSUMED', 'EXPIRED', 'INVALID', 'REJECTED'
);
create type public.settlement_batch_status as enum ('PLANNED', 'PROVING', 'SUBMITTED', 'CONFIRMED', 'FAILED', 'ABANDONED');
create type public.asset_kind as enum ('SHIELDED', 'UNSHIELDED');
create type public.input_liveness as enum ('unknown', 'unspent', 'spent');

-- ───────────── campaigns: registry terms ─────────────
alter table public.campaigns
  add column funding_color public.hex32,
  add column allocation_color public.hex32,
  add column allocation_symbol text check (allocation_symbol is null or (char_length(allocation_symbol) between 2 and 16 and allocation_symbol ~ '^[A-Z0-9-]+$')),
  add column price_num public.base_units not null default '1' check (price_num <> '0'),
  add column price_den public.base_units not null default '1' check (price_den <> '0'),
  -- Lock point in funding base units; null → target_amount.
  add column target_funding public.base_units check (target_funding is null or target_funding <> '0'),
  add column min_pledge public.base_units not null default '1' check (min_pledge <> '0'),
  -- null → target.
  add column max_pledge public.base_units check (max_pledge is null or max_pledge <> '0'),
  -- Below this (funding units) only the operator/organizer may settle.
  add column self_serve_threshold public.base_units not null default '0',
  add column registry_address public.hex32,
  add column campaign_registered_tx public.hex32,
  add column registered_at timestamptz;

-- Allocation colour = rawTokenType(campaignDomain(id), registry). One campaign per colour.
create unique index campaigns_allocation_color_key on public.campaigns (allocation_color) where allocation_color is not null;
create index campaigns_registry_idx on public.campaigns (registry_address) where registry_address is not null;

-- `live` now means EITHER a legacy escrow deployment OR a registry registration
-- whose terms were read back from chain.
alter table public.campaigns drop constraint campaigns_live_requires_chain;
alter table public.campaigns add constraint campaigns_live_requires_chain check (
  app_status <> 'live'
  or (
    metadata_hash is not null and organizer_key is not null and admin_key is not null
    and (
      -- legacy escrow-v1
      (contract_address is not null and token_color is not null and review_deadline is not null)
      or
      -- registry (OpenPalm 2.0)
      (registry_address is not null and allocation_color is not null and funding_color is not null and campaign_registered_tx is not null)
    )
  )
);

-- Extend the column guard: registry terms are server-assigned for end users
-- and immutable once the campaign is registered on chain.
create or replace function public.guard_campaigns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.organizer_verification := public.profile_verification(new.organizer_id);
    if public.is_privileged_role() then
      return new;
    end if;
    if new.organizer_id is distinct from auth.uid() then
      raise exception 'organizer_id must be the current user' using errcode = '42501';
    end if;
    if new.app_status <> 'draft' or new.contract_address is not null or new.deploy_tx_hash is not null
       or new.metadata_hash is not null or new.organizer_key is not null or new.admin_key is not null
       or new.admin_profile_id is not null or new.token_color is not null or new.review_deadline is not null or new.featured
       or new.live_at is not null or new.submitted_at is not null or new.reviewed_at is not null
       or new.funding_color is not null or new.allocation_color is not null or new.registry_address is not null
       or new.campaign_registered_tx is not null or new.registered_at is not null then
      raise exception 'workflow columns are server-assigned' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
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
  -- Registered on the registry: the committed terms are immutable for everyone.
  if old.app_status in ('live', 'suspended') and old.registry_address is not null then
    if new.chain_campaign_id <> old.chain_campaign_id
       or new.registry_address is distinct from old.registry_address
       or new.campaign_registered_tx is distinct from old.campaign_registered_tx
       or new.allocation_color is distinct from old.allocation_color
       or new.funding_color is distinct from old.funding_color
       or new.metadata_hash is distinct from old.metadata_hash
       or new.organizer_key is distinct from old.organizer_key
       or new.admin_key is distinct from old.admin_key
       or new.price_num <> old.price_num
       or new.price_den <> old.price_den
       or new.target_amount <> old.target_amount
       or new.target_funding is distinct from old.target_funding
       or new.min_pledge <> old.min_pledge
       or new.max_pledge is distinct from old.max_pledge
       or new.self_serve_threshold <> old.self_serve_threshold
       or new.deadline <> old.deadline then
      raise exception 'on-chain terms of a registered campaign are immutable' using errcode = '42501';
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
     or new.created_at <> old.created_at
     or new.funding_color is distinct from old.funding_color
     or new.allocation_color is distinct from old.allocation_color
     or new.registry_address is distinct from old.registry_address
     or new.campaign_registered_tx is distinct from old.campaign_registered_tx
     or new.registered_at is distinct from old.registered_at then
    raise exception 'workflow columns are server-assigned' using errcode = '42501';
  end if;
  return new;
end $$;

-- ───────────── offers (MIP-0006 discovery rows) ─────────────
-- One row per content address. offer_id = sha256(raw transaction bytes) — never
-- of the bech32 string. gives/wants are DERIVED from the transaction's deltas;
-- maker-supplied metadata is never stored as truth. campaign_id is derived
-- only from wants[].token == a registered campaign's allocation_color.
create table public.offers (
  offer_id public.hex32 primary key,
  campaign_id uuid references public.campaigns (id) on delete set null,
  canonical_tx_sha256 public.hex32 not null,
  raw_bytes bytea not null,
  offer_bech32 text not null check (offer_bech32 ~ '^swapoffer1[02-9ac-hj-np-z]+$'),
  network text not null check (network in ('undeployed', 'preview', 'preprod')),
  gives jsonb not null default '[]'::jsonb check (jsonb_typeof(gives) = 'array'),
  wants jsonb not null default '[]'::jsonb check (jsonb_typeof(wants) = 'array'),
  size_bytes integer not null check (size_bytes between 1 and 1048576),
  namespace text not null default 'mn-swap-v1' check (namespace = 'mn-swap-v1'),
  -- Data-availability reference (e.g. celestia:<height>/<commitment>) when OFFER_DA is on.
  da_ref text check (da_ref is null or char_length(da_ref) <= 400),
  status public.offer_status not null default 'RECEIVED',
  status_reason text check (status_reason is null or char_length(status_reason) <= 400),
  -- Format-level evidence: the bytes deserialize with the 'proof' marker (not 'pre-proof').
  proof_present boolean not null default false,
  -- Merkle root cited by the first shielded input (canonical hex), if extractable.
  root_hex text check (root_hex is null or root_hex ~ '^[0-9a-f]{2,80}$'),
  -- Earliest intent TTL carried by the transaction, if any.
  intent_ttl timestamptz,
  first_seen_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  checked_at_block bigint check (checked_at_block is null or checked_at_block >= 0),
  expires_at timestamptz,
  -- Set ONLY from a CONFIRMED settlement batch (tx seen on the indexer).
  settled_tx_hash public.hex32,
  settlement_batch_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_id_is_sha256 check (canonical_tx_sha256 = offer_id),
  constraint offers_live_needs_evidence check (
    status not in ('LIVE', 'SETTLEMENT_PENDING', 'SETTLED') or (campaign_id is not null and proof_present)
  ),
  constraint offers_settled_needs_tx check (status <> 'SETTLED' or (settled_tx_hash is not null and settlement_batch_id is not null))
);
create index offers_campaign_status_idx on public.offers (campaign_id, status);
create index offers_status_idx on public.offers (status);
create index offers_first_seen_idx on public.offers (first_seen_at desc, offer_id);
create index offers_settlement_batch_idx on public.offers (settlement_batch_id) where settlement_batch_id is not null;
create trigger offers_updated_at before update on public.offers
  for each row execute function public.set_updated_at();

-- ───────────── offer_inputs (backing coins by nullifier) ─────────────
create table public.offer_inputs (
  offer_id public.hex32 not null references public.offers (offer_id) on delete cascade,
  nullifier public.hex32 not null,
  input_type public.asset_kind not null default 'SHIELDED',
  root_hex text check (root_hex is null or root_hex ~ '^[0-9a-f]{2,80}$'),
  liveness_status public.input_liveness not null default 'unknown',
  spent_tx_hash public.hex32,
  checked_at_block bigint check (checked_at_block is null or checked_at_block >= 0),
  checked_at timestamptz,
  primary key (offer_id, nullifier),
  constraint offer_inputs_spent_has_tx check (liveness_status <> 'spent' or spent_tx_hash is not null)
);
create index offer_inputs_nullifier_idx on public.offer_inputs (nullifier);

-- ───────────── settlement_batches ─────────────
create table public.settlement_batches (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  batch_number integer not null check (batch_number >= 1),
  offer_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(offer_ids) = 'array'),
  total_funding public.base_units not null,
  total_allocation public.base_units not null,
  status public.settlement_batch_status not null default 'PLANNED',
  tx_hash public.hex32,
  block_height bigint check (block_height is null or block_height >= 0),
  error text check (error is null or char_length(error) <= 1000),
  -- Not granted to anon/authenticated.
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlement_batches_campaign_number_key unique (campaign_id, batch_number),
  constraint settlement_batches_confirmed_has_tx check (status <> 'CONFIRMED' or (tx_hash is not null and block_height is not null)),
  constraint settlement_batches_submitted_has_tx check (status not in ('SUBMITTED', 'CONFIRMED') or tx_hash is not null)
);
create index settlement_batches_campaign_idx on public.settlement_batches (campaign_id, batch_number);
create index settlement_batches_open_idx on public.settlement_batches (status) where status in ('PLANNED', 'PROVING', 'SUBMITTED');
create trigger settlement_batches_updated_at before update on public.settlement_batches
  for each row execute function public.set_updated_at();

alter table public.offers
  add constraint offers_settlement_batch_fk foreign key (settlement_batch_id) references public.settlement_batches (id) on delete set null;

-- ───────────── settlements: an offer settles at most once ─────────────
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.settlement_batches (id) on delete cascade,
  offer_id public.hex32 not null references public.offers (offer_id) on delete cascade,
  funding_amount public.base_units not null,
  allocation_amount public.base_units not null,
  created_at timestamptz not null default now(),
  constraint settlements_offer_key unique (offer_id)
);
create index settlements_batch_idx on public.settlements (batch_id);

-- ───────────── attestations (2-of-3 reviewer votes, accountability only) ─────────────
create table public.attestations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  subject text not null check (subject in ('publication', 'milestone')),
  milestone_index smallint check (milestone_index is null or milestone_index between 0 and 2),
  round integer not null default 0 check (round >= 0),
  slot smallint not null check (slot between 0 and 2),
  approve boolean not null,
  tx_hash public.hex32 not null unique,
  block_height bigint check (block_height is null or block_height >= 0),
  created_at timestamptz not null default now(),
  constraint attestations_subject_index check (
    (subject = 'publication' and milestone_index is null) or (subject = 'milestone' and milestone_index is not null)
  )
);
create index attestations_campaign_idx on public.attestations (campaign_id, subject, milestone_index, round);

-- ───────────── chain mirrors for liveness (service role only) ─────────────
-- Every shielded nullifier observed on chain (zswapInput ledger events). A
-- spend never becomes un-spent, so rows are permanent.
create table public.spent_nullifiers (
  nullifier public.hex32 primary key,
  tx_hash public.hex32,
  block_height bigint check (block_height is null or block_height >= 0),
  event_id bigint,
  seen_at timestamptz not null default now()
);
-- Zswap Merkle roots seen in finalized transactions, with the last block time
-- in which they were current. Root recency = last_seen_at + root window.
create table public.known_roots (
  root_hex text primary key check (root_hex ~ '^[0-9a-f]{2,80}$'),
  first_seen_block bigint not null check (first_seen_block >= 0),
  last_seen_block bigint not null check (last_seen_block >= 0),
  last_seen_at timestamptz not null
);
create index known_roots_last_seen_idx on public.known_roots (last_seen_at);
-- Named cursors of the offer monitor (zswap event id, block height, …).
create table public.offer_indexer_cursors (
  name text primary key check (name ~ '^[a-z][a-z0-9_]{1,63}$'),
  position bigint not null default 0 check (position >= 0),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  updated_at timestamptz not null default now()
);

-- ───────────── Grants + RLS ─────────────
-- Supabase default privileges grant ALL to anon/authenticated on new tables; revoke first.
revoke all on public.offers, public.offer_inputs, public.settlement_batches, public.settlements, public.attestations,
  public.spent_nullifiers, public.known_roots, public.offer_indexer_cursors from anon, authenticated;
grant all on public.offers, public.offer_inputs, public.settlement_batches, public.settlements, public.attestations,
  public.spent_nullifiers, public.known_roots, public.offer_indexer_cursors to service_role;

alter table public.offers enable row level security;
alter table public.offer_inputs enable row level security;
alter table public.settlement_batches enable row level security;
alter table public.settlements enable row level security;
alter table public.attestations enable row level security;
alter table public.spent_nullifiers enable row level security;
alter table public.known_roots enable row level security;
alter table public.offer_indexer_cursors enable row level security;

-- Public data: readable by anyone. raw_bytes is served through the API only
-- (offer_bech32 carries the same bytes) to keep direct PostgREST reads small.
grant select (
  offer_id, campaign_id, canonical_tx_sha256, offer_bech32, network, gives, wants, size_bytes, namespace, da_ref,
  status, status_reason, proof_present, root_hex, intent_ttl, first_seen_at, last_verified_at, checked_at_block,
  expires_at, settled_tx_hash, settlement_batch_id, created_at, updated_at
) on public.offers to anon, authenticated;
grant select on public.offer_inputs to anon, authenticated;
grant select (
  id, campaign_id, batch_number, offer_ids, total_funding, total_allocation, status, tx_hash, block_height, error, created_at, updated_at
) on public.settlement_batches to anon, authenticated;
grant select on public.settlements to anon, authenticated;
grant select on public.attestations to anon, authenticated;

create policy offers_select_public on public.offers for select to anon, authenticated using (true);
create policy offer_inputs_select_public on public.offer_inputs for select to anon, authenticated using (true);
create policy settlement_batches_select_public on public.settlement_batches for select to anon, authenticated using (true);
create policy settlements_select_public on public.settlements for select to anon, authenticated using (true);
create policy attestations_select_public on public.attestations for select to anon, authenticated using (true);
-- spent_nullifiers / known_roots / offer_indexer_cursors: RLS on, no policies, no grants → service role only.
-- No insert/update/delete policies anywhere: writes are service-role only.
