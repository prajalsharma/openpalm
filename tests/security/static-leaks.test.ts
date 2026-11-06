// Static leak checks over src/** (Agent 5). Re-run at integration: it is
// meant to pass on a sparse tree and to catch new sinks as code lands.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type AllowEntry, isAllowed, listSourceFiles, scanSource } from './static-leaks.js';

const ROOT = path.resolve(__dirname, '../..');
const allow: AllowEntry[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'static-leaks.allowlist.json'), 'utf8'),
).entries;

describe('static leak scanner (self-test)', () => {
  const bad: [string, string, string][] = [
    ['console', 'src/lib/x.ts', 'console.log("state", privateState);'],
    ['fetch', 'src/lib/x.ts', 'await fetch("/api/x", { method: "POST", body: JSON.stringify({ refundSecret }) });'],
    ['db-write', 'src/lib/x.ts', 'await supabase.from("receipts").insert({ nonce, refund_secret: s });'],
    ['llm', 'src/lib/x.ts', 'client.messages.create({ model, messages: [{ role: "user", content: `${mnemonic}` }] })'],
    ['logger', 'src/lib/x.ts', 'logger.info({ seed }, "wallet")'],
    ['storage-upload', 'src/lib/x.ts', 'bucket.upload(path, vaultBackup)'],
    ['server-mentions-secret', 'src/app/api/contrib/route.ts', 'const { refundSecrets } = await req.json();'],
    ['public-env-secret', 'src/lib/x.ts', 'process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY'],
    ['dangerously-set-html', 'src/components/x.tsx', '<div dangerouslySetInnerHTML={{ __html: story }} />'],
  ];
  it.each(bad)('flags %s', (rule, file, code) => {
    expect(scanSource(file, code).map((f) => f.rule)).toContain(rule);
  });

  const good: [string, string][] = [
    ['src/lib/x.ts', 'console.log("contribution submitted", { txId });'],
    ['src/lib/x.ts', 'await fetch(`/api/campaigns/${id}`);'],
    ['src/lib/x.ts', '// console.log(privateState)  (commented out)'],
    ['src/lib/x.ts', 'await supabase.from("transactions").insert({ tx_id, kind: "contribution" });'],
    ['src/lib/chain/vault.ts', 'const refundSecrets = load(); await idb.put("vault", refundSecrets);'],
  ];
  it.each(good)('does not flag safe code in %s', (file, code) => {
    expect(scanSource(file, code)).toEqual([]);
  });

  it('finds the line number of a multi-line call', () => {
    const f = scanSource('src/lib/x.ts', 'const a = 1;\n\nconsole.error(\n  "x",\n  privateState,\n);');
    expect(f).toHaveLength(1);
    expect(f[0]!.line).toBe(3);
  });
});

describe('src/** has no secret → sink flows', () => {
  const files = listSourceFiles(ROOT);
  const findings = files.flatMap((f) => scanSource(f, fs.readFileSync(path.join(ROOT, f), 'utf8')));

  it('scans whatever exists (sparse tree is fine)', () => {
    // Recorded so the report can state how much was scanned.
    console.info(`static-leaks: scanned ${files.length} files under src/`);
    expect(Array.isArray(files)).toBe(true);
  });

  it('no un-allowlisted findings', () => {
    const open = findings.filter((f) => !isAllowed(f, allow));
    expect(open.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.snippet}`)).toEqual([]);
  });

  it('every allowlist entry still matches something (no stale exceptions) and has a reason', () => {
    for (const a of allow) {
      expect(a.reason?.length ?? 0, `allowlist entry for ${a.file} needs a reason`).toBeGreaterThan(10);
      expect(findings.some((f) => isAllowed(f, [a])), `stale allowlist entry ${JSON.stringify(a)}`).toBe(true);
    }
  });
});
