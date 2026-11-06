// Copies the compiled ZK artifacts (keys/ + zkir/) of every contract in
// contracts/managed/ to public/zk/<Contract>/, where the browser's
// FetchZkConfigProvider reads them:
//   /zk/<Contract>/keys/<circuit>.prover|.verifier, /zk/<Contract>/zkir/<circuit>.bzkir
// Pattern: ~/midnight-examples/examples/shielded-chips/ui/scripts/copy-zk.mjs.
// Run after `npm run compile:contracts` (needs a full compile, not --skip-zk).
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const managed = path.join(root, 'contracts', 'managed');
const dest = path.join(root, 'public', 'zk');

if (!existsSync(managed)) {
  console.error(`[copy:zk] ${managed} not found. Run: npm run compile:contracts`);
  process.exit(1);
}
const contracts = readdirSync(managed).filter((c) =>
  ['keys', 'zkir'].every((d) => existsSync(path.join(managed, c, d))),
);
if (contracts.length === 0) {
  console.error('[copy:zk] no contract has keys/ and zkir/. Compile WITH keys: npm run compile:contracts');
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
for (const c of contracts) {
  for (const d of ['keys', 'zkir']) {
    cpSync(path.join(managed, c, d), path.join(dest, c, d), { recursive: true });
  }
}
console.log(`[copy:zk] copied keys/ and zkir/ of ${contracts.join(', ')} → public/zk/`);
