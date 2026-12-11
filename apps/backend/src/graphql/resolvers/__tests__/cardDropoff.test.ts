import { describe, it, expect, vi, beforeEach } from 'vitest';
import { analyticsResolvers } from '../analytics.js';
import { analyticsService } from '../../../services/analyticsService.js';
import * as formService from '../../../services/formService.js';
import * as formSharingModule from '../formSharing.js';
import * as hocuspocus from '../../../services/hocuspocus.js';
import * as betterAuthMiddleware from '../../../middleware/better-auth-middleware.js';

vi.mock('../../../services/analyticsService.js');
vi.mock('../../../services/formService.js');
vi.mock('../../../services/responseService.js');
vi.mock('../../../subscriptions/events.js');
vi.mock('../../../services/hocuspocus.js');
vi.mock('../formSharing.js');
vi.mock('../../../middleware/better-auth-middleware.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../middleware/better-auth-middleware.js')>();
  return { ...actual, requireAuth: vi.fn(), requireOrganizationMembership: vi.fn() };
});
vi.mock('../../../lib/logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

const input = { formId: 'f1', sessionId: 'session-12345', stepKey: 'p1::a', stepIndex: 1, stepCount: 3 };
const ctx = { auth: { user: { id: 'u1' }, isAuthenticated: true } } as never;

describe('Mutation: trackFormStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(formService.getFormById).mockResolvedValue({ id: 'f1', isPublished: true } as never);
    vi.mocked(analyticsService.updateFurthestStep).mockResolvedValue(1);
  });

  it('records progress for a published form without auth', async () => {
    const r = await analyticsResolvers.Mutation.trackFormStep({}, { input });
    expect(r).toEqual({ success: true });
    expect(analyticsService.updateFurthestStep).toHaveBeenCalledWith(input);
  });

  it('rejects oversize keys, bad indexes and bad session ids', async () => {
    for (const bad of [
      { ...input, stepKey: 'x'.repeat(201) },
      { ...input, stepIndex: 501, stepCount: 600 },
      { ...input, stepIndex: -1 },
      { ...input, sessionId: 'bad id!' },
    ]) {
      await expect(analyticsResolvers.Mutation.trackFormStep({}, { input: bad })).rejects.toThrow();
    }
    expect(analyticsService.updateFurthestStep).not.toHaveBeenCalled();
  });

  it('rejects unpublished or missing forms', async () => {
    vi.mocked(formService.getFormById).mockResolvedValueOnce({ id: 'f1', isPublished: false } as never);
    await expect(analyticsResolvers.Mutation.trackFormStep({}, { input })).rejects.toThrow();
    vi.mocked(formService.getFormById).mockResolvedValueOnce(null as never);
    await expect(analyticsResolvers.Mutation.trackFormStep({}, { input })).rejects.toThrow();
    expect(analyticsService.updateFurthestStep).not.toHaveBeenCalled();
  });

  it('never throws on storage failures', async () => {
    vi.mocked(analyticsService.updateFurthestStep).mockRejectedValue(new Error('db'));
    expect(await analyticsResolvers.Mutation.trackFormStep({}, { input })).toEqual({ success: false });
  });
});

describe('Query: cardDropoff', () => {
  const schema = {
    pages: [{ id: 'p1', title: 'P', fields: [{ id: 'a', type: 'text_input_field', label: 'Name', required: false }] }],
    layout: { pageMode: 'cards' },
  };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(formSharingModule.checkFormAccess).mockResolvedValue({ hasAccess: true } as never);
    vi.mocked(formService.getFormById).mockResolvedValue({ id: 'f1' } as never);
    vi.mocked(hocuspocus.getFormSchemaFromHocuspocus).mockResolvedValue(schema as never);
    vi.mocked(analyticsService.getCardDropoffGroups).mockResolvedValue({
      groups: [{ furthestStepKey: 'p1::a', furthestStepIndex: 0, count: 2 }],
      completions: 1,
    });
  });

  it('requires authentication', async () => {
    vi.mocked(betterAuthMiddleware.requireAuth).mockImplementationOnce(() => {
      throw new Error('Authentication required');
    });
    await expect(analyticsResolvers.Query.cardDropoff({}, { formId: 'f1' }, ctx)).rejects.toThrow();
    expect(analyticsService.getCardDropoffGroups).not.toHaveBeenCalled();
  });

  it('requires VIEWER access to the form', async () => {
    vi.mocked(formSharingModule.checkFormAccess).mockResolvedValue({ hasAccess: false } as never);
    await expect(analyticsResolvers.Query.cardDropoff({}, { formId: 'f1' }, ctx)).rejects.toThrow(/Access denied/);
    expect(formSharingModule.checkFormAccess).toHaveBeenCalledWith('u1', 'f1', formSharingModule.PermissionLevel.VIEWER);
  });

  it('returns the funnel for the current step order', async () => {
    const r = await analyticsResolvers.Query.cardDropoff({}, { formId: 'f1' }, ctx);
    expect(r).toMatchObject({
      isCardMode: true,
      sessions: 2,
      completions: 1,
      steps: [{ stepKey: 'p1::a', label: 'Name', index: 0, reached: 2 }],
    });
  });

  it('rejects an invalid date range', async () => {
    await expect(
      analyticsResolvers.Query.cardDropoff({}, { formId: 'f1', timeRange: { start: 'nope', end: 'nope' } }, ctx)
    ).rejects.toThrow();
  });
});
