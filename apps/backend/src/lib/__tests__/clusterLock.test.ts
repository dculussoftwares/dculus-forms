import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

const redis = Object.assign(new EventEmitter(), { status: 'connecting', set: vi.fn() });
vi.mock('../redisClient.js', () => ({ getSharedRedis: () => redis }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { runExclusive } from '../clusterLock.js';

describe('runExclusive', () => {
  beforeEach(() => {
    process.env.REDIS_URL = 'redis://fake:6379';
    redis.status = 'connecting';
    redis.set.mockReset().mockResolvedValue('OK');
  });
  afterEach(() => {
    delete process.env.REDIS_URL;
  });

  it('single-node: runs without touching Redis', async () => {
    delete process.env.REDIS_URL;
    const fn = vi.fn();
    expect(await runExclusive('job', 1000, fn)).toBe(true);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('cluster: waits for the connection right after boot instead of skipping the run', async () => {
    const fn = vi.fn();
    const run = runExclusive('job', 1000, fn);
    setTimeout(() => {
      redis.status = 'ready';
      redis.emit('ready');
    }, 20);
    expect(await run).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('cluster: skips when another replica holds the lease', async () => {
    redis.status = 'ready';
    redis.set.mockResolvedValue(null);
    const fn = vi.fn();
    expect(await runExclusive('job', 1000, fn)).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });
});
