interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class MemoryLruCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }
}

export const TTL_MS = {
  PRICE: 60 * 1000,
  PRICE_TICK: 25 * 1000,
  POOLS: 10 * 60 * 1000,
  TOKEN_INFO: 15 * 60 * 1000,
  OHLCV: 60 * 60 * 1000,
  TRADES: 5 * 60 * 1000,
  SOLANA_BALANCE: 30 * 1000,
} as const;

export const sharedCache = new MemoryLruCache(800);
