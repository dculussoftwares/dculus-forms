import { act, renderHook } from '@testing-library/react';
import {
  LIVE_DEBOUNCE_MS,
  LIVE_POLL_MS,
  LIVE_SAFETY_POLL_MAX_MS,
  LIVE_SAFETY_POLL_MS,
  LIVE_STALE_MS,
  LIVE_SETTLE_MS,
  LIVE_STORAGE_KEY,
  useLiveInsights,
} from '../useLiveInsights';

interface Observer {
  next: (v: unknown) => void;
  error: (e: unknown) => void;
  complete: () => void;
}
const observers: Observer[] = [];
const unsubscribes: jest.Mock[] = [];
const subscribeCalls: unknown[] = [];

jest.mock('@apollo/client', () => ({ gql: () => ({ kind: 'Document' }) }));
jest.mock('@apollo/client/react', () => ({
  useApolloClient: () => mockClient,
}));
const mockClient = {
  subscribe: (opts: unknown) => {
    subscribeCalls.push(opts);
    return {
      subscribe: (observer: Observer) => {
        observers.push(observer);
        const unsubscribe = jest.fn();
        unsubscribes.push(unsubscribe);
        return { unsubscribe };
      },
    };
  },
};

const event = (totalResponses: number) => ({ data: { fieldAnalyticsUpdated: { formId: 'f1', totalResponses, responseId: 'r' } } });
const last = () => observers[observers.length - 1];

let visibility: 'visible' | 'hidden' = 'visible';
const setVisibility = (v: 'visible' | 'hidden') => {
  visibility = v;
  document.dispatchEvent(new Event('visibilitychange'));
};

const setup = (shownTotal = 5) => {
  const refetch = jest.fn();
  const hook = renderHook(({ shown }) => useLiveInsights({ formId: 'f1', refetch, shownTotal: shown }), { initialProps: { shown: shownTotal } });
  return { refetch, ...hook };
};

beforeEach(() => {
  jest.useFakeTimers();
  observers.length = 0;
  unsubscribes.length = 0;
  subscribeCalls.length = 0;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  window.localStorage.clear();
});
afterEach(() => jest.useRealTimers());

describe('useLiveInsights', () => {
  it('subscribes for the form and debounces a burst of events into one refetch', () => {
    const { refetch } = setup();
    expect(subscribeCalls).toEqual([expect.objectContaining({ variables: { formId: 'f1' } })]);
    act(() => { last().next(event(6)); });
    act(() => { jest.advanceTimersByTime(LIVE_DEBOUNCE_MS - 100); });
    act(() => { last().next(event(7)); });
    act(() => { jest.advanceTimersByTime(LIVE_DEBOUNCE_MS - 100); });
    expect(refetch).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(150); });
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('reports live once connected', () => {
    const { result } = setup();
    expect(result.current.status).toBe('connecting');
    act(() => { jest.advanceTimersByTime(LIVE_SETTLE_MS); });
    expect(result.current.status).toBe('live');
  });

  it('falls back to polling every 15s with a reconnecting status when the socket errors, and retries the subscription', () => {
    const { result, refetch } = setup();
    act(() => { last().error(new Error('socket closed')); });
    expect(result.current.status).toBe('reconnecting');
    expect(refetch).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(LIVE_POLL_MS); });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(subscribeCalls).toHaveLength(2); // retried
    act(() => { last().error(new Error('still down')); });
    act(() => { jest.advanceTimersByTime(LIVE_POLL_MS); });
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('treats a server-side close as a disconnect, and stops polling once the retry holds', () => {
    const { result, refetch } = setup();
    act(() => { last().complete(); });
    expect(result.current.status).toBe('reconnecting');
    act(() => { jest.advanceTimersByTime(LIVE_POLL_MS); });
    act(() => { jest.advanceTimersByTime(LIVE_SETTLE_MS); }); // the retried socket survived
    expect(result.current.status).toBe('live');
    const calls = refetch.mock.calls.length;
    // The 15s reconnect cadence is gone; only the 30s safety net remains (one poll per 30s).
    act(() => { jest.advanceTimersByTime(LIVE_POLL_MS * 2); });
    expect(refetch.mock.calls.length - calls).toBeLessThanOrEqual(1);
  });

  it('pausing unsubscribes, persists the choice, and resuming resubscribes', () => {
    const { result } = setup();
    act(() => result.current.setEnabled(false));
    expect(unsubscribes[0]).toHaveBeenCalled();
    expect(result.current.status).toBe('paused');
    expect(window.localStorage.getItem(LIVE_STORAGE_KEY)).toBe('off');
    act(() => result.current.setEnabled(true));
    expect(subscribeCalls).toHaveLength(2);
    expect(window.localStorage.getItem(LIVE_STORAGE_KEY)).toBe('on');
  });

  it('catches up once when resumed after a manual pause (but not on first mount)', () => {
    const { result, refetch } = setup();
    expect(refetch).not.toHaveBeenCalled();
    act(() => result.current.setEnabled(false));
    act(() => result.current.setEnabled(true));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('starts paused when the stored preference is off', () => {
    window.localStorage.setItem(LIVE_STORAGE_KEY, 'off');
    const { result } = setup();
    expect(result.current.enabled).toBe(false);
    expect(subscribeCalls).toHaveLength(0);
  });

  it('drops the subscription while the tab is hidden and catches up once when visible again', () => {
    const { refetch } = setup();
    act(() => setVisibility('hidden'));
    expect(unsubscribes[0]).toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
    act(() => setVisibility('visible'));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(subscribeCalls).toHaveLength(2);
  });

  it('holds events while editing/scrolled away, counts new responses, and flushes on release or on demand', () => {
    const { result, refetch, rerender } = setup(5);
    act(() => result.current.setHold(true));
    act(() => { last().next(event(8)); });
    act(() => { jest.advanceTimersByTime(LIVE_DEBOUNCE_MS * 2); });
    expect(refetch).not.toHaveBeenCalled();
    expect(result.current.pendingNew).toBe(3);

    act(() => result.current.flush());
    expect(refetch).toHaveBeenCalledTimes(1);
    rerender({ shown: 8 });
    expect(result.current.pendingNew).toBe(0);

    act(() => { last().next(event(9)); });
    act(() => result.current.setHold(false));
    act(() => { jest.advanceTimersByTime(LIVE_DEBOUNCE_MS); });
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = setup();
    unmount();
    expect(unsubscribes[0]).toHaveBeenCalled();
  });

  describe('safety-net polling and staleness', () => {
    const flushPromises = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

    it('polls every 30s even while the socket looks healthy, and a poll refreshes lastUpdatedAt', async () => {
      const { result, refetch } = setup();
      act(() => { jest.advanceTimersByTime(LIVE_SETTLE_MS); });
      expect(result.current.status).toBe('live');
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(1);
      expect(result.current.stale).toBe(false);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(2);
    });

    it('does not poll while the tab is hidden and resumes on visibility', async () => {
      const { refetch } = setup();
      act(() => setVisibility('hidden'));
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS * 3); });
      expect(refetch).not.toHaveBeenCalled();
      act(() => setVisibility('visible')); // one catch-up refetch
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(2);
    });

    it('never overlaps requests: waits for the in-flight refetch', async () => {
      let resolve!: () => void;
      const refetch = jest.fn(() => new Promise<void>((r) => { resolve = r; }));
      renderHook(() => useLiveInsights({ formId: 'f1', refetch, shownTotal: 0 }));
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      expect(refetch).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS * 0 + 1); });
      await act(async () => { resolve(); await Promise.resolve(); });
      await flushPromises();
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      expect(refetch).toHaveBeenCalledTimes(2);
    });

    it('backs off exponentially after failures and resets after a success', async () => {
      let fail = true;
      const refetch = jest.fn(() => (fail ? Promise.reject(new Error('net')) : Promise.resolve()));
      renderHook(() => useLiveInsights({ formId: 'f1', refetch, shownTotal: 0 }));
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); }); // next delay is 60s
      expect(refetch).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(2);
      fail = false;
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS * 4); });
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(3);
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS); }); // reset to 30s
      await flushPromises();
      expect(refetch).toHaveBeenCalledTimes(4);
      expect(LIVE_SAFETY_POLL_MAX_MS).toBeGreaterThan(LIVE_SAFETY_POLL_MS);
    });

    it('turns stale when no event or successful poll arrives for the threshold, and recovers on an event', async () => {
      const refetch = jest.fn(() => Promise.reject(new Error('net')));
      const { result } = renderHook(() => useLiveInsights({ formId: 'f1', refetch, shownTotal: 0 }));
      act(() => { jest.advanceTimersByTime(LIVE_SETTLE_MS); });
      expect(result.current.stale).toBe(false);
      await act(async () => { jest.advanceTimersByTime(LIVE_STALE_MS + 10_000); });
      expect(result.current.status).toBe('live');
      expect(result.current.stale).toBe(true);
      act(() => { last().next(event(1)); });
      expect(result.current.stale).toBe(false);
    });

    it('is stale immediately when the socket is down, and not stale while paused', () => {
      const { result } = setup();
      act(() => { last().error(new Error('closed')); });
      expect(result.current.stale).toBe(true);
      act(() => result.current.setEnabled(false));
      expect(result.current.stale).toBe(false);
    });

    it('cancels the safety poll on unmount', async () => {
      const { unmount, refetch } = setup();
      unmount();
      await act(async () => { jest.advanceTimersByTime(LIVE_SAFETY_POLL_MS * 3); });
      expect(refetch).not.toHaveBeenCalled();
    });
  });
});
