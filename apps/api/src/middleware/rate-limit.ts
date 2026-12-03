import type { Context } from 'hono';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(maxAttempts = 5, windowMs = 60_000, maxBuckets = 10_000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxBuckets = maxBuckets;
  }

  private evictIfNeeded(now: number): void {
    if (this.buckets.size < this.maxBuckets) {
      return;
    }
    for (const [k, bucket] of this.buckets.entries()) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(k);
      }
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  consume(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      if (!existing) {
        this.evictIfNeeded(now);
      }
      this.buckets.set(key, {
        count: 1,
        resetAt: now + this.windowMs,
      });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxAttempts - 1),
        retryAfterSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    if (existing.count >= this.maxAttempts) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxAttempts - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export function extractClientKey(c: Context, suffix = ''): string {
  // Cloudflare Tunnel sets CF-Connecting-IP reliably; otherwise use the rightmost
  // X-Forwarded-For entry appended by our trusted Nginx proxy (not client-spoofable [0]).
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  const xffParts = (c.req.header('x-forwarded-for') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const proxyAppendedIp = xffParts.length > 0 ? xffParts[xffParts.length - 1] : undefined;
  const ip = cfIp || proxyAppendedIp || c.req.header('x-real-ip')?.trim() || '127.0.0.1';
  return suffix ? `${ip}:${suffix}` : ip;
}
