// Apply supabase/migrations/*.sql in filename order over SUPABASE_DB_URL.
//
//   npx tsx --env-file=.env.local scripts/db/apply-migrations.ts           # apply pending
//   npx tsx --env-file=.env.local scripts/db/apply-migrations.ts --dry-run # list pending only
//   npx tsx --env-file=.env.local scripts/db/apply-migrations.ts --baseline 0003_storage.sql
//        # record 0001..0003 as already applied (for a DB migrated before this script existed)
//
// Idempotency: public._openpalm_migrations(name, sha256, applied_at). Each file
// runs in its own transaction together with its bookkeeping row, so a failure
// leaves nothing half-applied. An applied file whose content changed is
// reported and NOT re-run (write a new migration instead).
//
// Driver: uses `postgres` (porsager) or `pg` — whichever is installed. Neither
// is a dependency today: add one (`npm i -D postgres` is the smaller) first.
// The connection string is never printed (it contains the password).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.cwd(), 'supabase', 'migrations');
const TABLE = 'public._openpalm_migrations';

interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run `sql` (multi-statement) and the bookkeeping insert in one transaction. */
  applyFile(sql: string, name: string, sha: string): Promise<void>;
  end(): Promise<void>;
}

async function load(spec: string): Promise<unknown | null> {
  try {
    return await import(/* webpackIgnore: true */ spec);
  } catch {
    return null;
  }
}

async function connect(url: string): Promise<Db> {
  const ssl = /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const postgresMod = (await load(['post', 'gres'].join(''))) as any;
  if (postgresMod) {
    const sql = (postgresMod.default ?? postgresMod)(url, { ssl, max: 1, prepare: false, onnotice: () => {} });
    return {
      query: async (q, p = []) => (await sql.unsafe(q, p)) as never,
      applyFile: async (text, name, sha) => {
        await sql.begin(async (tx: { unsafe: (q: string, p?: unknown[]) => Promise<unknown> }) => {
          await tx.unsafe(text);
          await tx.unsafe(`insert into ${TABLE} (name, sha256) values ($1, $2)`, [name, sha]);
        });
      },
      end: () => sql.end({ timeout: 5 }),
    };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pgMod = (await load(['p', 'g'].join(''))) as any;
  if (pgMod) {
    const Client = pgMod.Client ?? pgMod.default?.Client;
    const client = new Client({ connectionString: url, ssl });
    await client.connect();
    return {
      query: async (q, p = []) => (await client.query(q, p)).rows,
      applyFile: async (text, name, sha) => {
        await client.query('begin');
        try {
          await client.query(text);
          await client.query(`insert into ${TABLE} (name, sha256) values ($1, $2)`, [name, sha]);
          await client.query('commit');
        } catch (e) {
          await client.query('rollback');
          throw e;
        }
      },
      end: () => client.end(),
    };
  }
  throw new Error('No Postgres driver installed. Add one: `npm i -D postgres` (or `npm i -D pg @types/pg`), then rerun.');
}

export function migrationFiles(dir = DIR): { name: string; sql: string; sha: string }[] {
  return readdirSync(dir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .map((name) => {
      const sql = readFileSync(path.join(dir, name), 'utf8');
      return { name, sql, sha: createHash('sha256').update(sql).digest('hex') };
    });
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const bIdx = args.indexOf('--baseline');
  const baseline = bIdx >= 0 ? args[bIdx + 1] : undefined;
  const url = process.env.SUPABASE_DB_URL?.trim();
  if (!url) throw new Error('SUPABASE_DB_URL is not set (use the Supabase session pooler connection string).');

  const db = await connect(url);
  try {
    await db.query(`create table if not exists ${TABLE} (
      name text primary key, sha256 text not null, applied_at timestamptz not null default now())`);
    await db.query(`revoke all on ${TABLE} from anon, authenticated`).catch(() => undefined);
    const applied = new Map((await db.query<{ name: string; sha256: string }>(`select name, sha256 from ${TABLE}`)).map((r) => [r.name, r.sha256]));
    const files = migrationFiles();

    if (baseline) {
      if (!files.some((f) => f.name === baseline)) throw new Error(`--baseline ${baseline}: no such migration file`);
      for (const f of files) {
        if (f.name > baseline) break;
        if (!applied.has(f.name)) {
          await db.query(`insert into ${TABLE} (name, sha256) values ($1, $2) on conflict do nothing`, [f.name, f.sha]);
          console.log(`[migrate] baseline  ${f.name}`);
        }
      }
      return;
    }

    let ran = 0;
    for (const f of files) {
      const prev = applied.get(f.name);
      if (prev) {
        if (prev !== f.sha) console.warn(`[migrate] CHANGED   ${f.name} (applied with a different hash; not re-run — add a new migration)`);
        else console.log(`[migrate] applied   ${f.name}`);
        continue;
      }
      if (dry) {
        console.log(`[migrate] pending   ${f.name}`);
        continue;
      }
      const t = Date.now();
      await db.applyFile(f.sql, f.name, f.sha);
      ran++;
      console.log(`[migrate] APPLIED   ${f.name} (${Date.now() - t} ms)`);
    }
    console.log(dry ? '[migrate] dry run: nothing applied' : `[migrate] done: ${ran} applied`);
  } finally {
    await db.end();
  }
}

const invokedDirectly = process.argv[1] && /scripts[\\/]db[\\/]apply-migrations\.ts$/.test(process.argv[1]);
if (invokedDirectly) {
  main().catch((e) => {
    // Never echo the connection string; driver errors do not include it.
    console.error('[migrate] failed:', e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, '<db-url>') : e);
    process.exitCode = 1;
  });
}
