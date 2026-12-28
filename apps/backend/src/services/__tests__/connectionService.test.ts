import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  findById: vi.fn(),
  listByIds: vi.fn(),
  listByOrganization: vi.fn(),
  listUsage: vi.fn(),
  setShared: vi.fn(),
  deleteById: vi.fn(),
  lockForUse: vi.fn(),
  lockForDelete: vi.fn(),
  upsertForUser: vi.fn(),
}));
const members = vi.hoisted(() => ({ findMany: vi.fn() }));
const accessToken = vi.hoisted(() => vi.fn());

vi.mock('../../repositories/connectionRepository.js', () => ({
  connectionRepository: repo,
  createConnectionRepository: () => repo,
}));
vi.mock('../../lib/prisma.js', () => ({ prisma: { $transaction: (work: (tx: unknown) => unknown) => work({}) } }));
vi.mock('../../repositories/memberRepository.js', () => ({ memberRepository: members }));
vi.mock('../connectionCredentials.js', () => ({ getConnectionAccessToken: accessToken }));

import { verifyConnectionTicket } from '../../lib/connectionTicket.js';
import * as service from '../connectionService.js';

const connection = (overrides: Record<string, unknown> = {}) => ({
  id: 'c1',
  organizationId: 'o1',
  provider: 'google',
  accountEmail: 'ann@example.com',
  shared: false,
  status: 'ACTIVE',
  connectedById: 'ann',
  connectedBy: { id: 'ann', name: 'Ann' },
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});
const code = (value: string) => ({ extensions: expect.objectContaining({ code: value }) });
const sheetGraph = (connectionId: string) => ({
  nodes: [{ id: 's', type: 'action', data: { actionType: 'google-sheets', config: { connectionId } } }],
  edges: [],
});

describe('connectionService', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // ann connected the account; olga owns the organization; bob is a plain member.
    members.findMany.mockResolvedValue([
      { userId: 'ann', role: 'member' },
      { userId: 'olga', role: 'owner' },
      { userId: 'bob', role: 'member' },
    ]);
    repo.findById.mockResolvedValue(connection());
    repo.listUsage.mockResolvedValue([]);
  });

  describe('listConnections', () => {
    it('hides a private account from everyone but the connector, owners included', async () => {
      repo.listByOrganization.mockResolvedValue([connection()]);
      expect(await service.listConnections('ann', 'o1')).toHaveLength(1);
      expect(await service.listConnections('olga', 'o1')).toEqual([]);
      expect(await service.listConnections('bob', 'o1')).toEqual([]);
    });

    it('shows a shared account to all, manageable by the connector and owners only', async () => {
      repo.listByOrganization.mockResolvedValue([connection({ shared: true })]);
      expect(await service.listConnections('bob', 'o1')).toMatchObject([{ isMine: false, canManage: false, canShare: false }]);
      expect(await service.listConnections('olga', 'o1')).toMatchObject([{ isMine: false, canManage: true, canShare: false }]);
    });

    it('tells owners about accounts whose connector left or was deleted', async () => {
      repo.listByOrganization.mockResolvedValue([
        connection({ connectedById: 'gone', connectedBy: { id: 'gone', name: 'Gone' } }),
        connection({ id: 'c2', connectedById: null, connectedBy: null }),
      ]);
      expect((await service.listConnections('olga', 'o1')).map((c) => c.needsReplacing)).toEqual([true, true]);
      expect(await service.listConnections('bob', 'o1')).toEqual([]);
    });

    it('never returns credentials', async () => {
      repo.listByOrganization.mockResolvedValue([connection({ credentials: { accessToken: 'secret' } })]);
      expect(JSON.stringify(await service.listConnections('ann', 'o1'))).not.toContain('secret');
    });
  });

  describe('setConnectionShared', () => {
    beforeEach(() => repo.setShared.mockImplementation(async (_id, shared) => connection({ shared })));

    it('lets the connector share and stop sharing', async () => {
      expect((await service.setConnectionShared('c1', true, 'ann')).view).toMatchObject({ shared: true, canShare: true });
      expect((await service.setConnectionShared('c1', false, 'ann')).view.shared).toBe(false);
    });

    it("does not let an organization owner share a member's private account", async () => {
      await expect(service.setConnectionShared('c1', true, 'olga')).rejects.toMatchObject(code('CONNECTION_NOT_ALLOWED'));
      expect(repo.setShared).not.toHaveBeenCalled();
    });

    it('lets an organization owner stop sharing, without being able to undo it', async () => {
      repo.findById.mockResolvedValue(connection({ shared: true }));
      expect((await service.setConnectionShared('c1', false, 'olga')).view).toMatchObject({
        shared: false,
        canManage: true,
        canShare: false,
      });
    });

    it.each([
      ['left', { connectedById: 'gone', connectedBy: { id: 'gone', name: 'Gone' } }],
      ['was deleted', { connectedById: null, connectedBy: null }],
    ])('an account whose connector %s can be unshared or deleted by an owner, never shared', async (_label, gone) => {
      repo.findById.mockResolvedValue(connection({ ...gone, shared: true }));
      for (const userId of ['olga', 'gone', 'bob']) {
        await expect(service.setConnectionShared('c1', true, userId)).rejects.toThrow();
      }
      expect(repo.setShared).not.toHaveBeenCalled();
      await service.setConnectionShared('c1', false, 'olga');
      expect(repo.setShared).toHaveBeenCalledWith('c1', false);
      await service.deleteConnection('c1', 'olga');
      expect(repo.deleteById).toHaveBeenCalledWith('c1');
    });
  });

  describe('managing', () => {
    it('looks like an unknown id to somebody outside the organization', async () => {
      for (const call of [
        service.setConnectionShared('c1', true, 'stranger'),
        service.deleteConnection('c1', 'stranger'),
        service.getConnectionUsage('c1', 'stranger'),
        service.getPickerToken('c1', 'stranger'),
      ]) {
        await expect(call).rejects.toMatchObject(code('CONNECTION_NOT_FOUND'));
      }
    });

    it('is refused to a member who neither connected it nor owns the organization', async () => {
      await expect(service.setConnectionShared('c1', true, 'bob')).rejects.toMatchObject(code('CONNECTION_NOT_ALLOWED'));
      await expect(service.deleteConnection('c1', 'bob')).rejects.toMatchObject(code('CONNECTION_NOT_ALLOWED'));
      expect(repo.setShared).not.toHaveBeenCalled();
    });

    it('is refused to a connector who left the organization', async () => {
      members.findMany.mockResolvedValue([{ userId: 'olga', role: 'owner' }]);
      await expect(service.deleteConnection('c1', 'ann')).rejects.toMatchObject(code('CONNECTION_NOT_FOUND'));
      await expect(service.getPickerToken('c1', 'ann')).rejects.toMatchObject(code('CONNECTION_NOT_FOUND'));
    });

    it('does not delete an account in use and names the automations', async () => {
      const usage = [{ automationId: 'a1', automationName: 'A', formId: 'f1', formTitle: 'F' }];
      repo.listUsage.mockResolvedValue(usage);
      await expect(service.deleteConnection('c1', 'ann')).rejects.toMatchObject({
        extensions: { code: 'CONNECTION_IN_USE', automations: usage },
      });
      expect(repo.deleteById).not.toHaveBeenCalled();
      expect(repo.listUsage).toHaveBeenCalledWith('c1', 'o1', 'google-sheets');
    });
  });

  it('checks usage and deletes under the lock that writers of a graph share', async () => {
    await service.deleteConnection('c1', 'ann');
    const order = [repo.lockForDelete, repo.listUsage, repo.deleteById].map((fn) => fn.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  describe('writeUsingConnections', () => {
    it('writes only while every account still exists', async () => {
      const write = vi.fn().mockResolvedValue('written');
      repo.listByIds.mockResolvedValue([connection()]);
      await expect(service.writeUsingConnections(['c1', 'c1'], write)).resolves.toBe('written');
      expect(repo.lockForUse).toHaveBeenCalledWith(['c1']);

      write.mockClear();
      repo.listByIds.mockResolvedValue([]);
      await expect(service.writeUsingConnections(['c1'], write)).rejects.toMatchObject(code('CONNECTION_NOT_FOUND'));
      expect(write).not.toHaveBeenCalled();
    });

    it('takes no lock for a graph without accounts', async () => {
      await service.writeUsingConnections([], async () => null);
      expect(repo.lockForUse).not.toHaveBeenCalled();
    });
  });

  it('canUseStepAccounts needs every account to be mine or shared', async () => {
    repo.listByIds.mockResolvedValue([connection()]);
    expect(await service.canUseStepAccounts(sheetGraph('c1'), 'o1', 'ann')).toBe(true);
    expect(await service.canUseStepAccounts(sheetGraph('c1'), 'o1', 'bob')).toBe(false);
    repo.listByIds.mockResolvedValue([connection({ shared: true })]);
    expect(await service.canUseStepAccounts(sheetGraph('c1'), 'o1', 'bob')).toBe(true);
  });

  it('canUseConnectionId answers for one account of this organization', async () => {
    expect(await service.canUseConnectionId('c1', 'o1', 'ann')).toBe(true);
    expect(await service.canUseConnectionId('c1', 'o1', 'bob')).toBe(false);
    repo.findById.mockResolvedValue(connection({ shared: true }));
    expect(await service.canUseConnectionId('c1', 'o1', 'bob')).toBe(true);
  });

  describe('getPickerToken', () => {
    it('is for the connector alone, even when the account is shared', async () => {
      repo.findById.mockResolvedValue(connection({ shared: true }));
      accessToken.mockResolvedValue('token');
      await expect(service.getPickerToken('c1', 'ann')).resolves.toBe('token');
      await expect(service.getPickerToken('c1', 'olga')).rejects.toMatchObject(code('CONNECTION_NOT_FOUND'));
    });

    it('asks to reconnect when access was revoked', async () => {
      accessToken.mockRejectedValue(Object.assign(new Error('x'), { nonRetryable: true }));
      await expect(service.getPickerToken('c1', 'ann')).rejects.toMatchObject(code('CONNECTION_NEEDS_RECONNECT'));
    });
  });

  describe('getStepConnection', () => {
    it('says who connected it but not which account to people who may not use it', async () => {
      const seen = await service.getStepConnection({ organizationId: 'o1' }, sheetGraph('c1'), 's', 'bob');
      expect(seen).toMatchObject({ connectedBy: { name: 'Ann' }, accountEmail: '', canManage: false });
      expect((await service.getStepConnection({ organizationId: 'o1' }, sheetGraph('c1'), 's', 'ann'))?.accountEmail).toBe(
        'ann@example.com'
      );
    });

    it('is null for another organization, an unknown step or no account', async () => {
      expect(await service.getStepConnection({ organizationId: 'o2' }, sheetGraph('c1'), 's', 'ann')).toBeNull();
      expect(await service.getStepConnection({ organizationId: 'o1' }, sheetGraph('c1'), 'x', 'ann')).toBeNull();
      expect(await service.getStepConnection({ organizationId: 'o1' }, sheetGraph(''), 's', 'ann')).toBeNull();
    });
  });

  it('loadConnectionFacts drops accounts of other organizations', async () => {
    repo.listByIds.mockResolvedValue([connection({ organizationId: 'o2', shared: true })]);
    expect((await service.loadConnectionFacts(sheetGraph('c1'), 'o1', 'ann')).size).toBe(0);
  });

  it('saveConnection normalises the email and reports a repaired row', async () => {
    repo.upsertForUser.mockResolvedValue(connection());
    const intent = { userId: 'ann', organizationId: 'o1', provider: 'google' as const, returnTo: '/' };
    const token = { accessToken: 'a', refreshToken: 'r', expiresAt: 'e', email: ' Ann@Example.com ' };
    const result = await service.saveConnection(intent, token);
    expect(repo.upsertForUser).toHaveBeenCalledWith(expect.objectContaining({ accountEmail: 'ann@example.com' }));
    expect(result.reconnected).toBe(true);
  });

  describe('startConnection', () => {
    const input = { organizationId: 'o1', provider: 'google', returnTo: 'https://evil.test' };

    it('returns a signed path and never an outside return address', async () => {
      Object.assign(process.env, { GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's', GOOGLE_REDIRECT_URI: 'u' });
      const url = await service.startConnection('ann', input);
      expect(url).toMatch(/^\/api\/integrations\/google\/auth\?ticket=/);
      const ticket = new URL(url, 'http://x').searchParams.get('ticket');
      expect(await verifyConnectionTicket('start', 'google', ticket)).toEqual({
        userId: 'ann',
        organizationId: 'o1',
        provider: 'google',
        returnTo: '/',
      });
    });

    it('refuses unknown and unconfigured providers', async () => {
      delete process.env.GOOGLE_REDIRECT_URI;
      await expect(service.startConnection('ann', input)).rejects.toThrow(/not set up/);
      await expect(service.startConnection('ann', { ...input, provider: 'toString' })).rejects.toThrow(/Unknown provider/);
    });
  });
});
