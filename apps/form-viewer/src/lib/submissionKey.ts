import { createSubmissionKey } from './submission';

/**
 * The idempotency key of a submit attempt still in progress, kept in this tab's
 * sessionStorage so a reload while waiting for the connection resends with the
 * same key (the server may already hold the response). sessionStorage is per
 * tab and survives a reload, which is exactly the case this covers. Storage can
 * throw (private browsing, blocked in a frame); the key then lives in memory only.
 */

const storageKey = (formId: string) => `dculus_submission_key:${formId}`;

/** What the server accepts (responses.ts SUBMISSION_KEY_PATTERN). */
const VALID_KEY = /^[A-Za-z0-9_-]{16,128}$/;

export function readSubmissionKey(formId: string): string | null {
  try {
    const key = sessionStorage.getItem(storageKey(formId));
    return key && VALID_KEY.test(key) ? key : null;
  } catch {
    return null;
  }
}

export function storeSubmissionKey(formId: string, key: string): void {
  try {
    sessionStorage.setItem(storageKey(formId), key);
  } catch {
    // Storage unavailable: the key is kept in memory for this page only.
  }
}

export function clearSubmissionKey(formId: string): void {
  try {
    sessionStorage.removeItem(storageKey(formId));
  } catch {
    // Storage unavailable: nothing was kept.
  }
}

/**
 * The key for the current submit attempt on a form: the one already in memory,
 * else the one kept from before a reload, else a new one (kept at once, before
 * the request goes out).
 */
export function takeSubmissionKey(formId: string, inMemory: string | null): string {
  const key = inMemory ?? readSubmissionKey(formId) ?? createSubmissionKey();
  storeSubmissionKey(formId, key);
  return key;
}
