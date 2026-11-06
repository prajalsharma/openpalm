// PGlite harness: runs supabase/migrations/*.sql against an in-process Postgres
// with a small Supabase shim, so RLS can be tested per role without Docker.
//
// Shim (mirrors what Supabase provides):
//   * roles anon, authenticated (NOINHERIT) and service_role (BYPASSRLS)
//   * schema auth: auth.users, auth.uid() / auth.role() / auth.jwt() reading
//     the request.jwt.claims setting (as PostgREST sets it)
//   * Supabase's default privileges (ALL on new public tables/functions to
//     anon/authenticated/service_role) so the migrations' REVOKEs are exercised
//   * schema storage: buckets + objects (RLS enabled)
//
// Usage (reusable by tests/security/**):
//   const h = await createHarness();
//   const alice = await h.createUser('alice@example.org');
//   await h.asUser(alice, (q) => q('select ...'));
//   await h.asAnon((q) => q('select ...'));
//   await h.asService((q) => q('insert ...'));
//   await h.sql('select ...')   // superuser (postgres), bypasses RLS
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

export const MIGRATIONS_DIR = path.resolve(__dirname, '../../supabase/migrations');

export const SUPABASE_SHIM_SQL = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select auth.jwt() ->> 'role'
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
`;

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

export interface Harness {
  db: PGlite;
  /** Superuser query (bypasses RLS). */
  sql: Query;
  createUser(email: string, opts?: { displayName?: string; confirmed?: boolean }): Promise<string>;
  setRole(userId: string, role: 'contributor' | 'organizer' | 'reviewer' | 'admin'): Promise<void>;
  asAnon<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  asUser<T>(userId: string, fn: (q: Query) => Promise<T>): Promise<T>;
  asService<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => path.join(MIGRATIONS_DIR, f));
}

export async function createHarness(): Promise<Harness> {
  const db = new PGlite();
  await db.exec(SUPABASE_SHIM_SQL);
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`migration ${path.basename(file)} failed: ${(e as Error).message}`);
    }
  }

  const sql: Query = async (text, params) => (await db.query(text, params as unknown[])).rows as never;

  async function scoped<T>(role: 'anon' | 'authenticated' | 'service_role', claims: Record<string, unknown>, fn: (q: Query) => Promise<T>) {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await tx.exec(`set local role ${role}`);
      const q: Query = async (text, params) => (await tx.query(text, params as unknown[])).rows as never;
      return fn(q);
    });
  }

  return {
    db,
    sql,
    async createUser(email, opts = {}) {
      const rows = await sql<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3) returning id`,
        [email, JSON.stringify(opts.displayName ? { display_name: opts.displayName } : {}), opts.confirmed === false ? null : new Date().toISOString()],
      );
      return rows[0]!.id;
    },
    async setRole(userId, role) {
      await sql(`update public.profiles set role = $2 where id = $1`, [userId, role]);
    },
    asAnon: (fn) => scoped('anon', { role: 'anon' }, fn),
    asUser: (userId, fn) => scoped('authenticated', { sub: userId, role: 'authenticated' }, fn),
    asService: (fn) => scoped('service_role', { role: 'service_role' }, fn),
    close: () => db.close(),
  };
}

// ───────────── Fixtures ─────────────

export const hex = (byte: string) => byte.repeat(32); // e.g. hex('ab') → 64 hex chars

export interface SeededCampaign {
  campaignId: string;
  milestoneIds: [string, string, string];
}

/** Insert a campaign + 3 milestones as superuser (status configurable). */
export async function seedCampaign(
  h: Harness,
  organizerId: string,
  opts: { status?: string; slug?: string; chainId?: string; contractAddress?: string | null } = {},
): Promise<SeededCampaign> {
  const status = opts.status ?? 'draft';
  const live = status === 'live' || status === 'suspended';
  const [c] = await h.sql<{ id: string }>(
    `insert into public.campaigns
       (slug, title, category, summary, organizer_id, organizer_name, target_amount, deadline, chain_campaign_id,
        app_status, contract_address, metadata_hash, organizer_key, admin_key, token_color, review_deadline)
     values ($1, 'Clinic roof repair', 'community', 'Fix the roof', $2, 'Org', '300', now() + interval '30 days', $3,
        $4, $5, $6, $7, $8, $9, case when $10::boolean then now() + interval '120 days' end)
     returning id`,
    [
      opts.slug ?? `campaign-${Math.random().toString(16).slice(2, 8)}`,
      organizerId,
      opts.chainId ?? Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''),
      status,
      live ? (opts.contractAddress ?? Array.from({ length: 64 }, () => 'abcdef'[Math.floor(Math.random() * 6)]).join('')) : null,
      live ? hex('11') : null,
      live ? hex('22') : null,
      live ? hex('33') : null,
      live ? hex('44') : null,
      live,
    ],
  );
  const ids: string[] = [];
  for (const p of [0, 1, 2]) {
    const [m] = await h.sql<{ id: string }>(
      `insert into public.milestones (campaign_id, position, title, allocated_amount) values ($1, $2, $3, '100') returning id`,
      [c!.id, p, `Milestone ${p + 1}`],
    );
    ids.push(m!.id);
  }
  return { campaignId: c!.id, milestoneIds: ids as [string, string, string] };
}

/** Run fn and return the Postgres error message (or null if it succeeded). */
export async function pgError(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
