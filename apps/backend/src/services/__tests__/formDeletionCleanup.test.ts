import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listActiveIdsByForm: vi.fn(),
  pauseByIds: vi.fn(),
  cancelRunsForAutomation: vi.fn(),
  unscheduleAutomationCron: vi.fn(),
}));

vi.mock('../../repositories/automationRepository.js', () => ({
  automationRepository: { listActiveIdsByForm: mocks.listActiveIdsByForm, pauseByIds: mocks.pauseByIds },
}));
vi.mock('../automation/triggerService.js', () => ({ cancelRunsForAutomation: mocks.cancelRunsForAutomation }));
vi.mock('../automation/cronSchedule.js', () => ({ unscheduleAutomationCron: mocks.unscheduleAutomationCron }));
vi.mock('../../lib/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { stopFormAutomations } from '../formDeletionCleanup.js';

describe('stopFormAutomations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.unscheduleAutomationCron.mockResolvedValue(undefined);
  });

  it('pauses, unschedules and cancels runs of active automations', async () => {
    mocks.listActiveIdsByForm.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);

    await stopFormAutomations('form-1');

    expect(mocks.pauseByIds).toHaveBeenCalledWith(['a1', 'a2']);
    expect(mocks.unscheduleAutomationCron).toHaveBeenCalledWith('a1');
    expect(mocks.unscheduleAutomationCron).toHaveBeenCalledWith('a2');
    expect(mocks.cancelRunsForAutomation).toHaveBeenCalledWith('a2', 'form deleted');
  });

  it('does nothing further when no automation is active', async () => {
    mocks.listActiveIdsByForm.mockResolvedValue([]);
    await stopFormAutomations('form-1');
    expect(mocks.pauseByIds).not.toHaveBeenCalled();
  });

  it('never throws, so the deletion itself always goes through', async () => {
    mocks.listActiveIdsByForm.mockRejectedValue(new Error('db down'));
    await expect(stopFormAutomations('form-1')).resolves.toBeUndefined();
  });
});
