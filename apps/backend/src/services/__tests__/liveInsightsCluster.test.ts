import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../repositories/responseRepository.js', () => ({
  responseRepository: { listByForm: vi.fn().mockResolvedValue([{ id: 'r', metadata: null }]) },
}));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { InMemoryBus, setRealtimeBusForTests } from '../../lib/realtimeBus.js';
import { liveInsightsPubSub, notifyFormInsightsChanged, INSIGHTS_BUS_CHANNEL, INSIGHTS_ORIGIN_ID } from '../liveInsightsPubSub.js';

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('live insights across replicas', () => {
  let bus: InMemoryBus;
  beforeEach(() => {
    process.env.REDIS_URL = 'redis://fake:6379';
    bus = new InMemoryBus();
    setRealtimeBusForTests(bus);
  });
  afterEach(() => {
    liveInsightsPubSub.close();
    delete process.env.REDIS_URL;
    setRealtimeBusForTests(null);
  });

  it('a message from another replica reaches a local subscriber', async () => {
    const iterator = liveInsightsPubSub.subscribe('f1');
    await flush();
    const next = iterator.next();
    await bus.publish(INSIGHTS_BUS_CHANNEL, JSON.stringify({ o: 'other-replica', f: 'f1', r: 'resp1' }));
    const { value } = await next;
    expect(value).toMatchObject({ formId: 'f1', totalResponses: 1, responseId: 'resp1' });
    await iterator.return(undefined);
  });

  it('delivers a local notify exactly once (echo of own origin ignored)', async () => {
    const iterator = liveInsightsPubSub.subscribe('f2');
    await flush();
    const seen: unknown[] = [];
    void (async () => {
      for await (const v of iterator) seen.push(v);
    })();
    notifyFormInsightsChanged('f2', 'a');
    await flush();
    expect(seen).toHaveLength(1);
    await iterator.return(undefined);
  });

  it('publishes a tiny payload on the bus in cluster mode', async () => {
    const spy = vi.fn();
    await bus.subscribe(INSIGHTS_BUS_CHANNEL, spy);
    notifyFormInsightsChanged('f3', 'r9');
    await flush();
    expect(JSON.parse(spy.mock.calls[0][0])).toEqual({ o: INSIGHTS_ORIGIN_ID, f: 'f3', r: 'r9' });
  });

  it('single-node mode publishes nothing on the bus', async () => {
    delete process.env.REDIS_URL;
    const spy = vi.fn();
    await bus.subscribe(INSIGHTS_BUS_CHANNEL, spy);
    notifyFormInsightsChanged('f4');
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('public live stream revalidation', () => {
  it('ends an open public stream when its token stops resolving (missed revocation broadcast)', async () => {
    vi.useFakeTimers();
    const { formRepository } = await import('../../repositories/index.js');
    const findUnique = vi.spyOn(formRepository, 'findUnique');
    findUnique.mockResolvedValue({ id: 'f9', title: 't', formSchema: {}, liveResultsEnabled: false, deletedAt: null } as never);
    const { subscribePublicLiveUpdates, PUBLIC_LIVE_REVALIDATE_MS } = await import('../liveInsightsService.js');
    const stream = subscribePublicLiveUpdates('f9', 'a'.repeat(43));
    const next = stream.next();
    await vi.advanceTimersByTimeAsync(PUBLIC_LIVE_REVALIDATE_MS + 5);
    expect((await next).done).toBe(true);
    vi.useRealTimers();
    findUnique.mockRestore();
  });
});
