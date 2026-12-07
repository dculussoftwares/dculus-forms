/**
 * Live updates for the Insights board.
 *
 * Subscribes to `fieldAnalyticsUpdated` (graphql-ws, events already coalesced to <= 1/sec per form
 * by the backend) while the page is visible and live mode is on. Events are debounced and trigger
 * `refetch`, which the caller points at only the queries currently on screen.
 *
 * If the socket errors or closes, the hook falls back to polling every 15s (status "reconnecting")
 * and re-attempts the subscription on every poll. While `hold` is set (the user is editing the
 * layout or has scrolled away) events do not refetch; they are counted so the UI can offer a
 * "+N new responses" chip, and are flushed when the hold ends or the chip is used.
 *
 * Safety net: a socket can look healthy while sitting on a backend replica that never sees the
 * submit event, so even when connected the hook refetches every ~30s (visible tab only, never
 * overlapping, exponential back-off after failures). `lastUpdatedAt` records the last socket event
 * or successful refetch; `stale` turns on when nothing has arrived for LIVE_STALE_MS, or the socket
 * is down.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';

export const FIELD_ANALYTICS_UPDATED: TypedDocumentNode<
  { fieldAnalyticsUpdated: { formId: string; totalResponses: number; responseId?: string | null } },
  { formId: string }
> = gql`
  subscription FieldAnalyticsUpdated($formId: ID!) {
    fieldAnalyticsUpdated(formId: $formId) {
      formId
      totalResponses
      responseId
    }
  }
`;

export const LIVE_STORAGE_KEY = 'dculus.insights.live';
export const LIVE_DEBOUNCE_MS = 500;
export const LIVE_POLL_MS = 15_000;
/** Heartbeat refetch while the socket looks healthy. */
export const LIVE_SAFETY_POLL_MS = 30_000;
export const LIVE_SAFETY_POLL_MAX_MS = 300_000;
/** No socket event or successful poll for this long means the numbers may be stale. */
export const LIVE_STALE_MS = 75_000;
const CLOCK_TICK_MS = 10_000;
/** A subscription that has not errored within this window is considered connected. */
export const LIVE_SETTLE_MS = 2_000;

export type LiveStatus = 'connecting' | 'live' | 'reconnecting' | 'paused';

const readStored = (): boolean => {
  try {
    return window.localStorage.getItem(LIVE_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

const isPageVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

interface Options {
  formId: string;
  /** Refetch whatever is on screen. */
  refetch: () => void | Promise<unknown>;
  /** Total responses currently displayed, to size the "+N new" chip. */
  shownTotal: number;
}

export const useLiveInsights = ({ formId, refetch, shownTotal }: Options) => {
  const client = useApolloClient();
  const [enabled, setEnabledState] = useState(readStored);
  const [visible, setVisible] = useState(isPageVisible);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [retryKey, setRetryKey] = useState(0);
  const [hold, setHoldState] = useState(false);
  const [latestTotal, setLatestTotal] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  const holdRef = useRef(hold);
  holdRef.current = hold;
  const dirtyRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = enabled && visible;

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    try {
      window.localStorage.setItem(LIVE_STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      /* private mode: the preference just won't persist */
    }
  }, []);

  const clearDebounce = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
  };

  const markUpdated = useCallback(() => {
    const t = Date.now();
    setLastUpdatedAt(t);
    setNow(t);
  }, []);

  /** Runs the refetch; resolves true on success (a synchronous refetch counts as success). */
  const runRefetch = useCallback((): Promise<boolean> => {
    clearDebounce();
    dirtyRef.current = false;
    try {
      return Promise.resolve(refetchRef.current()).then(
        () => {
          markUpdated();
          return true;
        },
        () => false
      );
    } catch {
      return Promise.resolve(false);
    }
  }, [markUpdated]);

  const scheduleRefetch = useCallback(() => {
    if (holdRef.current) {
      dirtyRef.current = true;
      return;
    }
    clearDebounce();
    debounceRef.current = setTimeout(runRefetch, LIVE_DEBOUNCE_MS);
  }, [runRefetch]);

  // Subscription
  useEffect(() => {
    if (!active) {
      setStatus('paused');
      return undefined;
    }
    setStatus((s) => (s === 'reconnecting' ? s : 'connecting'));
    const settle = setTimeout(() => setStatus('live'), LIVE_SETTLE_MS);
    const subscription = client
      .subscribe({ query: FIELD_ANALYTICS_UPDATED, variables: { formId } })
      .subscribe({
        next: (result) => {
          const event = result.data?.fieldAnalyticsUpdated;
          clearTimeout(settle);
          setStatus('live');
          markUpdated();
          if (!event) return;
          setLatestTotal(event.totalResponses);
          scheduleRefetch();
        },
        error: () => {
          clearTimeout(settle);
          setStatus('reconnecting');
        },
        complete: () => {
          clearTimeout(settle);
          setStatus('reconnecting');
        },
      });
    return () => {
      clearTimeout(settle);
      clearDebounce();
      subscription.unsubscribe();
    };
  }, [active, client, formId, retryKey, scheduleRefetch, markUpdated]);

  // Fallback polling while the socket is down; each tick also retries the subscription.
  useEffect(() => {
    if (!active || status !== 'reconnecting') return undefined;
    const id = setInterval(() => {
      if (holdRef.current) dirtyRef.current = true;
      else void runRefetch();
      setRetryKey((k) => k + 1);
    }, LIVE_POLL_MS);
    return () => clearInterval(id);
  }, [active, status, runRefetch]);

  // Safety net while the socket looks healthy: a replica that never sees the submit event leaves
  // the socket "up" but silent. Chained timeouts (not an interval) so requests never overlap and
  // failures can back off. The visible-tab gate is `active`.
  const disconnected = status === 'reconnecting';
  useEffect(() => {
    if (!active || disconnected) return undefined;
    let cancelled = false;
    let failures = 0;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const delay = Math.min(LIVE_SAFETY_POLL_MS * 2 ** failures, LIVE_SAFETY_POLL_MAX_MS);
      timer = setTimeout(tick, delay);
    };
    const tick = () => {
      if (cancelled) return;
      if (holdRef.current) {
        dirtyRef.current = true;
        schedule();
        return;
      }
      if (inFlight) {
        schedule();
        return;
      }
      inFlight = true;
      void runRefetch().then((ok) => {
        inFlight = false;
        if (cancelled) return;
        failures = ok ? 0 : failures + 1;
        schedule();
      });
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, disconnected, runRefetch]);

  // Clock for the staleness check.
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, [active]);

  // Resuming after a manual pause: responses that arrived meanwhile were not refetched, catch up once.
  const wasEnabledRef = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabledRef.current) {
      if (holdRef.current) dirtyRef.current = true;
      else void runRefetch();
    }
    wasEnabledRef.current = enabled;
  }, [enabled, runRefetch]);

  // Tab visibility: pause while hidden, catch up once when it comes back.
  useEffect(() => {
    const onVisibility = () => {
      const nowVisible = isPageVisible();
      setVisible(nowVisible);
      if (nowVisible && enabled) scheduleRefetchNow();
    };
    const scheduleRefetchNow = () => {
      if (holdRef.current) dirtyRef.current = true;
      else void runRefetch();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [enabled, runRefetch]);

  const setHold = useCallback((next: boolean) => {
    setHoldState(next);
    holdRef.current = next;
    if (!next && dirtyRef.current) {
      clearDebounce();
      debounceRef.current = setTimeout(runRefetch, LIVE_DEBOUNCE_MS);
    }
  }, [runRefetch]);

  /** Apply held updates now (the "+N new responses" chip). */
  const flush = useCallback(() => {
    void runRefetch();
  }, [runRefetch]);

  useEffect(() => () => clearDebounce(), []);

  const pendingNew = hold ? Math.max(0, latestTotal - shownTotal) : 0;

  // A held view intentionally does not refetch, so it is not "stale" in the sense of a broken feed.
  const stale = active && !hold && (status === 'reconnecting' || now - lastUpdatedAt > LIVE_STALE_MS);

  return { enabled, setEnabled, status, stale, lastUpdatedAt, pendingNew, flush, setHold };
};

export type LiveInsights = ReturnType<typeof useLiveInsights>;
