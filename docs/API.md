# OpenPalm HTTP API (frozen contract — lead-owned)

All JSON. Amounts are decimal strings of base units. Errors: `{ "error": { "code": string, "message": string } }` with a proper HTTP status. Auth = Supabase session cookie (`@supabase/ssr`). Validate every body with zod. Types refer to `src/types/domain.ts`.

**Never accepted by any endpoint:** wallet seeds, private keys, role secrets, refund secrets, Midnight private state. Only role *public keys* (roleKey commitments) are ever sent.

## Campaigns (Agent 2)

| Method | Path | Who | Body / query | Returns |
|---|---|---|---|---|
| GET | `/api/campaigns` | anyone | `?q&category&sort&limit&offset` | `{ items: Campaign[], total }` (live only) |
| GET | `/api/campaigns/[slug]` | anyone | — | `CampaignBundle` (also accepts a campaign id; implemented in `[id]/route.ts`) |
| POST | `/api/campaigns` | any signed-in user (becomes organizer of that draft) | `CampaignDraft` | `{ campaign: Campaign }` (status `draft`, server assigns `chainCampaignId` = 32 random bytes hex, `slug`) |
| PATCH | `/api/campaigns/[id]` | organizer (draft/changes_requested) | partial `CampaignDraft` | `{ campaign }` |
| POST | `/api/campaigns/[id]/submit` | organizer | — | `{ campaign }` → `submitted` |
| POST | `/api/campaigns/[id]/review` | admin | `{ decision: 'approve'|'reject'|'request_changes', note?, reviewerProfileIds?: [id,id,id] }` | `{ campaign }`; approve requires 3 distinct reviewer profiles not equal to organizer |
| POST | `/api/campaigns/[id]/keys` | the assigned party | `{ role: 'organizer'|'admin'|'reviewer'|'beneficiary', slot?: 0|1|2, publicKey: hex64 }` | `{ ok: true, appStatus }`; when all **8** keys present (organizer, admin, 3 reviewers, 3 beneficiaries) → `ready_to_deploy`. The admin key is registered by the admin who approved the campaign (`admin_profile_id`). Keys equal to `roleKey(role, id, 0x00…)` are rejected (422). |
| GET | `/api/campaigns/[id]/deploy-params` | admin | — | `DeployCampaignParams` as JSON (bigints as strings) incl. `metadataCommitment` = sha256(canonical JSON) |
| POST | `/api/campaigns/[id]/deployment` | admin | `{ contractAddress, txHash }` | `{ campaign }` → `live` **only after** the server reads the contract from the indexer and checks campaignId, metadataCommitment, target, allocations and tokenColor, reviewDeadline and all 8 keys match |
| POST | `/api/campaigns/[id]/suspend` | admin | `{ reason }` | `{ campaign }` → `suspended` (off-chain flag; on-chain cancel is the admin's own `cancelCampaign` tx) |
| POST | `/api/campaigns/[id]/milestones/[position]/beneficiary` | organizer | `{ beneficiaryProfileId }` | `{ milestone }` |

## Evidence (Agent 2)

| Method | Path | Who | Body | Returns |
|---|---|---|---|---|
| POST | `/api/campaigns/[id]/evidence` | organizer | multipart `file` (pdf/jpeg/png/webp, ≤10 MB, magic-byte checked) + `position` | `{ evidence: EvidenceRecord }` (sha256 computed server-side; private bucket `evidence`) |
| POST | `/api/evidence/[id]/committed` | organizer | `{ txHash }` | `{ evidence }` → `committed_on_chain` only if the on-chain `evidenceHash[position]` equals the record's sha256 |
| GET | `/api/evidence/[id]/url` | organizer, assigned reviewers, admin | — | `{ url, expiresIn: 300 }` signed URL |

## Transactions & activity (Agent 2)

| Method | Path | Who | Body | Returns |
|---|---|---|---|---|
| POST | `/api/transactions` | anyone (rate-limited) | `{ campaignId, txHash, circuit, milestonePosition? }` | `{ transaction }` stored `pending`; the indexer job (`scripts/indexer`) or an inline indexer lookup flips it to `finalized`. Idempotent on `(tx_hash, circuit_name)`. Never trusted as proof of anything. |
| GET | `/api/campaigns/[id]/activity` | anyone | — | `{ transactions: ChainTransaction[], events: AuditEvent[] }` |
| GET | `/api/chain/state/[address]` | anyone | — | `CampaignOnChainState` read server-side from the indexer (bigints as strings), `Cache-Control: no-store` |

## Profiles (Agent 2)

| GET | `/api/me` | signed in | — | `{ profile }` |
| PATCH | `/api/me` | signed in | `{ displayName }` | `{ profile }` |
| POST | `/api/admin/profiles/[id]` | admin | `{ role?, verificationStatus? }` | `{ profile }` |

## AI (Agent 4) — advisory only

| POST | `/api/ai/campaign-draft` | organizer | `{ prompt: string (≤4000), current?: Partial<CampaignDraft> }` | `CampaignCopilotResult` |
| POST | `/api/ai/evidence-summary` | organizer, assigned reviewer, admin | `{ evidenceId }` (server loads the file; text/PDF/image) | `EvidenceSummaryResult` |

Rate-limit AI routes per user. Without `ANTHROPIC_API_KEY` they return `source: 'fallback'` (deterministic template/heuristics), never an error page.
