import { useEffect, useRef, useState } from 'react';
import { AUTO_RETRY_DELAYS_MS, isBrowserOffline } from '../lib/submission';
import type { SubmitState } from './useSubmitState';

export interface ConnectionRetry {
  /** The browser reports a network connection (unknown counts as online). */
  online: boolean;
  /** Another automatic try is scheduled while online; false once they are used up. */
  autoRetryPending: boolean;
}

/**
 * Retries a submit that is waiting for the connection:
 * - at once when the window's `online` event fires;
 * - while the browser says it is online but the submit still fails, after
 *   each delay in `delays` in turn (5 s, 15 s, 30 s), then not again until
 *   the respondent presses "Send now" or the connection comes back.
 *
 * At most one retry per wait: the online event and the timer race, and
 * whichever fires first cancels the other. The caller's submit guard
 * (useSubmitState.begin) covers a retry racing a click on "Send now".
 */
export function useConnectionRetry(
  status: SubmitState['status'],
  retry: () => void,
  delays: readonly number[] = AUTO_RETRY_DELAYS_MS
): ConnectionRetry {
  const retryRef = useRef(retry);
  useEffect(() => {
    retryRef.current = retry;
  });

  const [online, setOnline] = useState(() => !isBrowserOffline());
  useEffect(() => {
    const update = () => setOnline(!isBrowserOffline());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  // Automatic tries used in this run of failures; starts over once the
  // submit settles (idle, error, success) or the connection comes back.
  const usedRef = useRef(0);
  const [autoRetryPending, setAutoRetryPending] = useState(false);

  useEffect(() => {
    if (status !== 'waiting' && status !== 'submitting') usedRef.current = 0;
  }, [status]);

  useEffect(() => {
    if (status !== 'waiting') {
      setAutoRetryPending(false);
      return;
    }

    let fired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      if (fired) return;
      fired = true;
      clearTimeout(timer);
      setAutoRetryPending(false);
      retryRef.current();
    };

    const onOnline = () => {
      usedRef.current = 0;
      fire();
    };
    window.addEventListener('online', onOnline);

    const delay = delays[usedRef.current];
    if (online && delay !== undefined) {
      timer = setTimeout(() => {
        usedRef.current += 1;
        fire();
      }, delay);
      setAutoRetryPending(true);
    } else {
      setAutoRetryPending(false);
    }

    return () => {
      fired = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [status, online, delays]);

  return { online, autoRetryPending };
}
