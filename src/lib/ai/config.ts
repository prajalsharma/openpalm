// AI configuration (Agent 4). Server-only.
// AI output on OpenPalm is advisory only: it never approves, verifies or pays out anything.

/** Default model (matches .env.example). Override with AI_MODEL. */
export const DEFAULT_AI_MODEL = 'claude-sonnet-5-5';

/**
 * Models that accept the server-side refusal fallback (`fallbacks: "default"`,
 * beta `server-side-fallback-2026-07-01`) on the Claude API. Other models are
 * called without it.
 */
const FALLBACK_CAPABLE_MODELS = new Set([
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-fable-5-1',
  'claude-sonnet-5-5',
]);

export type AiEffort = 'low' | 'medium' | 'high';

export interface AiConfig {
  apiKey: string | null;
  model: string;
  effort: AiEffort;
  useRefusalFallback: boolean;
  copilotTimeoutMs: number;
  evidenceTimeoutMs: number;
}

function intEnv(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : def;
}

export function getAiConfig(): AiConfig {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() || null;
  const model = process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;
  const effortRaw = process.env.AI_EFFORT?.trim();
  const effort: AiEffort =
    effortRaw === 'low' || effortRaw === 'high' || effortRaw === 'medium' ? effortRaw : 'medium';
  return {
    apiKey,
    model,
    effort,
    useRefusalFallback: FALLBACK_CAPABLE_MODELS.has(model),
    copilotTimeoutMs: intEnv('AI_COPILOT_TIMEOUT_MS', 60_000),
    evidenceTimeoutMs: intEnv('AI_EVIDENCE_TIMEOUT_MS', 75_000),
  };
}

/** Input limits shared by routes and library code. */
export const AI_LIMITS = {
  promptMaxChars: 4000,
  /** Max JSON body size accepted by the AI routes. */
  bodyMaxBytes: 64 * 1024,
  /** Max evidence file size forwarded to the model (request limit is 32 MB incl. base64 overhead). */
  evidenceMaxBytes: 20 * 1024 * 1024,
  maxRequirements: 20,
  requirementMaxChars: 500,
} as const;

/** tUSD decimals: single source of truth in src/types/token.ts (6). */
export { TUSD_DECIMALS } from '@/types/token';
