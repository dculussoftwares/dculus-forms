/**
 * Small typed in-process pub/sub with a per-topic throttle, used for live Field Insights.
 *
 * `publish(topic)` is coalesced: the first call fires immediately (leading edge); further calls
 * inside `intervalMs` collapse into a single trailing delivery. Payloads are produced by
 * `buildPayload(topic, hint)` at delivery time, so a burst of submissions yields one event
 * carrying the latest total. Per-process only: with several replicas each one serves the
 * subscribers connected to it from its own publishes (best effort).
 */
export interface ThrottledPubSubOptions<T, H> {
  intervalMs?: number;
  buildPayload: (topic: string, hint: H | undefined) => Promise<T | null>;
  /** Injectable for tests. */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface TopicState<H> {
  lastSentAt: number;
  timer: unknown | null;
  pendingHint: H | undefined;
  pending: boolean;
  flushing: boolean;
}

export interface ThrottledPubSub<T, H> {
  publish: (topic: string, hint?: H) => void;
  subscribe: (topic: string) => AsyncGenerator<T, void, undefined>;
  listenerCount: (topic: string) => number;
  /** Drop timers and end every subscription (shutdown / tests). */
  close: () => void;
}

export function createThrottledPubSub<T, H = undefined>(options: ThrottledPubSubOptions<T, H>): ThrottledPubSub<T, H> {
  const intervalMs = options.intervalMs ?? 1000;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  const listeners = new Map<string, Set<(value: T) => void>>();
  const closers = new Set<() => void>();
  const states = new Map<string, TopicState<H>>();

  const deliver = async (topic: string): Promise<void> => {
    const state = states.get(topic);
    if (!state) return;
    const hint = state.pendingHint;
    state.pending = false;
    state.pendingHint = undefined;
    state.timer = null;
    state.lastSentAt = now();
    const subs = listeners.get(topic);
    if (!subs || subs.size === 0) {
      states.delete(topic);
      return;
    }
    try {
      const payload = await options.buildPayload(topic, hint);
      if (payload !== null) for (const fn of [...(listeners.get(topic) ?? [])]) fn(payload);
    } catch {
      // A failed payload build must never break publishers; the next publish retries.
    }
  };

  const publish = (topic: string, hint?: H): void => {
    // Nobody listening on this process: skip all work (no DB count).
    if (!listeners.get(topic)?.size) return;
    let state = states.get(topic);
    if (!state) {
      state = { lastSentAt: Number.NEGATIVE_INFINITY, timer: null, pendingHint: undefined, pending: false, flushing: false };
      states.set(topic, state);
    }
    if (state.timer !== null) {
      state.pending = true;
      state.pendingHint = hint ?? state.pendingHint;
      return;
    }
    const elapsed = now() - state.lastSentAt;
    if (elapsed >= intervalMs) {
      state.pendingHint = hint;
      void deliver(topic);
      return;
    }
    state.pending = true;
    state.pendingHint = hint;
    state.timer = setTimer(() => void deliver(topic), intervalMs - elapsed);
  };

  /**
   * Hand-written iterator (not an async generator): graphql-ws calls `return()` on complete/close,
   * and a generator would queue that behind its pending `next()`, leaking the listener until the
   * next event. Here `return()` takes effect immediately and resolves any pending `next()`.
   */
  function subscribe(topic: string): AsyncGenerator<T, void, undefined> {
    let latest: { value: T } | null = null;
    let closed = false;
    let waiting: ((r: IteratorResult<T, void>) => void) | null = null;
    const done: IteratorResult<T, void> = { value: undefined, done: true };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      closers.delete(closer);
      const current = listeners.get(topic);
      current?.delete(listener);
      if (current && current.size === 0) {
        listeners.delete(topic);
        const state = states.get(topic);
        if (state?.timer != null) clearTimer(state.timer);
        states.delete(topic);
      }
      const resolve = waiting;
      waiting = null;
      latest = null;
      resolve?.(done);
    };
    const listener = (value: T) => {
      if (closed) return;
      if (waiting) {
        const resolve = waiting;
        waiting = null;
        resolve({ value, done: false });
      } else {
        // Keep only the freshest event: consumers only care about the latest total.
        latest = { value };
      }
    };
    const closer = () => cleanup();

    let set = listeners.get(topic);
    if (!set) listeners.set(topic, (set = new Set()));
    set.add(listener);
    closers.add(closer);

    const iterator: AsyncGenerator<T, void, undefined> = {
      next: () => {
        if (closed) return Promise.resolve(done);
        if (latest) {
          const { value } = latest;
          latest = null;
          return Promise.resolve({ value, done: false });
        }
        return new Promise((resolve) => {
          waiting = resolve;
        });
      },
      return: () => {
        cleanup();
        return Promise.resolve(done);
      },
      throw: (error: unknown) => {
        cleanup();
        return Promise.reject(error);
      },
      [Symbol.asyncIterator]() {
        return iterator;
      },
      [Symbol.asyncDispose]: async () => {
        cleanup();
      },
    } as AsyncGenerator<T, void, undefined>;
    return iterator;
  }

  return {
    publish,
    subscribe,
    listenerCount: (topic) => listeners.get(topic)?.size ?? 0,
    close: () => {
      for (const state of states.values()) if (state.timer != null) clearTimer(state.timer);
      states.clear();
      for (const closer of [...closers]) closer();
    },
  };
}
