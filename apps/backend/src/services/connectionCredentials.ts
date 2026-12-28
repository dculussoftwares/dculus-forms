import type { Prisma } from '#prisma-client';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import type { ConnectionProvider } from '../lib/connectionTicket.js';
import { NonRetryableError } from '../plugins/core/sheetStore.js';
import { withPrisma } from '../repositories/baseRepository.js';
import { connectionRepository, createConnectionRepository } from '../repositories/connectionRepository.js';

/**
 * The only place that turns a connection into an access token. Tokens never leave through logs or
 * error messages: failures carry the provider's error code at most.
 */
interface StoredCredentials {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

export interface ConnectionTarget {
  id: string;
  /** The organization doing the work; a connection of any other organization is treated as missing. */
  organizationId: string;
  provider: ConnectionProvider;
}

const LABELS: Record<ConnectionProvider, string> = { google: 'Google', microsoft: 'Microsoft' };

const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const LOCK_WAIT_MS = 20_000;
const LOCK_POLL_MS = 250;

/** OAuth errors that only the person can fix by connecting again. */
const RECONNECT_ERRORS = new Set(['invalid_grant', 'interaction_required', 'consent_required', 'login_required']);

export const missingConnectionMessage = (provider: ConnectionProvider): string =>
  `Choose a ${LABELS[provider]} account for this step.`;

const reconnectMessage = (provider: ConnectionProvider): string =>
  `The ${LABELS[provider]} account used by this step needs to be connected again.`;

const refreshRequest = (provider: ConnectionProvider, refreshToken: string): { url: string; body: URLSearchParams } =>
  provider === 'google'
    ? {
        url: 'https://oauth2.googleapis.com/token',
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: process.env.GOOGLE_CLIENT_ID ?? '',
          client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
          refresh_token: refreshToken,
        }),
      }
    : {
        url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: process.env.MICROSOFT_CLIENT_ID ?? '',
          client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? '',
          refresh_token: refreshToken,
          scope: 'Files.ReadWrite User.Read offline_access',
        }),
      };

type RefreshResult = { credentials: StoredCredentials } | { needsReconnect: true };

const requestRefresh = async (provider: ConnectionProvider, current: StoredCredentials): Promise<RefreshResult> => {
  if (!current.refreshToken) return { needsReconnect: true };
  const { url, body } = refreshRequest(provider, current.refreshToken);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new Error(`${LABELS[provider]} could not be reached to renew access`);
  }

  const reply = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok || typeof reply.access_token !== 'string') {
    const code = typeof reply.error === 'string' && /^[a-z_]{1,64}$/.test(reply.error) ? reply.error : 'unknown_error';
    logger.warn(`[Connections] ${provider} token refresh failed: ${response.status} ${code}`);
    if (RECONNECT_ERRORS.has(code)) return { needsReconnect: true };
    throw new Error(`${LABELS[provider]} did not renew access (${response.status} ${code})`);
  }

  return {
    credentials: {
      accessToken: reply.access_token,
      // Microsoft rotates the refresh token on every use; Google usually sends none.
      refreshToken: typeof reply.refresh_token === 'string' ? reply.refresh_token : current.refreshToken,
      expiresAt: new Date(Date.now() + (Number(reply.expires_in) || 3600) * 1000).toISOString(),
    },
  };
};

const isFresh = (credentials: StoredCredentials, rejectedToken?: string): boolean =>
  !!credentials.accessToken &&
  credentials.accessToken !== rejectedToken &&
  new Date(credentials.expiresAt).getTime() - Date.now() > REFRESH_MARGIN_MS;

const load = async (target: ConnectionTarget, repository = connectionRepository): Promise<StoredCredentials> => {
  const row = await repository.findWithCredentials(target.id);
  if (!row || row.organizationId !== target.organizationId || row.provider !== target.provider) {
    throw new NonRetryableError(missingConnectionMessage(target.provider));
  }
  if (row.status !== 'ACTIVE') throw new NonRetryableError(reconnectMessage(target.provider));
  return row.credentials as unknown as StoredCredentials;
};

/** One attempt under the row lock; null when another worker is refreshing this connection right now. */
const refreshLocked = async (target: ConnectionTarget, rejectedToken?: string): Promise<RefreshResult | null> =>
  prisma.$transaction(
    async (tx) => {
      const repository = createConnectionRepository(withPrisma(tx as any));
      if (!(await repository.tryLockForRefresh(target.id))) return null;

      // Read again inside the lock: whoever held it before may have rotated the refresh token.
      const current = await load(target, repository);
      if (isFresh(current, rejectedToken)) return { credentials: current };

      const result = await requestRefresh(target.provider, current);
      if ('needsReconnect' in result) await repository.setStatus(target.id, 'NEEDS_RECONNECT');
      else await repository.updateCredentials(target.id, result.credentials as unknown as Prisma.InputJsonValue);
      return result;
    },
    { maxWait: 10_000, timeout: FETCH_TIMEOUT_MS + 5_000 }
  );

const refresh = async (target: ConnectionTarget, rejectedToken?: string): Promise<string> => {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const result = await refreshLocked(target, rejectedToken);
    if (result && 'needsReconnect' in result) throw new NonRetryableError(reconnectMessage(target.provider));
    if (result) return result.credentials.accessToken;

    if (Date.now() > deadline) throw new Error(`${LABELS[target.provider]} access is being renewed; try again`);
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));

    const current = await load(target);
    if (isFresh(current, rejectedToken)) return current.accessToken;
  }
};

/** Refreshes running in this process, so parallel steps share one instead of queueing on the row lock. */
const inFlight = new Map<string, Promise<string>>();

/**
 * A token valid for at least a few minutes. Pass `rejectedToken` when the provider answered 401 to
 * a token that still looked valid. Throws NonRetryableError when a person has to act.
 */
export const getConnectionAccessToken = async (target: ConnectionTarget, rejectedToken?: string): Promise<string> => {
  const current = await load(target);
  if (isFresh(current, rejectedToken)) return current.accessToken;

  const running = inFlight.get(target.id);
  if (running) return running;
  const promise = refresh(target, rejectedToken).finally(() => inFlight.delete(target.id));
  inFlight.set(target.id, promise);
  return promise;
};
