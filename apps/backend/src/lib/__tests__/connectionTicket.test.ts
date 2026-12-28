import { describe, expect, it } from 'vitest';
import { issueConnectionTicket, verifyConnectionTicket, type ConnectionIntent } from '../connectionTicket.js';

const intent: ConnectionIntent = { userId: 'u1', organizationId: 'o1', provider: 'google', returnTo: '/automations/1' };
const NOW = 1_800_000_000_000;

describe('connection tickets', () => {
  it('returns the intent they were issued for', () => {
    expect(verifyConnectionTicket('start', 'google', issueConnectionTicket('start', intent, NOW), NOW)).toEqual(intent);
  });

  it('expire after five minutes', () => {
    const ticket = issueConnectionTicket('start', intent, NOW);
    expect(verifyConnectionTicket('start', 'google', ticket, NOW + 5 * 60_000)).toBeNull();
  });

  it('cannot be edited, reused for another purpose or used with another provider', () => {
    const ticket = issueConnectionTicket('start', intent, NOW);
    const [body, signature] = ticket.split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...payload, u: 'u2' })).toString('base64url');

    expect(verifyConnectionTicket('start', 'google', `${forged}.${signature}`, NOW)).toBeNull();
    expect(verifyConnectionTicket('callback', 'google', ticket, NOW)).toBeNull();
    expect(verifyConnectionTicket('start', 'microsoft', ticket, NOW)).toBeNull();
  });

  it.each([undefined, null, '', 'abc', 'a.b.c', ['a.b'], { a: 1 }])('rejects %j', (ticket) => {
    expect(verifyConnectionTicket('start', 'google', ticket, NOW)).toBeNull();
  });
});
