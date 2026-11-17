-- OpenPalm 2.0 — fee-sponsored attestation relay log (POST /api/relay/attest).
--
-- One row per distinct payload (sha256 of the serialized transaction) so a
-- replayed payload is never paid for twice. Holds no secrets: the payload is
-- a proven public transaction and is NOT stored, only its hash. Service role
-- only (no grants to anon/authenticated); outcomes are mirrored into
-- audit_events for the campaign activity feed.
create type public.relay_status as enum ('accepted', 'submitted', 'rejected', 'failed');

create table public.relay_submissions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.campaigns (id) on delete set null,
  payload_sha256 public.hex32 not null unique,
  entry_points text[] not null default '{}' check (entry_points <@ array['attest', 'submitEvidence']::text[]),
  size_bytes integer not null check (size_bytes between 1 and 1048576),
  status public.relay_status not null default 'accepted',
  reject_code text check (reject_code is null or char_length(reject_code) <= 40),
  tx_hash public.hex32,
  error text check (error is null or char_length(error) <= 500),
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint relay_submitted_has_tx check (status <> 'submitted' or tx_hash is not null)
);
create index relay_submissions_campaign_idx on public.relay_submissions (campaign_id, created_at desc);
create trigger relay_submissions_updated_at before update on public.relay_submissions
  for each row execute function public.set_updated_at();

revoke all on public.relay_submissions from anon, authenticated;
grant all on public.relay_submissions to service_role;
alter table public.relay_submissions enable row level security;
-- RLS on, no policies, no grants → service role only.
