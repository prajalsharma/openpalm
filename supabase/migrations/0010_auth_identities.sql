-- OpenPalm — sign-in identities and wallet sign-in nonces.
--
-- The Supabase project is shared with another app, so every object here is
-- prefixed `openpalm_`. Nothing outside this file is altered.
--
--   openpalm_identities     one row per linked sign-in method that is not the
--                           auth email (Midnight wallet, Privy). unique(provider, subject):
--                           one wallet / one Privy account → one profile.
--   openpalm_wallet_nonces  single-use, 5-minute nonces for "Sign in with Midnight".
--
-- Givers never sign in, so no giver identity ever lands here. A Midnight
-- identity stores the unshielded address only, because organisers and
-- reviewers are public by design (D13).
--
-- Access matrix (S/I/U/D):
--   table                    anon   authenticated            service_role
--   openpalm_identities      —      S own rows               all
--   openpalm_wallet_nonces   —      —                        all (and the consume function)

create table public.openpalm_identities (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('midnight', 'privy')),
  subject text not null check (char_length(subject) between 1 and 200),
  -- Display only: a truncated address, "Google · name@example.org", "X · @handle".
  label text not null default '' check (char_length(label) <= 200),
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  constraint openpalm_identities_provider_subject_key unique (provider, subject)
);
create index openpalm_identities_profile_idx on public.openpalm_identities (profile_id);

create table public.openpalm_wallet_nonces (
  nonce text primary key check (nonce ~ '^[A-Za-z0-9]{16,64}$'),
  address text not null check (char_length(address) between 10 and 200),
  network text not null check (char_length(network) between 1 and 32),
  created_at timestamptz not null default now(),
  -- Set by the database clock, not the app server's.
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz,
  constraint openpalm_wallet_nonces_expiry check (expires_at > created_at and expires_at <= created_at + interval '10 minutes')
);
create index openpalm_wallet_nonces_expires_idx on public.openpalm_wallet_nonces (expires_at);

-- Consume a nonce atomically: true only for the first call on an unused,
-- unexpired nonce bound to this address and network. A single UPDATE, so two
-- concurrent verifies cannot both succeed.
create function public.openpalm_consume_wallet_nonce(p_nonce text, p_address text, p_network text) returns boolean
language sql volatile security definer set search_path = '' as $$
  with hit as (
    update public.openpalm_wallet_nonces
       set used_at = now()
     where nonce = p_nonce
       and address = p_address
       and network = p_network
       and used_at is null
       and expires_at > now()
    returning 1
  )
  select exists (select 1 from hit)
$$;

-- Housekeeping: delete nonces that expired more than a day ago.
create function public.openpalm_purge_wallet_nonces() returns integer
language sql volatile security definer set search_path = '' as $$
  with gone as (
    delete from public.openpalm_wallet_nonces where expires_at < now() - interval '1 day' returning 1
  )
  select count(*)::integer from gone
$$;

-- ───────────── Grants + RLS ─────────────
revoke all on public.openpalm_identities from anon, authenticated;
revoke all on public.openpalm_wallet_nonces from anon, authenticated;
grant all on public.openpalm_identities to service_role;
grant all on public.openpalm_wallet_nonces to service_role;
grant select on public.openpalm_identities to authenticated;

alter table public.openpalm_identities enable row level security;
alter table public.openpalm_wallet_nonces enable row level security;

create policy openpalm_identities_select_own on public.openpalm_identities
  for select to authenticated using (profile_id = auth.uid());
-- No insert/update/delete policies: the server links and unlinks identities
-- with the service role after its own checks. Nonces: RLS on, no policies.

revoke execute on function public.openpalm_consume_wallet_nonce(text, text, text) from public, anon, authenticated;
revoke execute on function public.openpalm_purge_wallet_nonces() from public, anon, authenticated;
grant execute on function public.openpalm_consume_wallet_nonce(text, text, text) to service_role;
grant execute on function public.openpalm_purge_wallet_nonces() to service_role;
