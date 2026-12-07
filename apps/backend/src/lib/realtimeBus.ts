import type { Redis } from 'ioredis';
import { isClusterMode } from './cluster.js';
import { createRedisConnection, getSharedRedis } from './redisClient.js';
import { logger } from './logger.js';

/**
 * Tiny cross-replica message bus. Single-node (default): in-memory, same-process only.
 * Cluster mode (REDIS_URL): Redis pub/sub. Messages are best effort and at-most-once:
 * publishing never throws, and a Redis outage degrades to "this replica only".
 * Redis delivers a replica its own messages too; senders that already handled an event
 * locally include an origin id in the message and ignore their own echo.
 */
export interface RealtimeBus {
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: (message: string) => void): Promise<() => Promise<void> | void>;
  close(): Promise<void>;
}

const safeCall = (channel: string, handler: (message: string) => void, message: string): void => {
  try {
    handler(message);
  } catch (error) {
    logger.warn(`[RealtimeBus] handler for ${channel} threw`, error);
  }
};

export class InMemoryBus implements RealtimeBus {
  private handlers = new Map<string, Set<(message: string) => void>>();

  async publish(channel: string, message: string): Promise<void> {
    for (const handler of [...(this.handlers.get(channel) ?? [])]) safeCall(channel, handler, message);
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<() => void> {
    let set = this.handlers.get(channel);
    if (!set) this.handlers.set(channel, (set = new Set()));
    set.add(handler);
    return () => {
      const current = this.handlers.get(channel);
      current?.delete(handler);
      if (current && current.size === 0) this.handlers.delete(channel);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}

export class RedisBus implements RealtimeBus {
  private pub: Redis | null = null;
  private sub: Redis | null = null;
  private subscribed = new Set<string>();
  private handlers = new Map<string, Set<(message: string) => void>>();
  private warnedPublish = false;

  private getSub(): Redis {
    if (!this.sub) {
      const sub = createRedisConnection('bus-sub');
      sub.on('message', (channel: string, message: string) => {
        for (const handler of [...(this.handlers.get(channel) ?? [])]) safeCall(channel, handler, message);
      });
      // ioredis resubscribes on reconnect by itself; this is a belt-and-braces re-issue.
      sub.on('ready', () => {
        const channels = [...this.handlers.keys()];
        if (channels.length > 0) sub.subscribe(...channels).catch(() => {});
      });
      this.sub = sub;
    }
    return this.sub;
  }

  async publish(channel: string, message: string): Promise<void> {
    try {
      this.pub ??= getSharedRedis();
      await this.pub.publish(channel, message);
      this.warnedPublish = false;
    } catch (error) {
      if (!this.warnedPublish) {
        this.warnedPublish = true;
        logger.warn(`[RealtimeBus] publish to ${channel} failed (${(error as Error).message}); local-only until Redis recovers`);
      }
    }
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<() => Promise<void>> {
    let set = this.handlers.get(channel);
    if (!set) this.handlers.set(channel, (set = new Set()));
    set.add(handler);
    // Re-issue SUBSCRIBE on every call while the channel is not confirmed (SUBSCRIBE is idempotent), so one
    // rejected command cannot leave the channel deaf until the next reconnect.
    if (!this.subscribed.has(channel)) {
      await this.getSub()
        .subscribe(channel)
        .then(() => void this.subscribed.add(channel))
        .catch((e: Error) => logger.warn(`[RealtimeBus] subscribe ${channel} failed: ${e.message}`));
    }
    return async () => {
      const current = this.handlers.get(channel);
      current?.delete(handler);
      if (current && current.size === 0) {
        this.handlers.delete(channel);
        this.subscribed.delete(channel);
        await this.sub?.unsubscribe(channel).catch(() => {});
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    this.subscribed.clear();
    const sub = this.sub;
    this.sub = null;
    if (sub) await sub.quit().catch(() => sub.disconnect());
    // The shared command connection is closed via closeSharedRedis().
  }
}

let bus: RealtimeBus | null = null;

/** Lazy process-wide bus: Redis in cluster mode, in-memory otherwise. */
export const getRealtimeBus = (): RealtimeBus => {
  if (!bus) bus = isClusterMode() ? new RedisBus() : new InMemoryBus();
  return bus;
};

export const closeRealtimeBus = async (): Promise<void> => {
  const current = bus;
  bus = null;
  await current?.close();
};

/** Test hook: install a fake bus (or null to reset). */
export const setRealtimeBusForTests = (replacement: RealtimeBus | null): void => {
  bus = replacement;
};
