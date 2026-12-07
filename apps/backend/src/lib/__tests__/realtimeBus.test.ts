import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { InMemoryBus, getRealtimeBus, closeRealtimeBus, setRealtimeBusForTests } from '../realtimeBus.js';

afterEach(async () => {
  delete process.env.REDIS_URL;
  setRealtimeBusForTests(null);
});

describe('InMemoryBus', () => {
  it('delivers to every subscriber of the channel only', async () => {
    const bus = new InMemoryBus();
    const a = vi.fn();
    const b = vi.fn();
    const other = vi.fn();
    await bus.subscribe('c', a);
    await bus.subscribe('c', b);
    await bus.subscribe('x', other);
    await bus.publish('c', 'hi');
    expect(a).toHaveBeenCalledWith('hi');
    expect(b).toHaveBeenCalledWith('hi');
    expect(other).not.toHaveBeenCalled();
  });

  it('unsubscribe stops delivery; a throwing handler does not break others', async () => {
    const bus = new InMemoryBus();
    const ok = vi.fn();
    const off = await bus.subscribe('c', ok);
    await bus.subscribe('c', () => {
      throw new Error('boom');
    });
    await bus.publish('c', '1');
    await off();
    await bus.publish('c', '2');
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe('getRealtimeBus', () => {
  it('is an in-memory singleton when REDIS_URL is unset', async () => {
    const bus = getRealtimeBus();
    expect(bus).toBeInstanceOf(InMemoryBus);
    expect(getRealtimeBus()).toBe(bus);
    await closeRealtimeBus();
    expect(getRealtimeBus()).not.toBe(bus);
  });
});
