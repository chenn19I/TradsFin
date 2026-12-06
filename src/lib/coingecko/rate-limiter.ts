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

const MAX_TRACKED_IPS = 2000;
const ipHits = new Map<string, number[]>();
let opsSincePrune = 0;

function pruneExpiredIps(now: number, windowMs: number): void {
  const cutoff = now - windowMs;
  for (const [key, timestamps] of ipHits.entries()) {
    const active = timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      ipHits.delete(key);
    } else if (active.length !== timestamps.length) {
      ipHits.set(key, active);
    }
  }
}

/**
 * Simple bounded sliding-window IP limiter (default 24 analyze requests per minute per IP).
 * Caps tracked IPs to MAX_TRACKED_IPS to prevent OOM DoS under spoofed header floods.
 */
export function checkIpRateLimit(
  ip: string,
  maxRequests = 24,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  opsSincePrune += 1;

  if (opsSincePrune >= 100 || ipHits.size > MAX_TRACKED_IPS) {
    opsSincePrune = 0;
    pruneExpiredIps(now, windowMs);
  }

  const normalizedIp = ip.slice(0, 64) || "127.0.0.1";
  const recent = (ipHits.get(normalizedIp) ?? []).filter(
    (ts) => ts > windowStart
  );

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + windowMs - now) / 1000)
    );
    ipHits.delete(normalizedIp);
    ipHits.set(normalizedIp, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  ipHits.delete(normalizedIp);
  ipHits.set(normalizedIp, recent);

  while (ipHits.size > MAX_TRACKED_IPS) {
    const oldestKey = ipHits.keys().next().value;
    if (oldestKey === undefined) break;
    ipHits.delete(oldestKey);
  }

  return { allowed: true, retryAfterSec: 0 };
}
