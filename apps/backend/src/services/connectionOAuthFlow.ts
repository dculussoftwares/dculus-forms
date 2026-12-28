import type { Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/better-auth.js';
import { audit } from '../lib/audit.js';
import {
  issueConnectionTicket,
  verifyConnectionTicket,
  type ConnectionIntent,
  type ConnectionProvider,
} from '../lib/connectionTicket.js';
import { logger } from '../lib/logger.js';
import { consumeOAuthState, createOAuthState } from '../lib/oauthState.js';
import { trackOrgEvent } from '../lib/productAnalyticsContext.js';
import { buildAuthUrl, exchangeCode } from '../plugins/google-sheets/oauth.js';
import { buildMicrosoftAuthUrl, exchangeMicrosoftCode } from '../plugins/microsoft-sheets/oauth.js';
import { checkOrganizationMembership } from '../middleware/better-auth-middleware.js';
import { saveConnection, type ConnectionToken } from './connectionService.js';

const CONNECTION_ERROR_FRAGMENT = 'connection_error';

const PROVIDERS: Record<
  ConnectionProvider,
  { authUrl: (state: string) => string; exchange: (code: string) => Promise<ConnectionToken> }
> = {
  google: { authUrl: (state) => buildAuthUrl(state), exchange: (code) => exchangeCode(code) },
  microsoft: { authUrl: (state) => buildMicrosoftAuthUrl(state), exchange: (code) => exchangeMicrosoftCode(code) },
};

const redirectToApp = (res: Response, returnTo: string, fragment: string): void => {
  const frontendUrl = (process.env.FORM_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  res.redirect(`${frontendUrl}${returnTo.split('#')[0]}#${fragment}`);
};

const fail = (res: Response, returnTo: string, code: string): void =>
  redirectToApp(res, returnTo, `${CONNECTION_ERROR_FRAGMENT}=${code}`);

/** Why this browser may not go on with the intent; null when it is signed in as that user and still a member. */
const checkIntent = async (intent: ConnectionIntent, req: Request): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
    query: { disableCookieCache: true },
  });
  if (session?.user?.id !== intent.userId) return 'session_mismatch';
  if (!(await checkOrganizationMembership(intent.userId, intent.organizationId))) return 'not_a_member';
  return null;
};

/** `GET /api/integrations/<provider>/auth?ticket=…`; refused without a valid ticket. */
export async function beginConnection(provider: ConnectionProvider, req: Request, res: Response): Promise<void> {
  const intent = await verifyConnectionTicket('start', provider, req.query.ticket);
  if (!intent) return fail(res, '/', 'expired');

  try {
    const problem = await checkIntent(intent, req);
    if (problem) {
      logger.warn(`[Connections] ${provider} connect refused: ${problem}`);
      return fail(res, intent.returnTo, problem);
    }
    const state = createOAuthState(provider, await issueConnectionTicket('callback', intent), res);
    res.redirect(PROVIDERS[provider].authUrl(state));
  } catch (error) {
    logger.error(`[Connections] ${provider} connect could not start: ${(error as Error).name}`);
    fail(res, intent.returnTo, 'unavailable');
  }
}

/**
 * `GET /api/integrations/<provider>/callback`. The token goes straight into `connection`; the browser only learns the connection's id.
 */
export async function completeConnection(
  provider: ConnectionProvider,
  req: Request,
  res: Response
): Promise<void> {
  const ticket = consumeOAuthState(provider, req.query.state, req, res);
  if (ticket === null) {
    logger.warn(`[Connections] ${provider} callback refused: state missing or not bound to this browser`);
    return fail(res, '/', 'invalid_state');
  }

  const intent = await verifyConnectionTicket('callback', provider, ticket);
  if (!intent) return fail(res, '/', 'expired');

  const { code, error } = req.query;
  if (error || typeof code !== 'string' || !code) {
    return fail(res, intent.returnTo, error === 'access_denied' ? 'access_denied' : error ? 'oauth_error' : 'missing_code');
  }

  try {
    const problem = await checkIntent(intent, req);
    if (problem) {
      logger.warn(`[Connections] ${provider} callback refused: ${problem}`);
      return fail(res, intent.returnTo, problem);
    }

    const token = await PROVIDERS[provider].exchange(code);
    // Without the email the account cannot be told apart from another; without a refresh token it
    // stops working within the hour.
    if (!token.email || !token.refreshToken) return fail(res, intent.returnTo, 'incomplete_access');

    const { connection, reconnected } = await saveConnection(intent, token);
    await audit(
      reconnected ? 'connection.reconnected' : 'connection.created',
      'Connection',
      connection.id,
      intent.userId,
      { provider },
      intent.organizationId
    );
    trackOrgEvent('connection_added', intent.organizationId, {
      profileId: intent.userId,
      properties: { provider, reconnected },
    });
    redirectToApp(res, intent.returnTo, `connection=${encodeURIComponent(connection.id)}`);
  } catch (err) {
    // Provider errors can quote the request back, so only the kind of failure is logged.
    logger.error(`[Connections] ${provider} code exchange failed: ${(err as Error).name}`);
    fail(res, intent.returnTo, 'exchange_failed');
  }
}
