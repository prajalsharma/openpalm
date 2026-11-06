// Grep-level leak scanner used by static-leaks.test.ts (Agent 5).
//
// It is deliberately simple and conservative: it finds calls to "sinks"
// (network, logs, database writes, LLM requests) and flags any whose argument
// text mentions a secret-bearing identifier. It is not a data-flow analysis;
// it catches the direct mistakes (`console.log(privateState)`,
// `fetch(url, { body: JSON.stringify({ refundSecret }) })`,
// `supabase.from(...).insert({ seed })`). False positives go in
// static-leaks.allowlist.json with a reason.
import fs from 'node:fs';
import path from 'node:path';

export interface Finding {
  file: string;
  line: number;
  rule: string;
  snippet: string;
}

export interface AllowEntry {
  file: string;
  rule: string;
  /** Substring that must appear in the flagged snippet. */
  contains: string;
  reason: string;
}

/** Identifiers that hold, or are named like, device-only secrets. */
export const SECRET_IDENT =
  /\b(refundSecrets?|refund_secret|privateState|private_state|organizerSecretKey|adminSecretKey|reviewerSecretKey|beneficiarySecretKey|secretKey|secret_key|roleSecret|seed|seedPhrase|mnemonic|privateKey|private_key|spendingKey|vault(?:Backup|Export|Json)?)\b/;

/** Sink call heads. The argument list after the match is checked. */
export const SINKS: { rule: string; re: RegExp }[] = [
  { rule: 'fetch', re: /\bfetch\s*\(/g },
  { rule: 'console', re: /\bconsole\.(?:log|info|warn|error|debug|trace|dir|table)\s*\(/g },
  { rule: 'logger', re: /\b(?:logger|log|pino)\.(?:info|warn|error|debug|trace|fatal)\s*\(/g },
  { rule: 'db-write', re: /\.(?:insert|upsert|update|rpc)\s*\(/g },
  { rule: 'storage-upload', re: /\.upload\s*\(/g },
  { rule: 'llm', re: /\b(?:messages|completions|responses)\.(?:create|stream)\s*\(/g },
  { rule: 'analytics', re: /\b(?:track|capture|posthog\.capture|gtag)\s*\(/g },
  { rule: 'beacon', re: /\bsendBeacon\s*\(/g },
];

/** Whole-file rules: patterns that must never appear outside the allowlist. */
export const FILE_RULES: { rule: string; re: RegExp; where?: RegExp }[] = [
  // Server-side code never receives device secrets.
  { rule: 'server-mentions-secret', re: /\b(refundSecrets?|privateState|organizerSecretKey|adminSecretKey|reviewerSecretKey|beneficiarySecretKey|seedPhrase|mnemonic)\b/, where: /^src\/(server|app\/api|lib\/ai|lib\/database|lib\/supabase)\// },
  // Server keys must not be exposed to the browser bundle.
  { rule: 'public-env-secret', re: /NEXT_PUBLIC_[A-Z0-9_]*(SECRET|SERVICE_ROLE|ANTHROPIC|OPENAI|PRIVATE|SEED)/ },
  // Campaign text is user content; raw HTML injection needs review.
  { rule: 'dangerously-set-html', re: /dangerouslySetInnerHTML/ },
];

const EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

export function listSourceFiles(root: string, dir = 'src'): string[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.next')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (EXT.test(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  walk(abs);
  return out.sort();
}

/** Strips // and /* *\/ comments (keeps line count) so commented examples don't flag. */
export function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, p1: string) => p1 + ' '.repeat(m.length - p1.length));
}

/** Text of the balanced argument list starting at `open` (index of '('). */
function argsAt(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return src.slice(open + 1);
}

const lineOf = (src: string, idx: number) => src.slice(0, idx).split('\n').length;

export function scanSource(file: string, raw: string): Finding[] {
  const src = stripComments(raw);
  const findings: Finding[] = [];
  for (const { rule, re } of SINKS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const open = m.index + m[0].length - 1;
      const args = argsAt(src, open);
      const hit = SECRET_IDENT.exec(args);
      if (hit) {
        findings.push({ file, line: lineOf(src, m.index), rule, snippet: `${m[0]}…${hit[0]}…` });
      }
    }
  }
  for (const { rule, re, where } of FILE_RULES) {
    if (where && !where.test(file)) continue;
    const g = new RegExp(re.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(src))) findings.push({ file, line: lineOf(src, m.index), rule, snippet: m[0] });
  }
  return findings;
}

export function isAllowed(f: Finding, allow: AllowEntry[]): boolean {
  return allow.some((a) => a.file === f.file && a.rule === f.rule && f.snippet.includes(a.contains));
}
