import { signJWT } from 'better-auth/crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { issueConnectionTicket, verifyConnectionTicket, type ConnectionIntent } from '../connectionTicket.js';
import { authConfig } from '../env.js';

const intent: ConnectionIntent = { userId: 'u1', organizationId: 'o1', provider: 'google', returnTo: '/automations/1' };
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('connection tickets', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('returns the intent they were issued for', async () => {
    expect(await verifyConnectionTicket('start', 'google', await issueConnectionTicket('start', intent))).toEqual(intent);
  });

  it.each([
    ['start', 5],
    ['callback', 10],
  ] as const)('%s tickets expire after %i minutes', async (purpose, minutes) => {
    const ticket = await issueConnectionTicket(purpose, intent);
    vi.setSystemTime(NOW + minutes * MINUTE - 1000);
    expect(await verifyConnectionTicket(purpose, 'google', ticket)).toEqual(intent);
    vi.setSystemTime(NOW + minutes * MINUTE);
    expect(await verifyConnectionTicket(purpose, 'google', ticket)).toBeNull();
  });

  it('cannot be edited, reused for another purpose or used with another provider', async () => {
    const ticket = await issueConnectionTicket('start', intent);
    const [header, body, signature] = ticket.split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    const forged = encode({ ...payload, userId: 'u2' });

    expect(await verifyConnectionTicket('start', 'google', `${header}.${forged}.${signature}`)).toBeNull();
    expect(await verifyConnectionTicket('start', 'google', `${encode({ alg: 'none' })}.${forged}.`)).toBeNull();
    expect(await verifyConnectionTicket('callback', 'google', ticket)).toBeNull();
    expect(await verifyConnectionTicket('start', 'google', await issueConnectionTicket('callback', intent))).toBeNull();
    expect(await verifyConnectionTicket('start', 'microsoft', ticket)).toBeNull();
  });

  it('are not interchangeable with other tokens signed with the app secret', async () => {
    const other = await signJWT({ ...intent }, authConfig.secret, 300);
    expect(await verifyConnectionTicket('start', 'google', other)).toBeNull();
  });

  it.each([undefined, null, '', 'abc', 'a.b', 'a.b.c', 'x'.repeat(5000), ['a.b.c'], { a: 1 }])('rejects %j', async (ticket) => {
    expect(await verifyConnectionTicket('start', 'google', ticket)).toBeNull();
  });
});
