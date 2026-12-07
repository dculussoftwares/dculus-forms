import type { Store, Options, IncrementResponse } from 'express-rate-limit';
import { isClusterMode } from './cluster.js';
import { getSharedRedis } from './redisClient.js';
import { logger } from './logger.js';

/**
 * express-rate-limit store backed by Redis (INCR + PEXPIRE) so limits are cluster-wide.
 * Fails open to a local fixed-window counter while Redis is unreachable.
 */
export class RedisRateLimitStore implements Store {
  localKeys = false;
  private windowMs = 60_000;
  private local = new Map<string, { hits: number; resetAt: number }>();
  private warned = false;

  constructor(private readonly keyPrefix: string) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private fallback(key: string): IncrementResponse {
    const now = Date.now();
    let entry = this.local.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.local.size > 20_000) this.local.clear();
      entry = { hits: 0, resetAt: now + this.windowMs };
      this.local.set(key, entry);
    }
    entry.hits += 1;
    return { totalHits: entry.hits, resetTime: new Date(entry.resetAt) };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const redisKey = `${this.keyPrefix}${key}`;
    try {
      const results = await getSharedRedis().multi().incr(redisKey).pttl(redisKey).exec();
      const hits = Number(results?.[0]?.[1]);
      let ttl = Number(results?.[1]?.[1]);
      if (!Number.isFinite(hits)) throw new Error('unexpected redis reply');
      if (!(ttl > 0)) {
        await getSharedRedis().pexpire(redisKey, this.windowMs);
        ttl = this.windowMs;
      }
      this.warned = false;
      return { totalHits: hits, resetTime: new Date(Date.now() + ttl) };
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        logger.warn(`[RateLimit] Redis unavailable (${(error as Error).message}); using per-replica counters`);
      }
      return this.fallback(key);
    }
  }

  async decrement(key: string): Promise<void> {
    try {
      await getSharedRedis().decr(`${this.keyPrefix}${key}`);
    } catch {
      const entry = this.local.get(key);
      if (entry && entry.hits > 0) entry.hits -= 1;
    }
  }

  async resetKey(key: string): Promise<void> {
    this.local.delete(key);
    try {
      await getSharedRedis().del(`${this.keyPrefix}${key}`);
    } catch {
      /* ignore */
    }
  }
}

/** Spread into a rateLimit() options object: {} in single-node mode, {store} in cluster mode. */
export const clusterRateLimitStore = (name: string): { store?: Store } =>
  isClusterMode() ? { store: new RedisRateLimitStore(`dculus:rl:${name}:`) } : {};

/**
 * better-auth `rateLimit.customStorage` (cluster mode only; undefined otherwise).
 * rule.window is in seconds.
 */
export const betterAuthClusterRateLimitStorage = ():
  | { consume: (key: string, rule: { window: number; max: number }) => Promise<{ allowed: boolean; retryAfter: number | null }> }
  | undefined => {
  if (!isClusterMode()) return undefined;
  const local = new Map<string, { hits: number; resetAt: number }>();
  return {
    consume: async (key, rule) => {
      const redisKey = `dculus:rl:auth:${key}`;
      let hits: number;
      try {
        const redis = getSharedRedis();
        hits = await redis.incr(redisKey);
        if (hits === 1 || (await redis.pttl(redisKey)) < 0) await redis.pexpire(redisKey, rule.window * 1000);
      } catch {
        const now = Date.now();
        let entry = local.get(key);
        if (!entry || entry.resetAt <= now) {
          if (local.size > 20_000) local.clear();
          local.set(key, (entry = { hits: 0, resetAt: now + rule.window * 1000 }));
        }
        hits = ++entry.hits;
      }
      return hits <= rule.max ? { allowed: true, retryAfter: null } : { allowed: false, retryAfter: rule.window };
    },
  };
};
