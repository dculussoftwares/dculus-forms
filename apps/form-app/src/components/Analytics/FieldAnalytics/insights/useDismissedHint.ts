import { useCallback, useState } from 'react';

const read = (key: string): boolean => {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/** A one-time hint the user can dismiss; the dismissal is remembered in localStorage. */
export const useDismissedHint = (key: string): [dismissed: boolean, dismiss: () => void] => {
  const [dismissed, setDismissed] = useState(() => read(key));
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      /* private mode: the hint just comes back next visit */
    }
  }, [key]);
  return [dismissed, dismiss];
};

export const EDIT_HINT_KEY = 'dculus.insights.editHintDismissed';
export const FILTER_HINT_KEY = 'dculus.insights.filterHintDismissed';
