import { useCallback, useReducer, useRef } from 'react';
import type { RespondentGradeView } from '@dculus/types';

export interface ThankYouData {
  message: string;
  copyEmail?: string;
  grade?: RespondentGradeView;
  /** The respondent saved changes to an earlier response, not a new one. */
  edited?: boolean;
}

/**
 * Where a submit stands. One value instead of separate status, message and
 * thank-you flags, so an error always has its message and only a finished
 * submit has a thank-you screen.
 */
export type SubmitState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'error'; message: string }
  | { status: 'success'; thankYou: ThankYouData };

type SubmitAction =
  | { type: 'start' }
  | { type: 'fail'; message: string }
  | { type: 'succeed'; thankYou: ThankYouData }
  | { type: 'reset' };

export function submitReducer(_state: SubmitState, action: SubmitAction): SubmitState {
  switch (action.type) {
    case 'start':
      return { status: 'submitting' };
    case 'fail':
      return { status: 'error', message: action.message };
    case 'succeed':
      return { status: 'success', thankYou: action.thankYou };
    case 'reset':
      return { status: 'idle' };
  }
}

/**
 * The submit lifecycle plus a synchronous guard: `begin` refuses a second
 * submit before React has re-rendered (a double click). The guard stays
 * closed after a success; `fail` and `reset` open it again.
 */
export function useSubmitState() {
  const [state, dispatch] = useReducer(submitReducer, { status: 'idle' } as SubmitState);
  const busyRef = useRef(false);

  const begin = useCallback((): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    dispatch({ type: 'start' });
    return true;
  }, []);

  const fail = useCallback((message: string) => {
    busyRef.current = false;
    dispatch({ type: 'fail', message });
  }, []);

  const succeed = useCallback((thankYou: ThankYouData) => {
    dispatch({ type: 'succeed', thankYou });
  }, []);

  const reset = useCallback(() => {
    busyRef.current = false;
    dispatch({ type: 'reset' });
  }, []);

  return { state, begin, fail, succeed, reset };
}
