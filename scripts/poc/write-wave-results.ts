// Renders docs/WAVE-RESULTS.md from scripts/poc/out/demo-state.json (public data only).
//   npx tsx scripts/poc/write-wave-results.ts
// Every hash below is copied from the recorded results of the scripts that produced it; nothing is typed in.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const st = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'poc', 'out', 'demo-state.json'), 'utf8')) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const wallet = existsSync(path.join(ROOT, 'scripts', 'poc', 'out', 'wallet-public.json'))
  ? (JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'poc', 'out', 'wallet-public.json'), 'utf8')) as Record<string, string>)
  : {};
const tx = (t?: { txHash?: string; blockHeight?: number | null; ms?: number }) =>
  t?.txHash ? `\`${t.txHash}\`${t.blockHeight != null ? ` (block ${t.blockHeight})` : ''}${t.ms ? `, ${(t.ms / 1000).toFixed(0)} s` : ''}` : 'NOT RUN';
const L: string[] = [];
L.push('# Wave results: on-chain evidence (Midnight Preview, Ledger 9)', '');
L.push(`Generated ${new Date().toISOString()} by \`scripts/poc/write-wave-results.ts\` from \`scripts/poc/out/demo-state.json\`. Network: **preview** (node ledger 1.0.1, protocol 2001100). Explorer-independent: every hash can be looked up on \`https://indexer.preview.midnight.network/api/v4/graphql\`.`, '');
L.push('## Wallet', '');
if (wallet.unshielded) L.push(`* Unshielded: \`${wallet.unshielded}\``, `* Shielded: \`${wallet.shielded}\``);
if (wallet.dustRegistrationTx) L.push(`* tNIGHT registered for DUST: tx id \`${wallet.dustRegistrationTx}\``);
L.push('');
L.push('## Contracts', '', '| Contract | Address | Deploy tx |', '|---|---|---|');
if (st.tusd) L.push(`| MockShieldedUSD (tUSD, test only) | \`${st.tusd.address}\` | ${tx(st.tusd.deploy)} |`);
if (st.registry) L.push(`| OpenPalmRegistry | \`${st.registry.address}\` | ${tx(st.registry.deploy)} |`);
L.push('');
if (st.mints?.length) {
  L.push('## tUSD minted to the demo wallet', '');
  for (const m of st.mints) L.push(`* ${(Number(m.amount) / 1e6).toFixed(2)} tUSD: ${tx(m.tx)}`);
  L.push('');
}
L.push('## Campaigns (registered on the shared registry)', '', '| Campaign | Supabase id | Chain id | registerCampaign | Publication evidence | Reviewer approvals (2 of 3) |', '|---|---|---|---|---|---|');
for (const [slug, c] of Object.entries(st.campaigns ?? {}) as [string, any][]) { // eslint-disable-line @typescript-eslint/no-explicit-any
  L.push(`| ${slug} | \`${c.campaignId}\` | \`${c.chainId}\` | ${tx(c.register)} | ${tx(c.evidence)} | ${(c.attest ?? []).map(tx).join('<br>') || 'NOT RUN'} |`);
}
L.push('');
const d = st.demo;
L.push('## Demo: one coin, three campaigns, one settles', '');
if (!d?.offers) L.push('NOT RUN yet.');
else {
  L.push(`Backing coin nonce \`${d.coinNonce}\` (exactly 100 tUSD). Shared input nullifier \`${Object.values(d.offers as Record<string, { nullifier: string }>)[0]!.nullifier}\`.`, '');
  L.push('| Campaign | Offer id | Proving | Size | Status at ingest | Final status |', '|---|---|---|---|---|---|');
  for (const [slug, o] of Object.entries(d.offers) as [string, any][]) { // eslint-disable-line @typescript-eslint/no-explicit-any
    const fin = d.final?.statuses?.[slug];
    L.push(`| ${slug} | \`${o.offerId}\` | ${(o.provingMs / 1000).toFixed(0)} s | ${o.sizeBytes} B | ${o.ingest?.status ?? '?'} | ${fin?.status ?? 'NOT RUN'}${fin?.reason ? ` (${String(fin.reason).slice(0, 80)})` : ''} |`);
  }
  L.push('');
  const batches = (d.settle?.batches ?? []) as { status: string; tx?: { txHash: string; blockHeight: number | null }; error?: string; ms: number }[];
  for (const b of batches) L.push(`* Settlement (footbridge): **${b.status}** ${b.tx ? `tx \`${b.tx.txHash}\` (block ${b.tx.blockHeight})` : ''} ${b.error ? `error: ${b.error}` : ''} (${(b.ms / 1000).toFixed(0)} s incl. proving)`);
  if (d.final?.nullifierSpentOnChain) {
    const n = d.final.nullifierSpentOnChain;
    L.push(`* Shared nullifier spent on chain in tx \`${n.transactionHash}\` at block ${n.blockHeight} (Midnight indexer \`shieldedNullifierTransactions\`).`);
  }
  if (d.final?.footbridgeChainState) L.push('', '```json', JSON.stringify(d.final.footbridgeChainState, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2), '```');
}
L.push('', '## Not run', '', '* Cancel (`cancel`) and withdraw (`withdraw`): not executed yet.', '* Browser pledge through Lace `makeIntent(payFees:false)`: needs a browser with Lace on Preview.');
writeFileSync(path.join(ROOT, 'docs', 'WAVE-RESULTS.md'), L.join('\n') + '\n');
console.log('wrote docs/WAVE-RESULTS.md');
