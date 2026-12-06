/**
 * Token-bucket + bounded-concurrency limiter (<= 6 req/s, max concurrency 6)
 * plus per-IP sliding window limiter for API proxy route protection.
 */
export class TokenBucketLimiter {
  private tokens: number;
  private lastRefill: number;
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(
    private readonly capacity: number = 6,
    private readonly refillPerSecond: number = 6,
    private readonly maxConcurrency: number = 6
  ) {
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  private refill(): void {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefill) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(
        this.capacity,
        this.tokens + elapsedSec * this.refillPerSecond
      );
      this.lastRefill = now;
    }
  }

  async schedule<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  private async acquire(): Promise<void> {
    while (true) {
      this.refill();
      if (this.tokens >= 1 && this.active < this.maxConcurrency) {
        this.tokens -= 1;
        this.active += 1;
        return;
      }
      await new Promise<void>((resolve) => {
        if (this.active >= this.maxConcurrency) {
          this.queue.push(resolve);
        } else {
          setTimeout(resolve, 180);
        }
      });
    }
  }
}

export const cgAuthenticatedLimiter = new TokenBucketLimiter(12, 8, 8);
export const cgPublicFallbackLimiter = new TokenBucketLimiter(1, 0.45, 2);

const ipHits = new Map<string, number[]>();

/**
 * Simple sliding-window IP limiter (default 24 analyze requests per minute per IP).
 */
export function checkIpRateLimit(
  ip: string,
  maxRequests = 24,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const recent = (ipHits.get(ip) ?? []).filter((ts) => ts > windowStart);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    ipHits.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  ipHits.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}
