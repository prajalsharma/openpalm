// Tiny in-memory stand-in for the parts of the supabase-js query builder the
// server code uses (service-role semantics: no RLS). RLS itself is tested
// against real Postgres in rls.test.ts; this fake only exercises route logic.
type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

export class FakeSupabase {
  tables: Record<string, Row[]> = {};
  uniques: Record<string, string[][]> = {
    transactions: [['tx_hash', 'circuit_name']],
    audit_events: [['campaign_id', 'event_type', 'tx_hash']],
    offers: [['offer_id']],
    offer_inputs: [['offer_id', 'nullifier']],
    spent_nullifiers: [['nullifier']],
    known_roots: [['root_hex']],
    offer_indexer_cursors: [['name']],
    settlements: [['offer_id']],
    settlement_batches: [['campaign_id', 'batch_number']],
    relay_submissions: [['payload_sha256']],
  };
  /** Column defaults the real schema would apply on insert. */
  defaults: Record<string, Row> = {
    evidence: { submission_status: 'uploaded', commit_tx_hash: null },
    transactions: { confirmation_status: 'pending', source: 'client', block_height: null, milestone_position: null },
    settlement_batches: { status: 'PLANNED', tx_hash: null, block_height: null, error: null, updated_at: '2026-11-17T00:00:00Z' },
    relay_submissions: { status: 'accepted', tx_hash: null, error: null },
  };
  /** Tables whose primary key is not `id` (no synthetic id is added). */
  noId = new Set(['offers', 'offer_inputs', 'spent_nullifiers', 'known_roots', 'offer_indexer_cursors']);
  private seq = 0;

  table(name: string): Row[] {
    return (this.tables[name] ??= []);
  }

  from(name: string) {
    return new Builder(this, name);
  }

  nextId(): string {
    this.seq += 1;
    return `00000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`;
  }
}

class Builder {
  private filters: Filter[] = [];
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: Row[] = [];
  private patch: Row = {};
  private returning = false;
  private mode: 'one' | 'maybe' | null = null;
  private opts: { onConflict?: string; ignoreDuplicates?: boolean } = {};

  constructor(private readonly db: FakeSupabase, private readonly name: string) {}

  select(_cols?: string) {
    if (this.op !== 'select') this.returning = true;
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = 'insert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  upsert(rows: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = 'upsert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.opts = opts;
    return this;
  }
  update(patch: Row) {
    this.op = 'update';
    this.patch = patch;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v);
    return this;
  }
  neq(col: string, v: unknown) {
    this.filters.push((r) => r[col] !== v);
    return this;
  }
  is(col: string, v: unknown) {
    this.filters.push((r) => (r[col] ?? null) === v);
    return this;
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]));
    return this;
  }
  lt(col: string, v: unknown) {
    this.filters.push((r) => String(r[col]) < String(v));
    return this;
  }
  gte(col: string, v: unknown) {
    this.filters.push((r) => String(r[col]) >= String(v));
    return this;
  }
  not(col: string, op: string, v: unknown) {
    if (op !== 'is') throw new Error(`fake: unsupported not(${op})`);
    this.filters.push((r) => (r[col] ?? null) !== v);
    return this;
  }
  /** PostgREST or() with col.op.val terms and nested and(...). Supports eq/lt/gt. */
  or(expr: string) {
    this.filters.push(parseOr(expr));
    return this;
  }
  private sorts: { col: string; asc: boolean }[] = [];
  order(col?: string, o: { ascending?: boolean } = {}) {
    if (col) this.sorts.push({ col, asc: o.ascending !== false });
    return this;
  }
  private max: number | null = null;
  limit(n?: number) {
    if (typeof n === 'number') this.max = n;
    return this;
  }
  maybeSingle() {
    this.mode = 'maybe';
    return this;
  }
  single() {
    this.mode = 'one';
    return this;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  then(res: any, rej?: any) {
    return Promise.resolve(this.run()).then(res, rej);
  }

  private matches(): Row[] {
    return this.db.table(this.name).filter((r) => this.filters.every((f) => f(r)));
  }

  private conflictKey(row: Row): Row | undefined {
    for (const cols of this.db.uniques[this.name] ?? []) {
      if (cols.some((c) => row[c] === null || row[c] === undefined)) continue;
      const hit = this.db.table(this.name).find((r) => cols.every((c) => r[c] === row[c]));
      if (hit) return hit;
    }
    return undefined;
  }

  private run() {
    const t = this.db.table(this.name);
    let out: Row[] = [];
    switch (this.op) {
      case 'select':
        out = this.matches();
        if (this.sorts.length) {
          out = [...out].sort((a, b) => {
            for (const { col, asc } of this.sorts) {
              const x = String(a[col] ?? ''), y = String(b[col] ?? '');
              if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
            }
            return 0;
          });
        }
        if (this.max !== null) out = out.slice(0, this.max);
        break;
      case 'insert':
        for (const p of this.payload) {
          if (this.conflictKey(p)) return { data: null, error: { message: 'duplicate key', code: '23505' } };
          const row = { ...(this.db.noId.has(this.name) ? {} : { id: this.db.nextId() }), created_at: new Date().toISOString(), ...this.db.defaults[this.name], ...p };
          t.push(row);
          out.push(row);
        }
        break;
      case 'upsert':
        for (const p of this.payload) {
          const existing = this.conflictKey(p);
          if (existing) {
            if (!this.opts.ignoreDuplicates) Object.assign(existing, p);
            continue;
          }
          const row = { ...(this.db.noId.has(this.name) ? {} : { id: this.db.nextId() }), created_at: new Date().toISOString(), ...this.db.defaults[this.name], ...p };
          t.push(row);
          out.push(row);
        }
        break;
      case 'update':
        out = this.matches();
        for (const r of out) Object.assign(r, this.patch);
        break;
      case 'delete':
        out = this.matches();
        this.db.tables[this.name] = t.filter((r) => !out.includes(r));
        break;
    }
    if (this.mode) {
      if (out.length > 1) return { data: null, error: { message: 'multiple rows' } };
      if (this.mode === 'one' && out.length === 0) return { data: null, error: { message: 'no rows', code: 'PGRST116' } };
      return { data: out[0] ?? null, error: null };
    }
    return { data: this.op === 'select' || this.returning ? out : null, error: null };
  }
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function term(t: string): Filter {
  const m = /^and\((.*)\)$/.exec(t);
  if (m) {
    const parts = splitTop(m[1]!).map(term);
    return (r) => parts.every((f) => f(r));
  }
  const [col, op, ...rest] = t.split('.');
  const v = rest.join('.');
  switch (op) {
    case 'eq':
      return (r) => String(r[col!]) === v;
    case 'lt':
      return (r) => String(r[col!]) < v;
    case 'gt':
      return (r) => String(r[col!]) > v;
    default:
      throw new Error(`fake: unsupported or() op ${op}`);
  }
}

function parseOr(expr: string): Filter {
  const parts = splitTop(expr).map(term);
  return (r) => parts.some((f) => f(r));
}
