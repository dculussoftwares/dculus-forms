import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../middleware/better-auth-middleware.js');
vi.mock('../formSharing.js', () => ({
  checkFormAccess: vi.fn(),
  PermissionLevel: { NO_ACCESS: 'NO_ACCESS', VIEWER: 'VIEWER', EDITOR: 'EDITOR', OWNER: 'OWNER' },
}));
vi.mock('../../../services/automationService.js');
vi.mock('../../../services/connectionService.js');
vi.mock('../../../services/automation/sheetBackfill.js');
vi.mock('../../../lib/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../../lib/productAnalyticsContext.js', () => ({ trackOrgEvent: vi.fn(), trackFormEvent: vi.fn() }));

import * as middleware from '../../../middleware/better-auth-middleware.js';
import * as automationService from '../../../services/automationService.js';
import * as backfill from '../../../services/automation/sheetBackfill.js';
import * as connectionService from '../../../services/connectionService.js';
import { connectionsResolvers } from '../connections.js';
import { checkFormAccess } from '../formSharing.js';

const { Query, Mutation } = connectionsResolvers;
const context = { auth: { user: { id: 'u1' }, isAuthenticated: true } } as any;
const step = { automationId: 'a1', nodeId: 's' };
const automation = { id: 'a1', formId: 'f1', organizationId: 'o1', graph: 'live', draftGraph: 'draft' };

const grant = (permission: string) =>
  vi.mocked(checkFormAccess).mockImplementation(async (_user: any, _form: any, required: any) => {
    const order = ['NO_ACCESS', 'VIEWER', 'EDITOR', 'OWNER'];
    return { hasAccess: order.indexOf(permission) >= order.indexOf(required), permission, form: { id: 'f1' } } as any;
  });

describe('connections resolvers', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(automationService.getAutomationById).mockResolvedValue(automation as any);
    vi.mocked(backfill.findBackfillJob).mockResolvedValue({ id: 'j1', automationId: 'a1' } as any);
    vi.mocked(backfill.startAutomationBackfill).mockResolvedValue({ id: 'j1' } as any);
  });

  it.each([
    ['automationStepConnection', () => Query.automationStepConnection({}, step, context)],
    ['automationStepStates', () => Query.automationStepStates({}, step, context)],
    ['automationBackfillJob', () => Query.automationBackfillJob({}, step, context)],
  ])('%s needs VIEWER on the form', async (_name, call) => {
    grant('NO_ACCESS');
    await expect(call()).rejects.toThrow(/Access denied/);
    grant('VIEWER');
    await expect(call()).resolves.not.toThrow();
  });

  it.each([
    ['startAutomationBackfill', () => Mutation.startAutomationBackfill({}, step, context)],
    ['cancelAutomationBackfill', () => Mutation.cancelAutomationBackfill({}, { jobId: 'j1' }, context)],
  ])('%s needs OWNER on the form', async (_name, call) => {
    grant('EDITOR');
    await expect(call()).rejects.toThrow(/OWNER/);
    expect(backfill.startAutomationBackfill).not.toHaveBeenCalled();
    expect(backfill.cancelAutomationBackfill).not.toHaveBeenCalled();
    grant('OWNER');
    await expect(call()).resolves.not.toThrow();
  });

  it('shows the draft step to editors and the live one to viewers', async () => {
    grant('VIEWER');
    await Query.automationStepConnection({}, step, context);
    expect(connectionService.getStepConnection).toHaveBeenLastCalledWith(automation, 'live', 's', 'u1');
    grant('EDITOR');
    await Query.automationStepConnection({}, step, context);
    expect(connectionService.getStepConnection).toHaveBeenLastCalledWith(automation, 'draft', 's', 'u1');
  });

  it('listing and connecting need membership of the organization', async () => {
    vi.mocked(middleware.requireOrganizationMembership).mockRejectedValue(new Error('not a member'));
    await expect(Query.connections({}, { organizationId: 'o2' }, context)).rejects.toThrow('not a member');
    await expect(
      Mutation.startConnection({}, { organizationId: 'o2', provider: 'google', returnTo: '/' }, context)
    ).rejects.toThrow('not a member');
    expect(connectionService.listConnections).not.toHaveBeenCalled();
    expect(connectionService.startConnection).not.toHaveBeenCalled();
  });

  it('acts as the signed-in user', async () => {
    vi.mocked(connectionService.deleteConnection).mockResolvedValue({ provider: 'google', organizationId: 'o1' } as any);
    await Mutation.deleteConnection({}, { id: 'c1' }, context);
    await Query.connectionPickerToken({}, { id: 'c1' }, context);
    expect(connectionService.deleteConnection).toHaveBeenCalledWith('c1', 'u1');
    expect(connectionService.getPickerToken).toHaveBeenCalledWith('c1', 'u1');
  });

  it('gives no picker token to an administrator acting as the user', async () => {
    const impersonated = { auth: { ...context.auth, session: { impersonatedBy: 'admin' } } } as any;
    await expect(Query.connectionPickerToken({}, { id: 'c1' }, impersonated)).rejects.toMatchObject({
      extensions: { code: 'CONNECTION_NOT_ALLOWED' },
    });
    expect(connectionService.getPickerToken).not.toHaveBeenCalled();
  });
});
