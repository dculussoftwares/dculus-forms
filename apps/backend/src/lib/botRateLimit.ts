/**
 * Fixed-window counters for bot-protected forms. Kept in process memory: defense in depth per
 * backend replica, not a global quota. The map is bounded so a flood of distinct keys cannot
 * grow it without limit.
 */

interface Counter {
  count: number;
  resetAt: number;
}

const MAX_TRACKED_KEYS = 20_000;
const counters = new Map<string, Counter>();

function sweep(now: number): void {
  for (const [key, counter] of counters) {
    if (counter.resetAt <= now) counters.delete(key);
  }
  // Still over capacity: drop the oldest entries (Map iterates in insertion order).
  for (const key of counters.keys()) {
    if (counters.size <= MAX_TRACKED_KEYS * 0.9) break;
    counters.delete(key);
  }
}

/** Counts one hit against `key`. Returns true when the hit is over the limit. */
export function hitBotRateLimit(
  key: string,
  max: number,
  windowMs: number,
  now: number = Date.now()
): boolean {
  const existing = counters.get(key);
  if (!existing || existing.resetAt <= now) {
    if (counters.size >= MAX_TRACKED_KEYS) sweep(now);
    counters.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  existing.count += 1;
  return existing.count > max;
}

/** Test helper. */
export function resetBotRateLimits(): void {
  counters.clear();
}

export const BOT_LIMITS = {
  /** Submits one pass may authorise. A person normally needs one; the rest allow validation retries. */
  submitsPerPass: 10,
  /** Submits from one address to one protected form per window: a flood backstop. */
  submitsPerIpPerWindow: 60,
  /** Challenge verifications from one address per window; each costs a call to Cloudflare. */
  verifiesPerIpPerWindow: 30,
  windowMs: 10 * 60 * 1000,
} as const;
