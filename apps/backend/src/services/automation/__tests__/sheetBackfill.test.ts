import { beforeEach, describe, expect, it, vi } from 'vitest';

const steps = vi.hoisted(() => ({
  lockStep: vi.fn(),
  findJob: vi.fn(),
  findRunningJob: vi.fn(),
  createJob: vi.fn(),
  updateRunningJob: vi.fn(),
  countUnsent: vi.fn(),
  listUnsent: vi.fn(),
  listStates: vi.fn(),
  listRunningJobs: vi.fn(),
}));
const findAutomation = vi.hoisted(() => vi.fn());
const findForm = vi.hoisted(() => vi.fn());
const runSheetStep = vi.hoisted(() => vi.fn());
const boss = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('../../../repositories/automationStepRepository.js', () => ({
  automationStepRepository: steps,
  createAutomationStepRepository: () => steps,
}));
vi.mock('../../../repositories/automationRepository.js', () => ({ automationRepository: { findById: findAutomation } }));
vi.mock('../../../repositories/formRepository.js', () => ({ formRepository: { findUnique: findForm } }));
vi.mock('../../../lib/prisma.js', () => ({ prisma: { $transaction: (work: (tx: unknown) => unknown) => work({}) } }));
vi.mock('../../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../boss.js', () => ({ AUTOMATION_BACKFILL_QUEUE: 'automation-backfill', getBoss: () => boss }));
vi.mock('../sheetSteps.js', () => ({ runSheetStep, readState: (row: any) => row?.data ?? {} }));

import * as backfill from '../sheetBackfill.js';

const condition = (value: string) => ({
  id: 'c',
  type: 'condition',
  data: { combinator: 'AND', rules: [{ fieldId: 'plan', operator: 'EQUALS', value }] },
});
const sheet = { id: 's', type: 'action', data: { actionType: 'google-sheets', config: { connectionId: 'c1' } } };
const conditional = {
  nodes: [
    { id: 't', type: 'trigger', data: {} },
    { id: 'd', type: 'delay', data: { amount: 2, unit: 'days' } },
    { id: 'm', type: 'action', data: { actionType: 'email', config: {} } },
    condition('pro'),
    sheet,
    { id: 'e', type: 'end' },
  ],
  edges: [
    { id: '1', source: 't', target: 'd' },
    { id: '2', source: 'd', target: 'm' },
    { id: '3', source: 'm', target: 'c' },
    { id: '4', source: 'c', target: 's', sourceHandle: 'true' },
    { id: '5', source: 'c', target: 'e', sourceHandle: 'false' },
  ],
};
const automation = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'a1',
    formId: 'f1',
    organizationId: 'o1',
    status: 'ACTIVE',
    triggerType: 'form.submitted',
    graph: conditional,
    ...overrides,
  }) as any;
const response = (id: string, plan: string) => ({
  id,
  data: { plan },
  submittedAt: new Date('2026-01-01T00:00:00Z'),
  quizScore: null,
  quizMaxScore: null,
  quizPercentage: null,
  quizPassed: null,
});
const job = (overrides = {}) => ({ data: { jobId: 'j1' }, retryCount: 0, retryLimit: 4, ...overrides }) as any;

describe('sheet backfill', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    steps.findJob.mockResolvedValue({ id: 'j1', status: 'running', automationId: 'a1', nodeId: 's' });
    steps.updateRunningJob.mockResolvedValue(true);
    steps.createJob.mockImplementation(async (data) => data);
    steps.listUnsent.mockResolvedValue([]);
    findAutomation.mockResolvedValue(automation());
    findForm.mockResolvedValue({ deletedAt: null });
    runSheetStep.mockResolvedValue({ success: true, rowsAppended: 1 });
  });

  describe('responseReachesStep', () => {
    it('honours conditions, ignores delays and other steps', () => {
      expect(backfill.responseReachesStep(automation(), 's', response('r', 'pro'))).toBe(true);
      expect(backfill.responseReachesStep(automation(), 's', response('r', 'free'))).toBe(false);
    });

    it('uses the digest filters of a schedule, not its conditions', () => {
      const digest = { id: 'g', type: 'digest', data: { filters: [{ fieldId: 'plan', operator: 'EQUALS', value: 'pro' }] } };
      const scheduled = automation({ triggerType: 'schedule', graph: { nodes: [digest, condition('never'), sheet], edges: [] } });
      expect(backfill.responseReachesStep(scheduled, 's', response('r', 'pro'))).toBe(true);
      expect(backfill.responseReachesStep(scheduled, 's', response('r', 'free'))).toBe(false);
    });

    it('survives a graph that loops', () => {
      const graph = { nodes: [{ id: 't', type: 'trigger' }], edges: [{ id: '1', source: 't', target: 't' }] };
      expect(backfill.responseReachesStep(automation({ graph }), 's', response('r', 'pro'))).toBe(false);
    });
  });

  describe('startAutomationBackfill', () => {
    it('queues a job for the responses that would reach the step', async () => {
      steps.listUnsent.mockResolvedValue([response('r1', 'pro'), response('r2', 'free')]);
      const { job: started } = await backfill.startAutomationBackfill(automation(), 's', 'u1');
      expect(started).toMatchObject({ status: 'running', totalCount: 1, startedById: 'u1' });
      expect(boss.send).toHaveBeenCalledWith('automation-backfill', { jobId: started.id }, expect.anything());
    });

    it('is done at once when nothing is missing', async () => {
      const { job: started } = await backfill.startAutomationBackfill(automation(), 's', 'u1');
      expect(started.status).toBe('completed');
      expect(boss.send).not.toHaveBeenCalled();
    });

    it('allows one job per step, unless the running one died', async () => {
      steps.listUnsent.mockResolvedValue([response('r1', 'pro')]);
      steps.findRunningJob.mockResolvedValue({ id: 'old', updatedAt: new Date() });
      await expect(backfill.startAutomationBackfill(automation(), 's', 'u1')).rejects.toMatchObject({
        extensions: { code: 'AUTOMATION_BACKFILL_RUNNING' },
      });

      steps.findRunningJob.mockResolvedValue({ id: 'old', updatedAt: new Date(0) });
      await expect(backfill.startAutomationBackfill(automation(), 's', 'u1')).resolves.toBeTruthy();
      expect(steps.updateRunningJob).toHaveBeenCalledWith('old', expect.objectContaining({ status: 'failed' }));
    });

    it('needs a published step on an automation that is on', async () => {
      await expect(backfill.startAutomationBackfill(automation({ status: 'PAUSED' }), 's', 'u')).rejects.toThrow(/Turn/);
      await expect(backfill.startAutomationBackfill(automation(), 'm', 'u')).rejects.toThrow(/Publish/);
    });
  });

  describe('processBackfillBatch', () => {
    it('writes only matching responses through the one step, then queues the next batch', async () => {
      steps.listUnsent.mockResolvedValue([response('r1', 'pro'), response('r2', 'free')]);
      await backfill.processBackfillBatch(boss as any, job());

      expect(runSheetStep).toHaveBeenCalledTimes(1);
      const [, nodeId, event] = runSheetStep.mock.calls[0];
      expect(nodeId).toBe('s');
      expect(event).toMatchObject({ type: 'automation.backfill', data: { __digestResponses: [{ id: 'r1' }] } });
      expect(boss.send.mock.calls[0][1]).toEqual({ jobId: 'j1', cursor: { submittedAt: '2026-01-01T00:00:00.000Z', id: 'r2' } });
    });

    it('continues after the cursor and completes when nothing is left', async () => {
      const cursor = { submittedAt: '2026-01-01T00:00:00.000Z', id: 'r2' };
      await backfill.processBackfillBatch(boss as any, job({ data: { jobId: 'j1', cursor } }));
      expect(steps.listUnsent.mock.lastCall![4]).toEqual({ submittedAt: new Date(cursor.submittedAt), id: 'r2' });
      expect(steps.updateRunningJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'completed' }));
      expect(boss.send).not.toHaveBeenCalled();
    });

    it('stops once cancelled, before or during a batch', async () => {
      steps.findJob.mockResolvedValueOnce({ id: 'j1', status: 'cancelled' });
      await backfill.processBackfillBatch(boss as any, job());
      expect(runSheetStep).not.toHaveBeenCalled();

      steps.listUnsent.mockResolvedValue([response('r1', 'pro')]);
      steps.updateRunningJob.mockResolvedValue(false);
      await backfill.processBackfillBatch(boss as any, job());
      expect(boss.send).not.toHaveBeenCalled();
    });

    it.each([
      ['the automation is paused', () => findAutomation.mockResolvedValue(automation({ status: 'PAUSED' }))],
      ['the form was deleted', () => findForm.mockResolvedValue({ deletedAt: new Date() })],
    ])('stops when %s', async (_label, arrange) => {
      arrange();
      steps.listUnsent.mockResolvedValue([response('r1', 'pro')]);
      await backfill.processBackfillBatch(boss as any, job());
      expect(runSheetStep).not.toHaveBeenCalled();
      expect(steps.updateRunningJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'cancelled' }));
    });

    it('retries a passing failure and gives up on the last attempt or when a person has to act', async () => {
      steps.listUnsent.mockResolvedValue([response('r1', 'pro')]);
      runSheetStep.mockResolvedValue({ success: false, error: 'busy' });
      await expect(backfill.processBackfillBatch(boss as any, job())).rejects.toThrow('busy');
      expect(steps.updateRunningJob).not.toHaveBeenCalled();

      const failed = expect.objectContaining({ status: 'failed', errorMessage: 'busy' });
      await backfill.processBackfillBatch(boss as any, job({ retryCount: 4 }));
      expect(steps.updateRunningJob).toHaveBeenLastCalledWith('j1', failed);

      runSheetStep.mockResolvedValue({ success: false, error: 'reconnect', nonRetryable: true });
      await backfill.processBackfillBatch(boss as any, job());
      expect(steps.updateRunningJob).toHaveBeenLastCalledWith('j1', expect.objectContaining({ errorMessage: 'reconnect' }));
    });
  });

  it('resumes only jobs nothing is working on any more', async () => {
    steps.listRunningJobs.mockResolvedValue([
      { id: 'dead', updatedAt: new Date(0) },
      { id: 'alive', updatedAt: new Date() },
    ]);
    await backfill.resumeStaleBackfills(boss as any);
    expect(boss.send.mock.calls.map((call) => call[1])).toEqual([{ jobId: 'dead' }]);
  });
});
