/**
 * Deployment topology: single node (default) vs clustered (several backend replicas).
 *
 * Several pieces of state are process-local: live Field Insights fan-out, the collaborative
 * editor's in-memory Y.js documents, and in-memory rate limiters. With ONE backend process
 * that is fine and needs no extra infrastructure (this is the self-hosted default). With
 * several replicas they must share a Redis instance.
 *
 *   REDIS_URL unset            -> single-node mode (in-memory everything, zero extra services)
 *   REDIS_URL set              -> cluster mode (Redis bus, Hocuspocus Redis extension, shared rate limits)
 *   DCULUS_SINGLE_NODE=true    -> operator states "one machine, one backend process"; silences the
 *                                 multi-replica warning. Ignored (with a warning) if REDIS_URL is also set.
 *
 * Read per call, never at import (same rule as lib/edition.ts).
 */

export const getRedisUrl = (): string | undefined => {
  const url = process.env.REDIS_URL?.trim();
  return url ? url : undefined;
};

/** True when replicas coordinate through Redis. */
export const isClusterMode = (): boolean => getRedisUrl() !== undefined;

/** True when the operator explicitly declared a single-machine, single-process deployment. */
export const isSingleNodeDeclared = (): boolean => /^(1|true|yes)$/i.test(process.env.DCULUS_SINGLE_NODE?.trim() ?? '');

/** One-line description for the boot log. */
export const describeTopology = (): string => {
  if (isClusterMode()) return 'cluster (Redis)';
  return isSingleNodeDeclared() ? 'single-node (declared)' : 'single-node (REDIS_URL unset: run only ONE backend replica)';
};
