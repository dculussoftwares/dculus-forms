import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({ updateIfDraftRevision: vi.fn(), updateAutomation: vi.fn(), createAutomation: vi.fn(), count: vi.fn() }));
const connections = vi.hoisted(() => ({ loadConnectionFacts: vi.fn(), listUsableConnectionIds: vi.fn(), writeUsingConnections: vi.fn() }));
const syncSheetSteps = vi.hoisted(() => vi.fn());

vi.mock('../../repositories/index.js', () => ({ automationRepository: repo, responseRepository: {} }));
vi.mock('../connectionService.js', () => connections);
vi.mock('../automation/sheetSteps.js', () => ({ syncSheetSteps }));
vi.mock('../automation/engine.js', () => ({ enqueueFirstStep: vi.fn(), enqueueRunStep: vi.fn() }));
vi.mock('../automation/triggerService.js', () => ({}));
vi.mock('../hocuspocus.js', () => ({ getFormSchemaFromHocuspocus: vi.fn().mockResolvedValue(null) }));
vi.mock('../formService.js', () => ({ getFormById: vi.fn().mockResolvedValue(null) }));
vi.mock('../../plugins/core/registry.js', () => ({ getAvailablePluginTypes: () => ['google-sheets', 'webhook'] }));
vi.mock('../../lib/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../lib/productAnalyticsContext.js', () => ({ trackOrgEvent: vi.fn() }));

import * as service from '../automationService.js';

const graph = (config: Record<string, unknown>) => ({
  nodes: [
    { id: 't', type: 'trigger', data: { triggerType: 'form.submitted' } },
    { id: 's', type: 'action', data: { actionType: 'google-sheets', config } },
    { id: 'e', type: 'end', data: {} },
  ],
  edges: [
    { id: '1', source: 't', target: 's' },
    { id: '2', source: 's', target: 'e' },
  ],
});
const automation = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'a1',
    formId: 'f1',
    organizationId: 'o1',
    name: 'A',
    status: 'PAUSED',
    triggerType: 'form.submitted',
    triggerConfig: null,
    graph: graph({}),
    draftGraph: null,
    version: 1,
    draftRevision: 3,
    ...overrides,
  }) as any;
const code = (value: string) => ({ extensions: expect.objectContaining({ code: value }) });

/** `ann-private` belongs to ann; everyone else may only use `shared`. */
const allow = (graphValue: any, _org: string, userId: string | null) =>
  Promise.resolve(
    new Map([
      ['ann-private', { provider: 'google', usable: userId === 'ann' }],
      ['shared', { provider: 'google', usable: userId !== null }],
    ])
  );

describe('accounts in automation saves', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    connections.loadConnectionFacts.mockImplementation(allow);
    repo.updateIfDraftRevision.mockImplementation(async (id, _revision, data) => automation({ ...data, id }));
    repo.updateAutomation.mockImplementation(async (id, data) => automation({ ...data, id }));
    connections.writeUsingConnections.mockImplementation((_ids, write) => write());
    repo.count.mockResolvedValue(0);
  });

  describe('saveAutomationDraft', () => {
    const save = (config: Record<string, unknown>, userId: string, source = automation(), options = {}) =>
      service.saveAutomationDraft(source, { graph: graph(config), baseRevision: 3, ...options }, userId);

    it("refuses somebody else's private account", async () => {
      await expect(save({ connectionId: 'ann-private' }, 'bob')).rejects.toMatchObject(code('CONNECTION_NOT_ALLOWED'));
      await expect(save({ connectionId: 'ann-private' }, 'bob', automation(), { force: true })).rejects.toMatchObject(
        code('CONNECTION_NOT_ALLOWED')
      );
      expect(repo.updateIfDraftRevision).not.toHaveBeenCalled();
    });

    it("lets an editor go on editing around a colleague's step, but reports that they cannot publish it", async () => {
      const source = automation({ draftGraph: graph({ connectionId: 'ann-private' }) });
      const { validationErrors } = await save({ connectionId: 'ann-private' }, 'bob', source);
      expect(validationErrors).toMatchObject([{ nodeId: 's', code: 'CONNECTION_NOT_ALLOWED' }]);
    });

    it('reports a conflict rather than a refusal when the draft is stale', async () => {
      await expect(save({ connectionId: 'ann-private' }, 'bob', automation({ draftRevision: 4 }))).rejects.toMatchObject(
        code('AUTOMATION_DRAFT_CONFLICT')
      );
    });

    it('never stores tokens or a file id sent by the client', async () => {
      await save({ connectionId: 'shared', spreadsheetId: 'victims-file', googleToken: { accessToken: 'x' } }, 'bob');
      const stored = JSON.stringify(repo.updateIfDraftRevision.mock.calls[0][2].draftGraph);
      expect(stored).toContain('shared');
      expect(stored).not.toMatch(/victims-file|googleToken/);
    });

    it('does not touch step state, nor does discarding', async () => {
      await save({ connectionId: 'shared' }, 'bob');
      await service.discardAutomationDraft({ id: 'a1' });
      expect(syncSheetSteps).not.toHaveBeenCalled();
    });
  });

  describe('settings of the wrong type', () => {
    const live = graph({ connectionId: 'ann-private' });
    const refused = {
      extensions: {
        code: 'AUTOMATION_INVALID_GRAPH',
        validationErrors: [expect.objectContaining({ nodeId: 's', code: 'INVALID_ACTION_CONFIG' })],
      },
    };
    const wrong = [
      { destinationFolder: { id: ['mine'], name: 'Mine' } },
      { destinationFolder: { id: { a: 1 }, name: 'Mine' } },
      { destinationFolder: { id: 'mine' } },
      { destinationFolder: 'mine' },
      { spreadsheetName: ['Leads'] },
      { worksheetName: 7 },
      { connectionId: ['ann-private'] },
    ].map((change) => graph({ connectionId: 'ann-private', ...change }));

    it.each(wrong)('are refused on draft save, update and publish %#', async (bad) => {
      const source = automation({ graph: live });
      await expect(service.saveAutomationDraft(source, { graph: bad, baseRevision: 3 }, 'bob')).rejects.toMatchObject(refused);
      await expect(service.updateAutomation(source, { graph: bad }, 'bob')).rejects.toMatchObject(refused);
      await expect(
        service.publishAutomation(automation({ graph: bad, draftGraph: bad }), { baseRevision: 3 }, 'ann')
      ).rejects.toMatchObject({ extensions: { code: 'AUTOMATION_INVALID_GRAPH' } });
      expect(repo.updateIfDraftRevision).not.toHaveBeenCalled();
      expect(repo.updateAutomation).not.toHaveBeenCalled();
    });

    it('do not include an unfinished step', async () => {
      const unfinished = graph({ connectionId: null, destinationFolder: null, spreadsheetName: '' });
      await expect(
        service.saveAutomationDraft(automation(), { graph: unfinished, baseRevision: 3 }, 'bob')
      ).resolves.toMatchObject({ validationErrors: [{ code: 'CONNECTION_REQUIRED' }] });
    });
  });

  it('writes every graph that names an account while that account cannot be deleted', async () => {
    const live = graph({ connectionId: 'shared' });
    await service.saveAutomationDraft(automation(), { graph: live, baseRevision: 3 }, 'bob');
    await service.updateAutomation(automation(), { graph: live }, 'bob');
    await service.publishAutomation(automation({ draftGraph: live }), { baseRevision: 3 }, 'bob');
    connections.listUsableConnectionIds.mockResolvedValue(new Set(['shared']));
    await service.duplicateAutomation(automation({ graph: live }), 'bob');
    expect(connections.writeUsingConnections).toHaveBeenCalledTimes(4);
    for (const [ids] of connections.writeUsingConnections.mock.calls) expect([...ids]).toContain('shared');
  });

  describe('publishAutomation', () => {
    const publish = (source: any, userId: string) =>
      service.publishAutomation(source, { baseRevision: 3, activate: true }, userId);

    it("does not publish a draft naming an account only its author may use", async () => {
      const source = automation({ draftGraph: graph({ connectionId: 'ann-private' }) });
      await expect(publish(source, 'bob')).rejects.toMatchObject({
        extensions: {
          code: 'AUTOMATION_INVALID_GRAPH',
          validationErrors: [expect.objectContaining({ code: 'CONNECTION_NOT_ALLOWED' })],
        },
      });
      await expect(publish(source, 'ann')).resolves.toBeTruthy();
    });

    it("publishes other changes around an account the live step already uses, then syncs the files", async () => {
      const live = graph({ connectionId: 'ann-private' });
      const source = automation({ graph: live, draftGraph: live });
      const published = await publish(source, 'bob');
      expect(syncSheetSteps).toHaveBeenCalledWith(published, live);
    });

    it('needs an account on every sheet step', async () => {
      await expect(publish(automation(), 'ann')).rejects.toMatchObject({
        extensions: { validationErrors: [expect.objectContaining({ code: 'CONNECTION_REQUIRED' })] },
      });
    });
  });

  it("updateAutomation refuses somebody else's private account even while paused", async () => {
    await expect(
      service.updateAutomation(automation(), { graph: graph({ connectionId: 'ann-private' }) }, 'bob')
    ).rejects.toMatchObject(code('CONNECTION_NOT_ALLOWED'));
    expect(repo.updateAutomation).not.toHaveBeenCalled();
  });

  it('switching on needs an existing account but not permission to pick it', async () => {
    await expect(
      service.setAutomationStatus(automation({ graph: graph({ connectionId: 'ann-private' }) }), 'ACTIVE')
    ).resolves.toBeTruthy();
    await expect(
      service.setAutomationStatus(automation({ graph: graph({ connectionId: 'deleted' }) }), 'ACTIVE')
    ).rejects.toMatchObject(code('AUTOMATION_INVALID_GRAPH'));
  });

  it('duplicating keeps only accounts the person may use, and never a file', async () => {
    const source = automation({
      graph: graph({ connectionId: 'ann-private', destinationFolder: { id: 'f' }, spreadsheetId: 's1' }),
    });
    const copied = async (usable: string[]) => {
      connections.listUsableConnectionIds.mockResolvedValue(new Set(usable));
      await service.duplicateAutomation(source, 'bob');
      return repo.createAutomation.mock.lastCall![0].graph.nodes[1];
    };

    expect((await copied([])).data.config).toEqual({});
    const kept = await copied(['ann-private']);
    expect(kept.data.config).toEqual({ connectionId: 'ann-private', destinationFolder: { id: 'f' } });
    expect(kept.id).not.toBe('s');
  });
});
