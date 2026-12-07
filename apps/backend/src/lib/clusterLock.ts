import { isClusterMode } from './cluster.js';
import { getSharedRedis } from './redisClient.js';
import { logger } from './logger.js';

/**
 * Run `fn` on at most one replica per `ttlMs`. Single-node: always runs. Cluster mode: a Redis
 * SET NX PX lease (not released, so replicas whose timers fire inside the TTL skip the run).
 * If Redis is unreachable the run is skipped (jobs are periodic; the next tick retries).
 */
export const runExclusive = async (name: string, ttlMs: number, fn: () => Promise<void> | void): Promise<boolean> => {
  if (isClusterMode()) {
    try {
      const acquired = await getSharedRedis().set(`dculus:lock:${name}`, String(process.pid), 'PX', ttlMs, 'NX');
      if (acquired !== 'OK') return false;
    } catch (error) {
      logger.warn(`[ClusterLock] ${name}: Redis unavailable, skipping this run (${(error as Error).message})`);
      return false;
    }
  }
  await fn();
  return true;
};
