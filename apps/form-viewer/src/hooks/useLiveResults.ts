import { useEffect, useRef } from 'react';
import { useQuery, useSubscription } from '@apollo/client/react';
import { PUBLIC_LIVE_RESULTS, PUBLIC_LIVE_RESULTS_UPDATED } from '../graphql/queries';

/** Polling is the safety net when the WebSocket is blocked or drops. */
export const LIVE_POLL_INTERVAL_MS = 15_000;

/**
 * Public live results for a share token. Refetches whenever the subscription
 * signals new responses (the signal carries no answers), and polls every 15s
 * regardless so the page still moves if the socket is unavailable.
 */
export function useLiveResults(token: string) {
  const { data, loading, error, refetch } = useQuery(PUBLIC_LIVE_RESULTS, {
    variables: { token },
    pollInterval: LIVE_POLL_INTERVAL_MS,
    notifyOnNetworkStatusChange: false,
    errorPolicy: 'all',
  });

  const notFound = !loading && !error && data !== undefined && data.publicLiveResults == null;
  const results = data?.publicLiveResults ?? null;

  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  const { error: subscriptionError } = useSubscription(PUBLIC_LIVE_RESULTS_UPDATED, {
    variables: { token },
    skip: notFound || (!loading && !results),
    onData: () => {
      void refetchRef.current().catch(() => undefined);
    },
  });

  return {
    results,
    loading: loading && !results,
    notFound,
    error: results ? undefined : error,
    /** True while the subscription is healthy; false means polling only. */
    live: !subscriptionError,
  };
}

/** Keep crawlers away from a share link and name the tab after the form. */
export function useNoindexTitle(title: string) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      document.title = previousTitle;
      meta.remove();
    };
  }, [title]);
}
