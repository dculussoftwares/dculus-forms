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

  async function* subscribe(topic: string): AsyncGenerator<T, void, undefined> {
    const queue: T[] = [];
    let wake: (() => void) | null = null;
    let closed = false;
    const listener = (value: T) => {
      // Keep only the freshest event: consumers only care about the latest total.
      queue.length = 0;
      queue.push(value);
      wake?.();
    };
    const closer = () => {
      closed = true;
      wake?.();
    };
    let set = listeners.get(topic);
    if (!set) listeners.set(topic, (set = new Set()));
    set.add(listener);
    closers.add(closer);
    try {
      while (!closed) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => (wake = resolve));
          wake = null;
          continue;
        }
        yield queue.shift() as T;
      }
    } finally {
      closers.delete(closer);
      const current = listeners.get(topic);
      current?.delete(listener);
      if (current && current.size === 0) {
        listeners.delete(topic);
        const state = states.get(topic);
        if (state?.timer != null) clearTimer(state.timer);
        states.delete(topic);
      }
    }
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
