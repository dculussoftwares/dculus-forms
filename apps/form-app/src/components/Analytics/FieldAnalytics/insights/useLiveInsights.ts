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
  refetch: () => void;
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

  const runRefetch = useCallback(() => {
    clearDebounce();
    dirtyRef.current = false;
    refetchRef.current();
  }, []);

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
  }, [active, client, formId, retryKey, scheduleRefetch]);

  // Fallback polling while the socket is down; each tick also retries the subscription.
  useEffect(() => {
    if (!active || status !== 'reconnecting') return undefined;
    const id = setInterval(() => {
      if (holdRef.current) dirtyRef.current = true;
      else runRefetch();
      setRetryKey((k) => k + 1);
    }, LIVE_POLL_MS);
    return () => clearInterval(id);
  }, [active, status, runRefetch]);

  // Resuming after a manual pause: responses that arrived meanwhile were not refetched, catch up once.
  const wasEnabledRef = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabledRef.current) {
      if (holdRef.current) dirtyRef.current = true;
      else runRefetch();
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
      else runRefetch();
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
  const flush = useCallback(() => runRefetch(), [runRefetch]);

  useEffect(() => () => clearDebounce(), []);

  const pendingNew = hold ? Math.max(0, latestTotal - shownTotal) : 0;

  return { enabled, setEnabled, status, pendingNew, flush, setHold };
};

export type LiveInsights = ReturnType<typeof useLiveInsights>;
