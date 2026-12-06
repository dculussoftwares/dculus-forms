/**
 * Client address for requests that do not go through Express (graphql-ws upgrades), derived the
 * same way as `req.ip` on the HTTP path: forwarding headers are only believed when the deployment
 * declares it sits behind proxies (`TRUST_PROXY_HOPS`); otherwise the socket address is used, so
 * a direct client cannot spoof its bucket with a header.
 */
export interface ClientIpConfig {
  /** Number of trusted proxies in front of the backend (Express `trust proxy`), undefined when none. */
  trustProxyHops: number | undefined;
  /** Headers declared as carrying the real client IP (AUTH_IP_ADDRESS_HEADERS, e.g. cf-connecting-ip). */
  trustedIpHeaders?: string[];
}

export interface ClientIpRequest {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

const headerValue = (value: string | string[] | undefined): string | undefined =>
  (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

export function resolveClientIp(request: ClientIpRequest, config: ClientIpConfig): string {
  const remote = request.socket?.remoteAddress ?? 'unknown';
  const hops = config.trustProxyHops;
  if (hops === undefined) return remote;

  for (const name of config.trustedIpHeaders ?? []) {
    const value = headerValue(request.headers[name.toLowerCase()]);
    if (value) return value.split(',')[0].trim();
  }

  const forwarded = headerValue(request.headers['x-forwarded-for']);
  if (!forwarded) return remote;
  // Same rule as Express: skip the `hops` nearest (trusted) addresses from the right.
  const chain = [...forwarded.split(',').map((a) => a.trim()).filter(Boolean), remote];
  return chain[Math.max(chain.length - 1 - hops, 0)] ?? remote;
}

/** Caps concurrently open connections per key (client IP). */
export function createConnectionLimiter(max: number) {
  const counts = new Map<string, number>();
  return {
    /** Reserve a slot; false when the key is at its cap. Pair every true with one `release`. */
    acquire(key: string): boolean {
      const current = counts.get(key) ?? 0;
      if (current >= max) return false;
      counts.set(key, current + 1);
      return true;
    },
    release(key: string): void {
      const current = counts.get(key) ?? 0;
      if (current <= 1) counts.delete(key);
      else counts.set(key, current - 1);
    },
    size: () => counts.size,
  };
}
