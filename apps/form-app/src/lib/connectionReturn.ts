/**
 * The trip to Google or Microsoft and back. The whole page unloads, so where the user was and what
 * they had typed wait in sessionStorage. Tokens never come near the browser: it returns with
 * `#connection=<id>` or `#connection_error=<code>`.
 *
 * A return without a trip this tab started (a crafted link) is ignored.
 */
export interface ConnectionTrip {
  /** Path and query the user left from. */
  path: string;
  /** The automation step they were on; absent when they left from Settings. */
  nodeId?: string;
  /** What they had typed but not applied. */
  fields?: Record<string, unknown>;
}

export interface ConnectionReturn extends ConnectionTrip {
  connectionId?: string;
  errorCode?: string;
}

const STORAGE_KEY = 'dculus:connection-trip';

const currentPath = () => window.location.pathname + window.location.search;

export function saveConnectionTrip(trip: Omit<ConnectionTrip, 'path'>): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...trip, path: currentPath() }));
  } catch {
    // Storage can be blocked. The account is still connected; the user picks it from the list.
  }
}

function readTrip(): ConnectionTrip | null {
  try {
    const trip = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    return typeof trip?.path === 'string' && trip.path.startsWith('/') ? trip : null;
  } catch {
    return null;
  }
}

function readHash(): Pick<ConnectionReturn, 'connectionId' | 'errorCode'> | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const connectionId = params.get('connection') ?? undefined;
  const errorCode = params.get('connection_error') ?? undefined;
  return connectionId || errorCode ? { connectionId, errorCode } : null;
}

/** Reads without clearing, because React may call an initializer twice. Clear it from an effect. */
export function readConnectionReturn(nodeId?: string): ConnectionReturn | null {
  const result = readHash();
  const trip = result && readTrip();
  return trip && trip.path === currentPath() && trip.nodeId === nodeId ? { ...trip, ...result } : null;
}

export function clearConnectionReturn(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
  if (readHash()) window.history.replaceState(window.history.state, '', currentPath());
}

/**
 * Some failures (`expired`, `invalid_state`) are found before the server knows where the user came
 * from, so they land on `/`. Returns the way back, with the error still attached.
 */
export function strayReturnPath(): string | null {
  if (window.location.pathname !== '/' || !readHash()?.errorCode) return null;
  const trip = readTrip();
  return trip && trip.path !== '/' ? trip.path + window.location.hash : null;
}
