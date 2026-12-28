/**
 * Request and response headers worth having in an error report. A list of what to keep, so a header
 * nobody thought of stays out.
 */
const KEPT_HEADERS = new Set([
  'accept',
  'accept-encoding',
  'baggage',
  'cf-ray',
  'content-encoding',
  'content-length',
  'content-type',
  'host',
  'origin',
  'referer',
  'sentry-trace',
  'traceparent',
  'user-agent',
]);

/** Span and log attributes name headers `http.request.header.content_type`. */
const HEADER_ATTRIBUTE = /^http\.(?:request|response)\.header\.(.+)$/;

/** Names the Sentry SDK and OpenTelemetry use for query strings, cookies, bodies, variables and client addresses. */
const DROPPED_KEYS = new Set([
  'query_string',
  'url.query',
  'http.query',
  'url.fragment',
  'http.fragment',
  'cookies',
  'http.request.body.data',
  'http.response.body.data',
  'graphql.variables',
  'ip_address',
  'user.ip_address',
  'client.address',
  'http.client_ip',
  'net.peer.ip',
  'network.peer.address',
]);

const isKept = (key: string): boolean => {
  if (DROPPED_KEYS.has(key)) return false;
  const header = HEADER_ATTRIBUTE.exec(key)?.[1];
  return header === undefined || KEPT_HEADERS.has(header.toLowerCase().replaceAll('_', '-'));
};

/** Internal to the SDK: never sent, and full of live (cyclic) objects. */
const INTERNAL_KEY = 'sdkProcessingMetadata';

const ABSOLUTE_URL = /(\b[a-z][a-z\d+.-]*:\/\/[^\s?"'<>]*)\?[^\s"'<>]*/gi;
/** A value that is just a request target, with or without its method: `GET /path?a=b`. */
const REQUEST_TARGET = /^((?:[A-Z]+ )?\/[^\s?]*)\?\S*$/;
/** `GET /path?a` inside a sentence. */
const TARGET_IN_TEXT = /(\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/[^\s?"'<>]*)\?[^\s"'<>]*/g;
/** A path without a method inside a sentence. Needs a `name=`, so source lines and prose with a "?" stay readable. */
const PATH_IN_TEXT = /(^|[\s"'(])(\/[\w\-./%~:@+,]*)\?[^\s"'<>=]+=[^\s"'<>]*/g;

const scrubText = (text: string): string =>
  text.includes('?')
    ? text.replace(ABSOLUTE_URL, '$1').replace(REQUEST_TARGET, '$1').replace(TARGET_IN_TEXT, '$1').replace(PATH_IN_TEXT, '$1$2')
    : text;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === '[object Object]';

const mapEntries = (value: Record<string, unknown>, keep: (key: string) => boolean) =>
  Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => keep(key))
      .map(([key, entry]) => [key, scrubEntry(key, entry)])
  );

const scrubEntry = (key: string, value: unknown): unknown => {
  if (key === INTERNAL_KEY) return value;
  if (key === 'headers' && isPlainObject(value)) return mapEntries(value, (name) => KEPT_HEADERS.has(name.toLowerCase()));
  // `data` means the body only here; spans and breadcrumbs keep their attributes under that name.
  if (key === 'request' && isPlainObject(value)) return mapEntries(value, (name) => name !== 'data' && isKept(name));
  return scrubForSentry(value);
};

/**
 * A copy of what the Sentry SDK is about to send (event, transaction or log) with only the request
 * data that helps debugging: no body, no cookies, a few headers, and URLs without their query string.
 * Everything is walked rather than a list of fields, because each integration has its own names.
 */
export const scrubForSentry = <T>(value: T): T => {
  if (typeof value === 'string') return scrubText(value) as T;
  if (Array.isArray(value)) return value.map(scrubForSentry) as T;
  return isPlainObject(value) ? (mapEntries(value, isKept) as T) : value;
};
