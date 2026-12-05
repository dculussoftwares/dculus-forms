/** Submit plumbing: a time limit and telling a network failure from a rejection. */

export const SUBMISSION_TIMEOUT_MS = 30_000;

export const NETWORK_FAILURE_MESSAGE =
  "We couldn't reach the server. Check your connection and try again — your answers are still here.";

/** A request that never got a response (offline, DNS, CORS), as opposed to one the server rejected. */
export function isNetworkFailure(error: unknown): boolean {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  return (
    cause instanceof TypeError &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(cause.message)
  );
}

export function withSubmissionTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Request timed out. Please check your connection and try again.')),
      SUBMISSION_TIMEOUT_MS
    );
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}
