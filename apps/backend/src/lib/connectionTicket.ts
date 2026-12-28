import { hkdfSync } from 'crypto';
import { signJWT, verifyJWT } from 'better-auth/crypto';
import { authConfig } from './env.js';

/**
 * Signed, short-lived statement "user U is connecting a P account for organization O".
 *
 * It only carries intent. Following a ticket link must never be enough to connect an account: anyone
 * could send their own link to somebody else and receive that person's Google access. The OAuth
 * routes therefore also require the browser to be signed in as the ticket's user.
 */
export type ConnectionProvider = 'google' | 'microsoft';

export interface ConnectionIntent {
  userId: string;
  organizationId: string;
  provider: ConnectionProvider;
  returnTo: string;
}

/** `start` opens the flow; `callback` travels in the OAuth state while the person consents. */
type TicketPurpose = 'start' | 'callback';

const TTL_SECONDS: Record<TicketPurpose, number> = { start: 5 * 60, callback: 10 * 60 };
const MAX_TICKET_LENGTH = 4096;

/** One key per purpose, so neither the other ticket nor any other JWT signed with the app secret is accepted. */
const signingKey = (purpose: TicketPurpose): string =>
  Buffer.from(hkdfSync('sha256', authConfig.secret, '', `dculus-connection-ticket-v2:${purpose}`, 32)).toString('base64url');

export const issueConnectionTicket = (purpose: TicketPurpose, intent: ConnectionIntent): Promise<string> => {
  const { userId, organizationId, provider, returnTo } = intent;
  return signJWT({ userId, organizationId, provider, returnTo }, signingKey(purpose), TTL_SECONDS[purpose]);
};

/** The intent, or null when the ticket is malformed, tampered with, expired or for another purpose or provider. */
export async function verifyConnectionTicket(
  purpose: TicketPurpose,
  provider: ConnectionProvider,
  ticket: unknown
): Promise<ConnectionIntent | null> {
  if (typeof ticket !== 'string' || ticket.length > MAX_TICKET_LENGTH) return null;
  const claims = await verifyJWT<ConnectionIntent>(ticket, signingKey(purpose));
  if (!claims || claims.provider !== provider) return null;
  return { userId: claims.userId, organizationId: claims.organizationId, provider, returnTo: claims.returnTo };
}
