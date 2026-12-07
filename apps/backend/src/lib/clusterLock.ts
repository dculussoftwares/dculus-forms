import { isClusterMode } from './cluster.js';
import { getSharedRedis } from './redisClient.js';
import { logger } from './logger.js';

const waitUntilReady = (redis: { status: string; once(event: string, cb: () => void): unknown; off(event: string, cb: () => void): unknown }, ms: number): Promise<void> =>
  new Promise((resolve) => {
    if (redis.status === 'ready') return resolve();
    const done = () => {
      clearTimeout(timer);
      redis.off('ready', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    redis.once('ready', done);
  });

/**
 * Run `fn` on at most one replica per `ttlMs`. Single-node: always runs. Cluster mode: a Redis
 * SET NX PX lease (not released, so replicas whose timers fire inside the TTL skip the run).
 * If Redis is unreachable the run is skipped (jobs are periodic; the next tick retries).
 */
export const runExclusive = async (name: string, ttlMs: number, fn: () => Promise<void> | void): Promise<boolean> => {
  if (isClusterMode()) {
    try {
      const redis = getSharedRedis();
      // The shared client fails fast while connecting; right after boot give it a moment instead of skipping.
      if (redis.status !== 'ready') await waitUntilReady(redis, 5_000);
      const acquired = await redis.set(`dculus:lock:${name}`, String(process.pid), 'PX', ttlMs, 'NX');
      if (acquired !== 'OK') return false;
    } catch (error) {
      logger.warn(`[ClusterLock] ${name}: Redis unavailable, skipping this run (${(error as Error).message})`);
      return false;
    }
  }
  await fn();
  return true;
};
