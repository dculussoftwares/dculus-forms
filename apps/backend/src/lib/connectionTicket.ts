import { createHmac, timingSafeEqual } from 'crypto';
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

const TTL_MS: Record<TicketPurpose, number> = { start: 5 * 60 * 1000, callback: 10 * 60 * 1000 };
const MAX_TICKET_LENGTH = 4096;

const sign = (purpose: TicketPurpose, body: string): Buffer => {
  const key = createHmac('sha256', authConfig.secret).update(`dculus-connection-ticket-v1:${purpose}`).digest();
  return createHmac('sha256', key).update(body).digest();
};

export function issueConnectionTicket(purpose: TicketPurpose, intent: ConnectionIntent, now = Date.now()): string {
  const { userId, organizationId, provider, returnTo } = intent;
  const body = Buffer.from(
    JSON.stringify({ u: userId, o: organizationId, p: provider, r: returnTo, e: now + TTL_MS[purpose] })
  ).toString('base64url');
  return `${body}.${sign(purpose, body).toString('base64url')}`;
}

/** The intent, or null when the ticket is malformed, tampered with, expired or for another purpose or provider. */
export function verifyConnectionTicket(
  purpose: TicketPurpose,
  provider: ConnectionProvider,
  ticket: unknown,
  now = Date.now()
): ConnectionIntent | null {
  if (typeof ticket !== 'string' || ticket.length > MAX_TICKET_LENGTH) return null;
  const [body, signature, ...rest] = ticket.split('.');
  if (!body || !signature || rest.length > 0) return null;

  const expected = sign(purpose, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, any>;
  if (payload.p !== provider || typeof payload.e !== 'number' || payload.e <= now) return null;
  return { userId: payload.u, organizationId: payload.o, provider, returnTo: payload.r };
}
