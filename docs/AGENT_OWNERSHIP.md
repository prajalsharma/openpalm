# Agent ownership (enforced)

One working tree, strict file ownership. **Edit only files you own.** Need a change elsewhere (a shared type, a dependency, someone else's module)? Stop and report it to the lead in your final report under "Requests for lead". Do not run `npm install` (ask the lead for dependencies). Do not run `next build` (the lead runs it; `.next/` is shared). Do not commit; the lead commits.

| Agent | Owns |
|---|---|
| 0 Lead | `package.json`, `package-lock.json`, `tsconfig.json`, `vitest*.config.ts`, `src/types/**`, `src/lib/chain/types.ts`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/AGENT_OWNERSHIP.md`, `docs/API.md`, `.env.example`, `README.md`, `tests/helpers/**`, `tests/contract/smoke.sim.test.ts` |
| 1 Midnight | `contracts/**` (incl. `CampaignEscrow.compact` — any change must keep `npm run compile:contracts` green and be listed in the report), `src/lib/chain/**` except `types.ts`, `src/lib/midnight/**`, `tests/contract/**` (except smoke), `tests/devnet/**`, `scripts/deploy/**`, `scripts/copy-zk.mjs`, `next.config.ts`, `docker/**`, `public/zk/**` |
| 2 Backend | `supabase/**`, `src/server/**`, `src/lib/database/**`, `src/lib/supabase/**`, `src/middleware.ts`, `src/app/api/**` except `src/app/api/ai/**`, `scripts/indexer/**`, `tests/api/**` |
| 3 Frontend | `src/app/**` except `src/app/api/**`, `src/components/**`, `src/styles/**`, `src/lib/ui/**`, `public/**` except `public/zk/**` |
| 4 AI | `src/lib/ai/**`, `src/app/api/ai/**`, `tests/ai/**` |
| 5 Security/QA | `tests/security/**`, `tests/e2e/**`, `playwright.config.ts`, `docs/THREAT_MODEL.md`, `docs/PRIVACY_BOUNDARY.md` |
| 6 DevOps (later phase) | `.github/workflows/**`, `scripts/smoke/**`, `docs/DEPLOYMENT.md` |

## Cross-agent seams

* Frontend ↔ chain: only `getChainAdapter()` from `src/lib/chain` (client components, dynamically imported, `ssr: false`), typed by `src/lib/chain/types.ts`.
* Frontend ↔ server data: `getRepository()` from `src/server/repository.ts` (typed by `src/types/repository.ts`) in Server Components; HTTP routes in `docs/API.md` from client components.
* Frontend ↔ AI: the two `/api/ai/*` routes; result types in `src/types/domain.ts`.
* Backend ↔ chain (server reads): `readCampaignState(address)` from `src/lib/midnight/server/read-state.ts` (Agent 1) returning `Result<CampaignOnChainState>`.
* Server auth (Agent 2, used by Agent 4): `src/server/auth.ts` exports `requireUser(roles?: UserRole[]): Promise<{ userId: string; profile: Profile }>` (throws `HttpError(401|403)`), plus `HttpError` and `toErrorResponse(e): Response`.
* Evidence for AI (Agent 2, used by Agent 4): `src/server/evidence-access.ts` exports `loadEvidenceForAI(evidenceId: string, userId: string): Promise<{ record: EvidenceRecord; bytes: Uint8Array; requirements: string[] } | null>` — enforces organizer / assigned reviewer / admin access.
* Dev servers: run your own with `NEXT_DIST_DIR=.next-<agent> npx next dev -p <port>` (Agent 1: 3101, Agent 3: 3100, Agent 5: 3105). `postcss.config.mjs` belongs to Agent 3.
* Security ↔ contract: adversarial tests use `tests/helpers/sim.ts` and the compiled contract; contract bugs go to the lead, not edited directly.

## Ground rules

* No fabricated chain data, hardcoded tx hashes, or "success" fallbacks. If a dependency (wallet, proof server, Supabase) is missing, show a real, specific error/empty state.
* No secrets in logs, DB, API bodies, LLM prompts, or analytics.
* Tests you report as passing must have been run, with the command and output summary in your report.
