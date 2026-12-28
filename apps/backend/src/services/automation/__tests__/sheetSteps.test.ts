import { beforeEach, describe, expect, it, vi } from 'vitest';

/** In-memory stand-in for the step tables; transactions run one after another like the advisory lock makes them. */
const db = vi.hoisted(() => ({
  states: new Map<string, any>(),
  receipts: new Map<string, Set<string>>(),
  jobs: new Set<string>(),
  /** The published graph, which a caller's copy may lag behind. */
  liveGraph: null as unknown,
}));
const repo = vi.hoisted(() => ({
  lockStep: async () => {},
  findLiveGraph: async () => db.liveGraph,
  findState: async (_a: string, n: string) => (db.states.has(n) ? { data: structuredClone(db.states.get(n)) } : null),
  saveState: async (_a: string, n: string, data: any) => void db.states.set(n, structuredClone(data)),
  deleteStates: async (_a: string, ids: string[]) => ids.forEach((n) => db.states.delete(n)),
  deleteReceipts: async (_a: string, ids: string[]) => ids.forEach((n) => db.receipts.delete(n)),
  deleteJobs: async (_a: string, ids: string[]) => ids.forEach((n) => db.jobs.delete(n)),
  listOwnedNodeIds: async () => [...new Set([...db.states.keys(), ...db.receipts.keys(), ...db.jobs])],
  findReceivedIds: async (_a: string, n: string, ids: string[]) => ids.filter((id) => db.receipts.get(n)?.has(id)),
  addReceipts: async (_a: string, n: string, ids: string[]) =>
    void db.receipts.set(n, new Set([...(db.receipts.get(n) ?? []), ...ids])),
}));
const getHandler = vi.hoisted(() => vi.fn());
const accessToken = vi.hoisted(() => vi.fn());
const canUseConnectionId = vi.hoisted(() => vi.fn());

vi.mock('../../../repositories/automationStepRepository.js', () => ({
  automationStepRepository: repo,
  createAutomationStepRepository: () => repo,
}));
vi.mock('../../../lib/prisma.js', () => {
  let queue: Promise<unknown> = Promise.resolve();
  const $transaction = (work: (tx: unknown) => Promise<unknown>) => (queue = queue.catch(() => {}).then(() => work({})));
  return { prisma: { $transaction } };
});
vi.mock('../../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../../plugins/core/registry.js', () => ({ getPluginHandler: getHandler }));
vi.mock('../../../plugins/core/context.js', () => ({
  createPluginContext: (_update: unknown, _key: unknown, _analytics: unknown, sheetStore: unknown) => ({ sheetStore }),
}));
vi.mock('../../connectionService.js', () => ({ canUseConnectionId }));
vi.mock('../../connectionCredentials.js', () => ({
  getConnectionAccessToken: accessToken,
  missingConnectionMessage: () => 'Choose an account',
}));

import type { SheetStore } from '../../../plugins/core/sheetStore.js';
import { runSheetStep, syncSheetSteps } from '../sheetSteps.js';

/** Publishes these settings and returns the automation as a caller would load it now. */
const automation = (config: Record<string, unknown> | null, status = 'ACTIVE') => {
  db.liveGraph = {
    nodes: config ? [{ id: 's', type: 'action', data: { actionType: 'google-sheets', config } }] : [],
    edges: [],
  };
  return { id: 'a1', formId: 'f1', organizationId: 'o1', status, graph: db.liveGraph };
};
const event = (data = {}) => ({ type: 'form.submitted' as const, formId: 'f1', organizationId: 'o1', data, timestamp: new Date() });

describe('sheet steps', () => {
  let created: number;
  let renamed: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    db.states.clear();
    db.receipts.clear();
    db.jobs.clear();
    db.liveGraph = null;
    created = 0;
    renamed = [];
    accessToken.mockResolvedValue('token');
    // A minimal sheet handler: creates the file when there is none, writes unsent responses once.
    getHandler.mockReturnValue(async (plugin: any, ev: any, { sheetStore: store }: { sheetStore: SheetStore }) => {
      await store.getAccessToken();
      if (ev.type === 'plugin.rename') {
        renamed.push(plugin.config.spreadsheetName);
        return { success: true };
      }
      if (!store.document.spreadsheetId) {
        created += 1;
        await store.saveDocument({ spreadsheetId: `file-${created}` }, plugin.config.spreadsheetName ?? 'Default');
      }
      if (ev.data.responseId) await store.receipts!.markSent([ev.data.responseId]);
      return { success: true, spreadsheetId: store.document.spreadsheetId ?? `file-${created}` };
    });
  });

  it('creates one file when several responses arrive at once', async () => {
    const target = automation({ connectionId: 'c1' });
    const results = await Promise.all(['r1', 'r2', 'r3'].map((id) => runSheetStep(target, 's', event({ responseId: id }), id)));

    expect(results.every((result) => result.spreadsheetId === 'file-1')).toBe(true);
    expect(created).toBe(1);
    expect(db.receipts.get('s')).toEqual(new Set(['r1', 'r2', 'r3']));
    expect(db.states.get('s').lease).toBeUndefined();
  });

  it("asks for tokens on behalf of the automation's organization", async () => {
    await runSheetStep(automation({ connectionId: 'c1' }), 's', event(), 'd');
    expect(accessToken).toHaveBeenCalledWith({ id: 'c1', organizationId: 'o1', provider: 'google' });
  });

  it('fails for good without an account and skips a step that was removed or replaced', async () => {
    expect(await runSheetStep(automation({}), 's', event(), 'd')).toMatchObject({ success: false, nonRetryable: true });
    expect(await runSheetStep(automation(null), 's', event(), 'd')).toMatchObject({ skipped: true });
    expect(await runSheetStep(automation({ connectionId: 'c' }), 's', event(), 'd', 'microsoft-sheets')).toMatchObject({
      skipped: true,
    });
    expect(getHandler).not.toHaveBeenCalled();
  });

  it('ignores a file id placed in the graph', async () => {
    await runSheetStep(automation({ connectionId: 'c1', spreadsheetId: 'victims-file' }), 's', event(), 'd');
    expect(db.states.get('s').document).toEqual({ spreadsheetId: 'file-1' });
  });

  it('starts over with a new file when the account or folder changes, not when the name does', async () => {
    await runSheetStep(automation({ connectionId: 'c1' }), 's', event({ responseId: 'r1' }), 'd');
    await runSheetStep(automation({ connectionId: 'c1', spreadsheetName: 'New' }), 's', event(), 'd');
    expect(created).toBe(1);

    await runSheetStep(automation({ connectionId: 'c1', destinationFolder: { id: 'x' } }), 's', event(), 'd');
    expect(created).toBe(2);
    expect(db.receipts.has('s')).toBe(false);
  });

  it('cannot write state once it was reset under it', async () => {
    getHandler.mockReturnValue(async (_p: any, _e: any, { sheetStore }: { sheetStore: SheetStore }) => {
      db.states.delete('s');
      await sheetStore.receipts!.markSent(['r1']);
    });
    await expect(runSheetStep(automation({ connectionId: 'c1' }), 's', event(), 'd')).rejects.toThrow(/changed while/);
    expect(db.receipts.has('s')).toBe(false);
    expect(db.states.has('s')).toBe(false);
  });

  describe('a caller with an older graph', () => {
    const settings = (connectionId: string) => ({ connectionId, spreadsheetName: connectionId });

    it('follows the published step and never undoes the publish', async () => {
      const old = automation(settings('c1'));
      await runSheetStep(old, 's', event({ responseId: 'r1' }), 'd1');
      const next = automation(settings('c2'));
      await runSheetStep(next, 's', event({ responseId: 'r2' }), 'd2');
      const published = structuredClone(db.states.get('s'));

      accessToken.mockClear();
      expect(await runSheetStep(old, 's', event({ responseId: 'r3' }), 'd3')).toMatchObject({ spreadsheetId: 'file-2' });
      expect(accessToken).toHaveBeenCalledWith(expect.objectContaining({ id: 'c2' }));
      await syncSheetSteps(old);
      await runSheetStep(next, 's', event({ responseId: 'r4' }), 'd4');

      expect(created).toBe(2);
      expect(db.states.get('s')).toEqual(published);
      expect(db.receipts.get('s')).toEqual(new Set(['r2', 'r3', 'r4']));
    });

    it('does nothing for a step that was removed', async () => {
      const old = automation(settings('c1'));
      automation(null);
      expect(await runSheetStep(old, 's', event(), 'd')).toMatchObject({ skipped: true });
      expect(db.states.size).toBe(0);
    });

    it('settles on one file when runs from before and after a publish overlap', async () => {
      const old = automation(settings('c1'));
      await runSheetStep(old, 's', event({ responseId: 'r0' }), 'd0');
      const next = automation(settings('c2'));
      const ids = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
      await Promise.all([
        syncSheetSteps(next, old.graph),
        ...ids.map((id, index) => runSheetStep(index % 2 ? next : old, 's', event({ responseId: id }), id)),
      ]);
      expect(created).toBe(2);
      expect(db.receipts.get('s')).toEqual(new Set(ids));
      expect(JSON.parse(db.states.get('s').binding)[1]).toBe('c2');
    });
  });

  it('checks the published account when a test run is limited to one person', async () => {
    const old = automation({ connectionId: 'mine' });
    automation({ connectionId: 'published-later' });
    canUseConnectionId.mockImplementation(async (id: string) => id === 'mine');
    const run = () => runSheetStep(old, 's', event(), 'd', undefined, 'bob');
    expect(await run()).toMatchObject({ success: false, nonRetryable: true });
    expect(canUseConnectionId).toHaveBeenCalledWith('published-later', 'o1', 'bob', expect.anything());
    expect(accessToken).not.toHaveBeenCalled();
    expect(db.states.size).toBe(0);

    canUseConnectionId.mockResolvedValue(true);
    expect(await run()).toMatchObject({ success: true });
  });

  it('takes over from a worker that died holding the lease', async () => {
    db.states.set('s', { lease: { owner: 'dead', until: Date.now() - 1 }, document: { spreadsheetId: 'kept' } });
    expect(await runSheetStep(automation({ connectionId: 'c1' }), 's', event(), 'd')).toMatchObject({ spreadsheetId: 'kept' });
  });

  describe('syncSheetSteps', () => {
    it('creates the file when switched on, and only then', async () => {
      await syncSheetSteps(automation({ connectionId: 'c1' }, 'PAUSED'));
      expect(created).toBe(0);
      await syncSheetSteps(automation({ connectionId: 'c1' }));
      await syncSheetSteps(automation({ connectionId: 'c1' }));
      expect(created).toBe(1);
    });

    it('renames the file once when its name changes', async () => {
      await syncSheetSteps(automation({ connectionId: 'c1', spreadsheetName: 'One' }));
      const next = automation({ connectionId: 'c1', spreadsheetName: ' Two ' });
      await syncSheetSteps(next);
      await syncSheetSteps(next);
      expect(renamed).toHaveLength(1);
      expect(db.states.get('s').fileName).toBe('Two');
    });

    it('forgets everything about a removed step', async () => {
      const before = automation({ connectionId: 'c1' });
      await runSheetStep(before, 's', event({ responseId: 'r1' }), 'd');
      db.jobs.add('s');
      await syncSheetSteps(automation(null), before.graph);
      expect([db.states.size, db.receipts.size, db.jobs.size]).toEqual([0, 0, 0]);
    });

    it('never throws', async () => {
      accessToken.mockRejectedValue(new Error('down'));
      await expect(syncSheetSteps(automation({ connectionId: 'c1' }))).resolves.toBeUndefined();
    });
  });
});
