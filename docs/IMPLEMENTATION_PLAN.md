# Implementation plan (deadline: 16 Nov 2026)

## Phase 1 — Foundation (lead) ✅ 2026-11-06
- Compact 0.31.1 installed (installer SHA-256 verified against midnight-examples `toolchain.json`).
- `CampaignEscrow.compact` (9 circuits) and `MockShieldedUSD.compact` compile **with ZK keys**.
- Simulator smoke test: fund → 2-of-3 → claim; fail → deadline → refund once. `npx vitest run tests/contract` → 2/2 pass.
- Frozen interfaces: `src/lib/chain/types.ts`, `src/types/domain.ts`, `src/types/repository.ts`, `docs/API.md`.

## Phase 2–4 — Parallel build (Agents 1–5)
| Agent | Deliverable |
|---|---|
| 1 | Full simulator suite; ChainAdapter (browser, DApp Connector 4.0.1) + server state reader; Next.js WASM config; deploy scripts (token + campaign); devnet test of the 20-step acceptance flow (headless wallets via testkit) |
| 2 | Supabase migrations + RLS, auth, campaign/evidence/key/deploy-verification APIs, indexer job, PGlite-based RLS + API tests |
| 3 | Design system + all 8 pages, every state, wallet UI, mobile; favicon/OG/manifest/404/robots |
| 4 | Copilot + evidence assistant, zod schemas, injection resistance, fallback, tests |
| 5 | Threat model, privacy boundary doc, adversarial sim tests, ledger privacy scan, API auth tests, Playwright skeleton |

## Phase 5 — Integration (lead, then Agent 6)
- Wire pages to real adapter/repo, `next build` green, full test run.
- With Docker/proof server: devnet acceptance flow 1–20, browser walkthrough.
- With Blockfrost + Supabase keys: Preprod deploy, record addresses + tx hashes in `docs/DEPLOYMENT.md`.

## Phase 6 — Release
Vercel deploy, README, demo campaign, walkthrough video, AKINDO submission.

## External blockers (owner)
| Need | For |
|---|---|
| Docker-compatible runtime (Docker Desktop / OrbStack / Colima) or a remote proof server | proof server, local devnet |
| Blockfrost "Midnight Preprod" project ID | Preprod node + indexer |
| Supabase project URL + anon + service-role keys | DB/auth/storage at runtime |
| `ANTHROPIC_API_KEY` | AI (fallback works without) |
| Lace wallet (Midnight enabled) + Preprod faucet tNIGHT → DUST | browser transactions |
