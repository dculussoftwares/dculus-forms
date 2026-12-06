import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createThrottledPubSub } from '../throttledPubSub.js';

describe('createThrottledPubSub', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    let total = 0;
    const pubsub = createThrottledPubSub<{ total: number; hint?: string }, string>({
      intervalMs: 1000,
      buildPayload: async (_topic, hint) => ({ total: ++total, hint }),
    });
    const received: Array<{ total: number; hint?: string }> = [];
    const gen = pubsub.subscribe('form-1');
    const pump = (async () => {
      for await (const v of gen) received.push(v);
    })();
    return { pubsub, received, pump };
  };

  it('delivers the first publish immediately and coalesces a burst into one trailing event', async () => {
    const { pubsub, received } = setup();
    await vi.advanceTimersByTimeAsync(0); // let the subscriber register
    pubsub.publish('form-1', 'a');
    await vi.advanceTimersByTimeAsync(10);
    expect(received).toHaveLength(1);

    pubsub.publish('form-1', 'b');
    pubsub.publish('form-1', 'c');
    pubsub.publish('form-1', 'd');
    await vi.advanceTimersByTimeAsync(500);
    expect(received).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(received).toHaveLength(2);
    expect(received[1].hint).toBe('d');
    pubsub.close();
  });

  it('does no work without listeners', async () => {
    const buildPayload = vi.fn(async () => ({ ok: true }));
    const pubsub = createThrottledPubSub<{ ok: boolean }, undefined>({ buildPayload });
    pubsub.publish('nobody');
    await vi.advanceTimersByTimeAsync(2000);
    expect(buildPayload).not.toHaveBeenCalled();
  });

  it('isolates topics and cleans up on unsubscribe', async () => {
    const { pubsub, received } = setup();
    await vi.advanceTimersByTimeAsync(0);
    expect(pubsub.listenerCount('form-1')).toBe(1);
    pubsub.publish('form-2');
    await vi.advanceTimersByTimeAsync(10);
    expect(received).toHaveLength(0);
    pubsub.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(pubsub.listenerCount('form-1')).toBe(0);
  });

  it('survives a failing payload builder', async () => {
    const pubsub = createThrottledPubSub<{ ok: boolean }, undefined>({
      buildPayload: async () => {
        throw new Error('db down');
      },
    });
    const gen = pubsub.subscribe('t');
    void gen.next();
    await vi.advanceTimersByTimeAsync(0);
    expect(() => pubsub.publish('t')).not.toThrow();
    await vi.advanceTimersByTimeAsync(10);
    pubsub.close();
  });

  it('return() with no events removes the listener at once and resolves a pending next()', async () => {
    const pubsub = createThrottledPubSub<{ ok: boolean }, undefined>({ buildPayload: async () => ({ ok: true }) });
    const it = pubsub.subscribe('t');
    expect(pubsub.listenerCount('t')).toBe(1);
    const pending = it.next();
    await it.return(undefined);
    expect(pubsub.listenerCount('t')).toBe(0);
    await expect(pending).resolves.toEqual({ value: undefined, done: true });
    await expect(it.next()).resolves.toEqual({ value: undefined, done: true });
  });
});
