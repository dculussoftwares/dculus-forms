/** Submit plumbing: a time limit and telling a network failure from a rejection. */

export const SUBMISSION_TIMEOUT_MS = 30_000;

export const NETWORK_FAILURE_MESSAGE =
  "We couldn't reach the server. Check your connection and try again — your answers are still here.";

/** Shown while a submit waits for the connection to come back. */
export const OFFLINE_WAITING_MESSAGE =
  "You're offline. We'll send your response when you're back online — keep this page open.";

/** Online, but the server still can't be reached; another automatic try is scheduled. */
export const RETRYING_MESSAGE =
  "We couldn't reach the server. We'll try again in a moment — keep this page open.";

/** Online, the automatic tries are used up: only the respondent's own retry is left. */
export const RETRY_STOPPED_MESSAGE =
  "We still couldn't reach the server. Your answers are safe on this page — try sending again.";

/**
 * Pauses before each automatic retry while the browser reports it is online
 * but the submit still fails. After the last one only "Send now" (or coming
 * back online) tries again.
 */
export const AUTO_RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 30_000];

/** A request that never got a response (offline, DNS, CORS), as opposed to one the server rejected. */
export function isNetworkFailure(error: unknown): boolean {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return (
    cause instanceof TypeError &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(cause.message)
  );
}

/** The submit got no answer in time; the server may or may not have stored it. */
export class SubmissionTimeoutError extends Error {
  constructor() {
    super('Request timed out. Please check your connection and try again.');
    this.name = 'SubmissionTimeoutError';
  }
}

/**
 * The submit never got an answer: no connection, or no reply in time. Either
 * way the server may already hold the response, so a retry must reuse the
 * same submission key.
 */
export function isConnectionFailure(error: unknown): boolean {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return (
    isNetworkFailure(error) ||
    error instanceof SubmissionTimeoutError ||
    cause instanceof SubmissionTimeoutError
  );
}

/**
 * Whether a failed submit is still in progress: no answer from the server
 * (lost connection, timeout, browser offline), so it waits and retries with
 * the same submission key. An error with a GraphQL code is the server's
 * answer: the attempt is over and its key is dropped.
 */
export function isUnansweredSubmit(error: unknown, graphQLErrorCode: string | undefined): boolean {
  return !graphQLErrorCode && (isConnectionFailure(error) || isBrowserOffline());
}

/** Whether the browser says it has no network at all. Unknown counts as online. */
export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * The idempotency key for one submit attempt. Every retry of the attempt
 * sends the same key, so the server stores the response at most once.
 */
export function createSubmissionKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Older browsers: an RFC 4122 v4 UUID from getRandomValues.
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function withSubmissionTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SubmissionTimeoutError()), SUBMISSION_TIMEOUT_MS);
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}
