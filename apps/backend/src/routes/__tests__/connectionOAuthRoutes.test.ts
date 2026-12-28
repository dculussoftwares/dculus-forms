import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  checkMembership: vi.fn(),
  saveConnection: vi.fn(),
  exchange: vi.fn(),
  log: vi.fn(),
}));

vi.mock('../../lib/better-auth.js', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('../../middleware/better-auth-middleware.js', () => ({ checkOrganizationMembership: mocks.checkMembership }));
vi.mock('../../services/connectionService.js', () => ({ saveConnection: mocks.saveConnection }));
vi.mock('../../lib/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../lib/productAnalyticsContext.js', () => ({ trackOrgEvent: vi.fn() }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: mocks.log, warn: mocks.log, error: mocks.log } }));
vi.mock('../../plugins/google-sheets/oauth.js', () => ({
  buildAuthUrl: (state: string) => `https://provider.test/auth?state=${state}`,
  exchangeCode: mocks.exchange,
}));
vi.mock('../../plugins/microsoft-sheets/oauth.js', () => ({
  buildMicrosoftAuthUrl: (state: string) => `https://provider.test/auth?state=${state}`,
  exchangeMicrosoftCode: mocks.exchange,
}));

import { issueConnectionTicket } from '../../lib/connectionTicket.js';
import { googleOAuthRouter } from '../google-oauth.js';
import { microsoftOAuthRouter } from '../microsoft-oauth.js';

const app = express();
app.use('/api', googleOAuthRouter);
app.use('/api', microsoftOAuthRouter);
// One server for the file: these tests make many requests and supertest would open a port for each.
const server = app.listen(0, '127.0.0.1');
afterAll(() => void server.close());

const TOKEN = { accessToken: 'secret-access', refreshToken: 'secret-refresh', expiresAt: 'x', email: 'me@example.com' };

describe.each(['google', 'microsoft'] as const)('%s connection flow', (provider) => {
  const intent = { userId: 'u1', organizationId: 'o1', provider, returnTo: '/automations/1' };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FORM_APP_URL = 'http://app.test';
    mocks.getSession.mockResolvedValue({ user: { id: 'u1' } });
    mocks.checkMembership.mockResolvedValue({ role: 'member' });
    mocks.exchange.mockResolvedValue(TOKEN);
    mocks.saveConnection.mockResolvedValue({ connection: { id: 'conn-1' }, reconnected: false });
  });

  const start = async () =>
    request(server)
      .get(`/api/integrations/${provider}/auth`)
      .query({ ticket: await issueConnectionTicket('start', intent) });

  const begin = async () => {
    const res = await start();
    return {
      state: new URL(res.headers.location).searchParams.get('state')!,
      cookie: (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0],
    };
  };

  const callback = (state: string, cookie: string | undefined, query: Record<string, string> = { code: 'abc' }) => {
    const req = request(server).get(`/api/integrations/${provider}/callback`).query({ ...query, state });
    return cookie ? req.set('Cookie', cookie) : req;
  };

  it('stores the account and sends only its id to the browser', async () => {
    const { state, cookie } = await begin();
    const res = await callback(state, cookie);

    expect(res.headers.location).toBe('http://app.test/automations/1#connection=conn-1');
    expect(mocks.saveConnection).toHaveBeenCalledWith(intent, TOKEN);
    expect(JSON.stringify([res.headers, mocks.log.mock.calls])).not.toContain('secret-');
  });

  it('does not start for a browser signed in as somebody else', async () => {
    mocks.getSession.mockResolvedValue({ user: { id: 'victim' } });
    const res = await start();

    expect(res.headers.location).toBe('http://app.test/automations/1#connection_error=session_mismatch');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('does not finish for a browser that is signed out or signed in as somebody else', async () => {
    const { state, cookie } = await begin();
    for (const session of [null, { user: { id: 'victim' } }]) {
      mocks.getSession.mockResolvedValue(session);
      const res = await callback(state, cookie);
      expect(res.headers.location).toContain('#connection_error=session_mismatch');
    }
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.saveConnection).not.toHaveBeenCalled();
  });

  it('refuses a person who left the organization meanwhile', async () => {
    const { state, cookie } = await begin();
    mocks.checkMembership.mockResolvedValue(null);
    const res = await callback(state, cookie);

    expect(res.headers.location).toContain('#connection_error=not_a_member');
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it('refuses a state that is not bound to this browser', async () => {
    const { state } = await begin();
    const res = await callback(state, undefined);

    expect(res.headers.location).toBe('http://app.test/#connection_error=invalid_state');
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it.each([
    ['no ticket', { return_to: '/forms/1' }],
    ['a forged ticket', { ticket: 'forged.ticket' }],
  ])('refuses to start with %s', async (_label, query) => {
    const res = await request(server).get(`/api/integrations/${provider}/auth`).query(query);

    expect(res.headers.location).toBe('http://app.test/#connection_error=expired');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('refuses a state that carries no ticket, even when the nonce matches', async () => {
    const state = Buffer.from(JSON.stringify({ n: 'nonce', r: '/forms/1' })).toString('base64url');
    const res = await callback(state, `dculus_oauth_state_${provider}=nonce`);

    expect(res.headers.location).toBe('http://app.test/#connection_error=invalid_state');
    expect(mocks.exchange).not.toHaveBeenCalled();
  });

  it.each([
    ['refresh token', { refreshToken: undefined }],
    ['email', { email: '' }],
  ])('refuses access without a %s', async (_label, missing) => {
    const { state, cookie } = await begin();
    mocks.exchange.mockResolvedValue({ ...TOKEN, ...missing });
    const res = await callback(state, cookie);

    expect(res.headers.location).toContain('#connection_error=incomplete_access');
    expect(mocks.saveConnection).not.toHaveBeenCalled();
  });

  it('reports a declined consent and hides what the provider said when the exchange fails', async () => {
    const declined = await begin();
    expect((await callback(declined.state, declined.cookie, { error: 'access_denied' })).headers.location).toContain(
      '#connection_error=access_denied'
    );

    const failing = await begin();
    mocks.exchange.mockRejectedValue(new Error('400 {"code":"secret-code"}'));
    expect((await callback(failing.state, failing.cookie)).headers.location).toContain('#connection_error=exchange_failed');
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain('secret-');
  });
});
