import { useCallback, useMemo, useRef } from 'react';
import { clearSubmissionKey, takeSubmissionKey } from '../lib/submissionKey';

/**
 * The idempotency key of the submit attempt in progress, in memory and in this
 * tab's sessionStorage (lib/submissionKey.ts). `take` returns the same key on
 * every retry, also after a reload; `clear` ends the attempt, so the next
 * submit is a new response.
 */
export function useSubmissionKey() {
  const keyRef = useRef<{ formId: string; key: string } | null>(null);

  const take = useCallback((formId: string): string => {
    const inMemory = keyRef.current?.formId === formId ? keyRef.current.key : null;
    const key = takeSubmissionKey(formId, inMemory);
    keyRef.current = { formId, key };
    return key;
  }, []);

  const clear = useCallback((formId: string | null | undefined) => {
    keyRef.current = null;
    if (formId) clearSubmissionKey(formId);
  }, []);

  return useMemo(() => ({ take, clear }), [take, clear]);
}
