// Anthropic client + structured-output call with zod validation and one repair retry.
// Server-only: never import from client components (uses ANTHROPIC_API_KEY).

import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { getAiConfig, type AiConfig } from './config';

/** The subset of the SDK client the AI modules use (lets tests inject a fake). */
export type AiClient = Pick<Anthropic, 'beta'>;

let cached: { key: string; client: Anthropic } | null = null;

/** Returns a client, or null when ANTHROPIC_API_KEY is not configured (callers fall back). */
export function getAnthropicClient(config: AiConfig = getAiConfig()): AiClient | null {
  if (!config.apiKey) return null;
  if (cached?.key !== config.apiKey) {
    // maxRetries 1: one transparent retry on 429/5xx/connection errors, then we fall back.
    cached = { key: config.apiKey, client: new Anthropic({ apiKey: config.apiKey, maxRetries: 1 }) };
  }
  return cached.client;
}

export class AiCallError extends Error {
  constructor(
    public readonly reason:
      | 'refusal'
      | 'max_tokens'
      | 'no_text'
      | 'invalid_json'
      | 'schema_mismatch'
      | 'api_error'
      | 'timeout',
    message: string,
  ) {
    super(message);
    this.name = 'AiCallError';
  }
}

type ContentParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

export interface StructuredCallOptions<T> {
  client: AiClient;
  config: AiConfig;
  system: string;
  content: ContentParam[];
  jsonSchema: Record<string, unknown>;
  schema: z.ZodType<T>;
  /** Extra semantic validation after the schema passes; return issue strings to trigger the repair retry. */
  semanticCheck?: (value: T) => string[];
  timeoutMs: number;
  maxTokens?: number;
}

export interface StructuredCallResult<T> {
  value: T;
  /** Issues from semanticCheck still present after the repair attempt (caller reports them). */
  residualIssues: string[];
}

function extractText(message: Anthropic.Beta.Messages.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

async function callOnce(
  opts: StructuredCallOptions<unknown>,
  messages: MessageParam[],
): Promise<Anthropic.Beta.Messages.BetaMessage> {
  const { config } = opts;
  // `output_config` (structured outputs + effort) and `fallbacks` are current API parameters
  // that the installed SDK (0.68) does not type yet; the SDK forwards the body as-is.
  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: opts.maxTokens ?? 16_000,
    system: opts.system,
    messages,
    output_config: {
      effort: config.effort,
      format: { type: 'json_schema', schema: opts.jsonSchema },
    },
  };
  if (config.useRefusalFallback) {
    body.betas = ['server-side-fallback-2026-07-01'];
    body.fallbacks = 'default';
  }
  try {
    return (await opts.client.beta.messages.create(
      body as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
      { timeout: opts.timeoutMs },
    )) as Anthropic.Beta.Messages.BetaMessage;
  } catch (e) {
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      throw new AiCallError('timeout', 'Claude API request timed out');
    }
    if (e instanceof Anthropic.APIError) {
      throw new AiCallError('api_error', `Claude API error ${e.status ?? ''}`.trim());
    }
    throw new AiCallError('api_error', e instanceof Error ? e.message : 'unknown error');
  }
}

/**
 * Calls Claude with structured output, validates with zod, and makes ONE repair attempt
 * when the output is unparseable, fails the schema, or fails the semantic check.
 * Throws AiCallError on refusal / API failure / irreparable output; callers then fall back.
 */
export async function callStructured<T>(opts: StructuredCallOptions<T>): Promise<StructuredCallResult<T>> {
  const messages: MessageParam[] = [{ role: 'user', content: opts.content }];
  let lastProblem = '';
  let lastValid: T | null = null;
  let lastIssues: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const msg = await callOnce(opts as StructuredCallOptions<unknown>, messages);
    const stop = msg.stop_reason as string | null;
    if (stop === 'refusal') throw new AiCallError('refusal', 'Claude declined the request');
    if (stop === 'max_tokens') throw new AiCallError('max_tokens', 'Claude output was truncated');
    const text = extractText(msg);
    if (!text) throw new AiCallError('no_text', 'Claude returned no text');

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      lastProblem = 'The output was not valid JSON.';
      parsed = undefined;
    }
    if (parsed !== undefined) {
      const result = opts.schema.safeParse(parsed);
      if (result.success) {
        const issues = opts.semanticCheck?.(result.data) ?? [];
        if (issues.length === 0) return { value: result.data, residualIssues: [] };
        lastValid = result.data;
        lastIssues = issues;
        lastProblem = `The JSON is well-formed but has these problems:\n- ${issues.join('\n- ')}`;
      } else {
        lastProblem =
          'The JSON failed validation:\n' +
          result.error.issues
            .slice(0, 20)
            .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
            .join('\n');
      }
    }
    if (attempt === 0) {
      messages.push({ role: 'assistant', content: text });
      messages.push({
        role: 'user',
        content: `${lastProblem}\nReturn the complete corrected JSON object only, following the same rules.`,
      });
    }
  }

  if (lastValid !== null) return { value: lastValid, residualIssues: lastIssues };
  throw new AiCallError('schema_mismatch', lastProblem || 'Claude output did not match the schema');
}
