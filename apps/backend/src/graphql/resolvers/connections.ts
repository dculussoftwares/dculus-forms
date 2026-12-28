import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { audit } from '../../lib/audit.js';
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';
import {
  requireAuth,
  requireOrganizationMembership,
  type BetterAuthContext,
} from '../../middleware/better-auth-middleware.js';
import { getAutomationById } from '../../services/automationService.js';
import * as backfill from '../../services/automation/sheetBackfill.js';
import * as connectionService from '../../services/connectionService.js';
import { assertFormAccess, canEditPermission } from './automations.js';
import { PermissionLevel } from './formSharing.js';

/** Connected accounts, and what spreadsheet steps did with them (file, missing responses, backfill). */

export interface Context {
  auth: BetterAuthContext;
}

const requireUserId = (context: Context): string => {
  requireAuth(context.auth);
  return context.auth.user!.id;
};

const loadAutomation = async (
  context: Context,
  automationId: string,
  permission: (typeof PermissionLevel)[keyof typeof PermissionLevel],
  deniedMessage: string
) => {
  requireAuth(context.auth);
  const automation = await getAutomationById(automationId);
  const access = await assertFormAccess(context, automation.formId, permission, deniedMessage);
  return { automation, canEdit: canEditPermission(access.permission) };
};

const VIEW_DENIED = 'Access denied: You do not have permission to view this automation';
const BACKFILL_DENIED = 'Access denied: You need OWNER access to add earlier responses';

const toISOString = (value: Date | string | null | undefined): string | null =>
  value instanceof Date ? value.toISOString() : (value ?? null);

export const connectionsResolvers = {
  Query: {
    connections: async (
      _: unknown,
      { organizationId, provider }: { organizationId: string; provider?: string | null },
      context: Context
    ) => {
      await requireOrganizationMembership(context.auth, organizationId);
      return connectionService.listConnections(requireUserId(context), organizationId, provider);
    },

    connectionUsage: async (_: unknown, { id }: { id: string }, context: Context) =>
      connectionService.getConnectionUsage(id, requireUserId(context)),

    connectionPickerToken: async (_: unknown, { id }: { id: string }, context: Context) =>
      connectionService.getPickerToken(id, requireUserId(context)),

    automationStepConnection: async (
      _: unknown,
      { automationId, nodeId }: { automationId: string; nodeId: string },
      context: Context
    ) => {
      const { automation, canEdit } = await loadAutomation(context, automationId, PermissionLevel.VIEWER, VIEW_DENIED);
      const graph = canEdit ? (automation.draftGraph ?? automation.graph) : automation.graph;
      return connectionService.getStepConnection(automation, graph, nodeId, requireUserId(context));
    },

    automationStepStates: async (_: unknown, { automationId }: { automationId: string }, context: Context) => {
      const { automation } = await loadAutomation(context, automationId, PermissionLevel.VIEWER, VIEW_DENIED);
      return backfill.listStepStates(automation);
    },

    automationBackfillJob: async (
      _: unknown,
      { automationId, nodeId }: { automationId: string; nodeId: string },
      context: Context
    ) => {
      const { automation } = await loadAutomation(context, automationId, PermissionLevel.VIEWER, VIEW_DENIED);
      return backfill.getLatestBackfillJob(automation.id, nodeId);
    },
  },

  Mutation: {
    startConnection: async (
      _: unknown,
      input: { organizationId: string; provider: string; returnTo: string },
      context: Context
    ) => {
      await requireOrganizationMembership(context.auth, input.organizationId);
      return connectionService.startConnection(requireUserId(context), input);
    },

    setConnectionShared: async (_: unknown, { id, shared }: { id: string; shared: boolean }, context: Context) => {
      const userId = requireUserId(context);
      const { connection, view } = await connectionService.setConnectionShared(id, shared, userId);
      await audit(
        shared ? 'connection.shared' : 'connection.unshared',
        'Connection',
        id,
        userId,
        { provider: connection.provider },
        connection.organizationId
      );
      trackOrgEvent('connection_shared', connection.organizationId, {
        profileId: userId,
        properties: { provider: connection.provider, shared },
      });
      return view;
    },

    deleteConnection: async (_: unknown, { id }: { id: string }, context: Context) => {
      const userId = requireUserId(context);
      const connection = await connectionService.deleteConnection(id, userId);
      await audit('connection.deleted', 'Connection', id, userId, { provider: connection.provider }, connection.organizationId);
      trackOrgEvent('connection_removed', connection.organizationId, {
        profileId: userId,
        properties: { provider: connection.provider },
      });
      return true;
    },

    startAutomationBackfill: async (
      _: unknown,
      { automationId, nodeId }: { automationId: string; nodeId: string },
      context: Context
    ) => {
      const { automation } = await loadAutomation(context, automationId, PermissionLevel.OWNER, BACKFILL_DENIED);
      const userId = requireUserId(context);
      const { job, actionType } = await backfill.startAutomationBackfill(automation, nodeId, userId);
      trackOrgEvent('automation_backfill_run', automation.organizationId, {
        profileId: userId,
        properties: {
          automation_id: automation.id,
          form_id: automation.formId,
          action_type: actionType,
          response_count: job.totalCount,
        },
      });
      return job;
    },

    cancelAutomationBackfill: async (_: unknown, { jobId }: { jobId: string }, context: Context) => {
      requireAuth(context.auth);
      const job = await backfill.findBackfillJob(jobId);
      if (!job) throw createGraphQLError('Job not found', GRAPHQL_ERROR_CODES.NOT_FOUND);
      await loadAutomation(context, job.automationId, PermissionLevel.OWNER, BACKFILL_DENIED);
      return backfill.cancelAutomationBackfill(jobId);
    },
  },

  AutomationBackfillJob: {
    startedAt: (parent: { startedAt: Date | string }) => toISOString(parent.startedAt),
    completedAt: (parent: { completedAt?: Date | string | null }) => toISOString(parent.completedAt),
  },
};
