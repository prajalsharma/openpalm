// Per-user in-memory rate limit for AI routes (fixed window). Per server instance only;
// good enough to stop accidental loops and casual abuse of the paid API.

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const AI_RATE_LIMITS = {
  campaignDraft: { limit: 10, windowMs: 10 * 60_000 },
  evidenceSummary: { limit: 20, windowMs: 10 * 60_000 },
} satisfies Record<string, RateLimitRule>;

const buckets = new Map<string, { count: number; resetAt: number }>();

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function checkRateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitDecision {
  // Opportunistic cleanup so the map cannot grow without bound.
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + rule.windowMs };
    buckets.set(key, b);
  }
  if (b.count >= rule.limit) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  b.count++;
  return { allowed: true, remaining: rule.limit - b.count, retryAfterSec: 0 };
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
