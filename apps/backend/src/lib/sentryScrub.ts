/** Keys whose whole value is a query string or a fragment, in the names the Sentry SDK and OpenTelemetry use. */
const QUERY_KEYS = new Set(['query_string', 'url.query', 'http.query', 'url.fragment', 'http.fragment']);

/** Internal to the SDK: never sent, and full of live (cyclic) objects. */
const INTERNAL_KEY = 'sdkProcessingMetadata';

const ABSOLUTE_URL = /(\b[a-z][a-z\d+.-]*:\/\/[^\s?"'<>]*)\?[^\s"'<>]*/gi;
/** A value that is just a request target, with or without its method: `GET /path?a=b`. */
const REQUEST_TARGET = /^((?:[A-Z]+ )?\/[^\s?]*)\?\S*$/;
/** The same inside a sentence. Needs a `name=`, so source lines and prose with a "?" stay readable. */
const PATH_IN_TEXT = /(^|[\s"'(])(\/[\w\-./%~:@+,]*)\?[^\s"'<>=]+=[^\s"'<>]*/g;

const scrubText = (text: string): string =>
  text.includes('?')
    ? text.replace(ABSOLUTE_URL, '$1').replace(REQUEST_TARGET, '$1').replace(PATH_IN_TEXT, '$1$2')
    : text;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === '[object Object]';

/**
 * A copy of what the Sentry SDK is about to send, without the query string of any URL in it. Those
 * can carry OAuth codes, tickets and tokens, on requests we get and on calls we make. Every text is
 * looked at rather than a list of fields, because each integration names its URL attributes its own way.
 */
export const withoutQueryStrings = <T>(value: T): T => {
  if (typeof value === 'string') return scrubText(value) as T;
  if (Array.isArray(value)) return value.map(withoutQueryStrings) as T;
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !QUERY_KEYS.has(key))
      .map(([key, entry]) => [key, key === INTERNAL_KEY ? entry : withoutQueryStrings(entry)])
  ) as T;
};
