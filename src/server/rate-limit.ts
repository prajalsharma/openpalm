// Fixed-window in-memory rate limiter. Per server instance only: on a
// multi-instance deployment each instance keeps its own window, so treat the
// limit as "per instance". Good enough to stop casual flooding of
// POST /api/transactions; a shared store (e.g. Upstash) is a later upgrade.
import { HttpError } from './http';

interface Bucket {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  /** Returns seconds to wait (0 = allowed) and records the hit when allowed. */
  hit(key: string, now = Date.now()): number {
    let b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) this.sweep(now);
      b = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(key, b);
    }
    if (b.count >= this.limit) return Math.max(1, Math.ceil((b.resetAt - now) / 1000));
    b.count += 1;
    return 0;
  }

  private sweep(now: number) {
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
    if (this.buckets.size >= this.maxKeys) this.buckets.clear();
  }
}

export function clientKey(req: Request, userId?: string | null): string {
  if (userId) return `u:${userId}`;
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || req.headers.get('x-real-ip') || 'unknown';
  return `ip:${ip}`;
}

export function enforceRateLimit(limiter: RateLimiter, key: string): void {
  const wait = limiter.hit(key);
  if (wait > 0) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment.', { retryAfter: wait });
  }
}

/** POST /api/transactions: 20 reports per minute per user (or per IP when signed out). */
export const transactionReportLimiter = new RateLimiter(20, 60_000);
/** POST /api/campaigns/[id]/evidence: 20 uploads per 10 minutes per user. */
export const evidenceUploadLimiter = new RateLimiter(20, 10 * 60_000);
/** POST /v1/offers: 30 submissions per minute per IP (or user). */
export const offerSubmitLimiter = new RateLimiter(30, 60_000);
/** Public read endpoints (/v1/*, pledge-summary, verify): 120 per minute per IP. */
export const publicReadLimiter = new RateLimiter(120, 60_000);
/** POST /api/relay/attest: 10 relayed transactions per 10 minutes per IP/user (the platform pays DUST). */
export const relayLimiter = new RateLimiter(10, 10 * 60_000);
/** POST /api/campaigns/[id]/settle: 6 per 10 minutes per user. */
export const settleLimiter = new RateLimiter(6, 10 * 60_000);

// ───────── Sign-in (per IP; email links also per address) ─────────
/** POST /api/auth/wallet/nonce: 10 per minute. */
export const walletNonceLimiter = new RateLimiter(10, 60_000);
/** POST /api/auth/wallet/verify: 10 per minute. */
export const walletVerifyLimiter = new RateLimiter(10, 60_000);
/** POST /api/auth/privy: 10 per minute. */
export const privyLimiter = new RateLimiter(10, 60_000);
/** POST /api/auth/email (magic link): 5 per 10 minutes per IP, 3 per 10 minutes per address. */
export const magicLinkIpLimiter = new RateLimiter(5, 10 * 60_000);
export const magicLinkEmailLimiter = new RateLimiter(3, 10 * 60_000);
/** Account changes (link, unlink, sign out everywhere): 20 per 10 minutes per user. */
export const accountChangeLimiter = new RateLimiter(20, 10 * 60_000);
