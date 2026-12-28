import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  findWithCredentials: vi.fn(),
  updateCredentials: vi.fn(),
  setStatus: vi.fn(),
  tryLockForRefresh: vi.fn(),
}));
const log = vi.hoisted(() => vi.fn());

vi.mock('../../repositories/connectionRepository.js', () => ({
  connectionRepository: repo,
  createConnectionRepository: () => repo,
}));
vi.mock('../../lib/prisma.js', () => ({ prisma: { $transaction: (work: (tx: unknown) => unknown) => work({}) } }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: log, warn: log, error: log } }));

import { getConnectionAccessToken } from '../connectionCredentials.js';

const HOUR = 3_600_000;
const target = { id: 'c1', organizationId: 'o1', provider: 'microsoft' as const };
const row = (overrides: Record<string, unknown> = {}, expiresIn = HOUR) => ({
  id: 'c1',
  organizationId: 'o1',
  provider: 'microsoft',
  status: 'ACTIVE',
  credentials: { accessToken: 'old', refreshToken: 'refresh-1', expiresAt: new Date(Date.now() + expiresIn).toISOString() },
  ...overrides,
});
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('getConnectionAccessToken', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    repo.tryLockForRefresh.mockResolvedValue(true);
    fetchMock.mockImplementation(async () => reply({ access_token: 'new', refresh_token: 'refresh-2', expires_in: 3600 }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('returns a token that is still good without refreshing', async () => {
    repo.findWithCredentials.mockResolvedValue(row());
    await expect(getConnectionAccessToken(target)).resolves.toBe('old');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes once for parallel callers and keeps the rotated refresh token', async () => {
    repo.findWithCredentials.mockResolvedValue(row({}, 0));
    await expect(Promise.all([getConnectionAccessToken(target), getConnectionAccessToken(target)])).resolves.toEqual([
      'new',
      'new',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(repo.updateCredentials).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ accessToken: 'new', refreshToken: 'refresh-2' })
    );
  });

  it('uses what another worker refreshed instead of spending the old refresh token', async () => {
    repo.findWithCredentials
      .mockResolvedValueOnce(row({}, 0))
      .mockResolvedValue(row({ credentials: { ...row().credentials, accessToken: 'theirs' } }));
    await expect(getConnectionAccessToken(target)).resolves.toBe('theirs');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits while another worker holds the lock', async () => {
    repo.tryLockForRefresh.mockResolvedValue(false);
    repo.findWithCredentials
      .mockResolvedValueOnce(row({}, 0))
      .mockResolvedValue(row({ credentials: { ...row().credentials, accessToken: 'theirs' } }));
    await expect(getConnectionAccessToken(target)).resolves.toBe('theirs');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes a token the provider rejected although it looks valid', async () => {
    repo.findWithCredentials.mockResolvedValue(row());
    await expect(getConnectionAccessToken(target, 'old')).resolves.toBe('new');
  });

  it('marks a revoked account and says so without quoting the provider', async () => {
    repo.findWithCredentials.mockResolvedValue(row({}, 0));
    fetchMock.mockResolvedValue(reply({ error: 'invalid_grant', error_description: 'token refresh-1 revoked' }, 400));

    const error = await getConnectionAccessToken(target).catch((e) => e);
    expect(error).toMatchObject({ nonRetryable: true, message: expect.stringContaining('connected again') });
    expect(repo.setStatus).toHaveBeenCalledWith('c1', 'NEEDS_RECONNECT');
    expect(JSON.stringify([error.message, log.mock.calls])).not.toContain('refresh-1');
  });

  it('keeps the account when the provider merely has a bad day', async () => {
    repo.findWithCredentials.mockResolvedValue(row({}, 0));
    fetchMock.mockResolvedValue(reply({ error: 'temporarily_unavailable' }, 503));

    const error = await getConnectionAccessToken(target).catch((e) => e);
    expect(error.nonRetryable).toBeUndefined();
    expect(repo.setStatus).not.toHaveBeenCalled();
    expect(repo.updateCredentials).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['from another organization', row({ organizationId: 'o2' })],
    ['from another provider', row({ provider: 'google' })],
    ['waiting to be reconnected', row({ status: 'NEEDS_RECONNECT' })],
  ])('refuses an account that is %s', async (_label, stored) => {
    repo.findWithCredentials.mockResolvedValue(stored);
    await expect(getConnectionAccessToken(target)).rejects.toMatchObject({ nonRetryable: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
