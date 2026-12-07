import { Redis } from 'ioredis';
import { getRedisUrl } from './cluster.js';
import { logger } from './logger.js';

/**
 * Redis connections for cluster mode (REDIS_URL set). Never used in single-node mode.
 * Errors are logged (once per outage, never the URL: it can carry a password) and never thrown.
 */

const backoff = (attempt: number): number => Math.min(200 * 2 ** Math.min(attempt, 6), 10_000);

export const createRedisConnection = (role: string, overrides: Record<string, unknown> = {}): Redis => {
  const url = getRedisUrl();
  if (!url) throw new Error('createRedisConnection called without REDIS_URL');
  const client = new Redis(url, {
    retryStrategy: backoff,
    maxRetriesPerRequest: 1,
    // A silent (not closed) server must not hang rate-limited requests or the lease: fail the command fast.
    commandTimeout: 3_000,
    lazyConnect: false,
    ...overrides,
  });
  let down = false;
  client.on('error', (error: Error) => {
    if (!down) {
      down = true;
      logger.warn(`[Redis:${role}] connection problem (${error.message}); degrading to local-only until it recovers`);
    }
  });
  client.on('ready', () => {
    if (down) logger.info(`[Redis:${role}] recovered`);
    down = false;
  });
  return client;
};

let shared: Redis | null = null;

/** Shared command connection (rate limits, locks, publishing). Fails fast while offline. */
export const getSharedRedis = (): Redis => {
  if (!shared) shared = createRedisConnection('shared', { enableOfflineQueue: false });
  return shared;
};

export const closeSharedRedis = async (): Promise<void> => {
  const client = shared;
  shared = null;
  if (client) await client.quit().catch(() => client.disconnect());
};
