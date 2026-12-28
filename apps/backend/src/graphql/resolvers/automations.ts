import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { BetterAuthContext, requireAuth, requireOrganizationMembership } from '../../middleware/better-auth-middleware.js';
import { checkFormAccess, PermissionLevel } from './formSharing.js';
import * as automationService from '../../services/automationService.js';
import { canUseStepAccounts } from '../../services/connectionService.js';
import { userRepository } from '../../repositories/index.js';
import { graphHasOffPlatformDelivery } from '../../services/automation/externalDelivery.js';
import { audit } from '../../lib/audit.js';
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';
import { describeAutomationGraph } from '../../lib/productAnalyticsEvents.js';

/**
 * Product analytics for an automation going live or stopping. Only real transitions are
 * tracked: re-activating an ACTIVE automation is not a new activation.
 */
function trackAutomationStatusChange(
  automation: { id: string; organizationId: string; triggerType: string; graph: unknown },
  from: string | undefined,
  to: string,
  userId: string,
  via: 'status' | 'publish'
): void {
  if (from === to) return;
  const name = to === 'ACTIVE' ? 'automation_activated' : to === 'PAUSED' ? 'automation_paused' : null;
  if (!name) return;
  trackOrgEvent(name, automation.organizationId, {
    profileId: userId,
    properties: {
      automation_id: automation.id,
      trigger_type: automation.triggerType,
      ...describeAutomationGraph(automation.graph),
      via,
      reason: name === 'automation_paused' ? 'user' : undefined,
    },
  });
}
import { redactAutomationGraph, redactRunOutput } from '../../lib/secretRedaction.js';
import { stripSheetBindings } from '../../services/automation/sheetGraph.js';

/**
 * GraphQL Resolvers for the Automations system (#195)
 * Follows apps/backend/src/graphql/resolvers/plugins.ts conventions.
 * Business logic (graph/cron validation, version bumping, run creation) lives in
 * automationService.ts — this resolver only orchestrates auth and calls the service.
 */

type Permission = (typeof PermissionLevel)[keyof typeof PermissionLevel];

const toISOString = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
};

export const canEditPermission = (permission: string | null | undefined) =>
  permission === PermissionLevel.OWNER || permission === PermissionLevel.EDITOR;

/**
 * Action configs hold credentials (webhook secret, header values, OAuth tokens). Like plugins,
 * only an OWNER receives them; EDITORs still edit through the masked projection because saves
 * restore any credential that comes back as the mask (see mergeMaskedGraph).
 */
const canRevealSecrets = (permission: string | null | undefined) => permission === PermissionLevel.OWNER;

/** A test run really writes to the spreadsheet, so an EDITOR needs to be allowed to use its accounts. */
const assertCanTestSteps = async (
  automation: { graph: unknown; organizationId: string },
  permission: string | null | undefined,
  userId: string
): Promise<void> => {
  if (permission === PermissionLevel.OWNER) return;
  if (await canUseStepAccounts(automation.graph, automation.organizationId, userId)) return;
  throw createGraphQLError(
    'This automation uses an account that is not shared with you. Ask a form owner to test it.',
    GRAPHQL_ERROR_CODES.CONNECTION_NOT_ALLOWED
  );
};

const forEditor = <T extends object>(automation: T, permission: string | null | undefined) => ({
  ...automation,
  _revealSecrets: canRevealSecrets(permission),
});

/** Account tokens are for nobody, owners included; older graphs may still carry them inline. */
const projectGraph = (graph: unknown, parent: { _revealSecrets?: boolean }) => {
  const visible = stripSheetBindings(graph);
  return parent._revealSecrets === true ? visible : redactAutomationGraph(visible);
};

/**
 * Viewers see what actually runs. The draft is an editor's work in progress, so it is withheld —
 * but `hasUnpublishedChanges` is preserved so the UI can still tell them one exists.
 */
const withoutDraft = <T extends { graph?: unknown; draftGraph?: unknown; draftTriggerConfig?: unknown }>(automation: T) => ({
  ...automation,
  _revealSecrets: false,
  _hasUnpublishedChanges: automation.draftGraph != null || automation.draftTriggerConfig != null,
  draftGraph: null,
  draftTriggerConfig: null,
  draftUpdatedAt: null,
  draftUpdatedById: null,
  draftIssueCount: 0,
});

const lookupEditor = async (userId: string | null | undefined) => {
  if (!userId) return null;
  const user = await userRepository.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  return user ?? null;
};

/**
 * Auth gate mirroring plugins.ts's checkFormAccess usage, plus an explicit
 * requireOrganizationMembership call per issue #195 (defense in depth — checkFormAccess
 * already denies non-members internally, but the org-membership layer must be checked
 * independently of form-permission resolution).
 */
export async function assertFormAccess(
  context: { auth: BetterAuthContext },
  formId: string,
  requiredPermission: Permission,
  deniedMessage: string
) {
  requireAuth(context.auth);

  const accessCheck = await checkFormAccess(context.auth.user!.id, formId, requiredPermission);
  await requireOrganizationMembership(context.auth, accessCheck.form.organizationId);

  if (!accessCheck.hasAccess) {
    throw createGraphQLError(deniedMessage, GRAPHQL_ERROR_CODES.NO_ACCESS);
  }

  return accessCheck;
}

/**
 * An EDITOR may build and save drafts, but making a graph that delivers data off-platform
 * (webhook, email, sheets) live needs OWNER — the same bar the equivalent plugins have.
 */
function assertCanPublishDelivery(permission: string | null | undefined, graphs: unknown[], action: string) {
  if (permission === PermissionLevel.OWNER) return;
  if (graphs.some(graphHasOffPlatformDelivery)) {
    throw createGraphQLError(
      `Access denied: You need OWNER access to ${action} an automation that sends data to webhooks, email or spreadsheets`,
      GRAPHQL_ERROR_CODES.NO_ACCESS
    );
  }
}

export const automationsResolvers = {
  Query: {
    formAutomations: async (
      _: any,
      { formId }: { formId: string },
      context: { auth: BetterAuthContext }
    ) => {
      const accessCheck = await assertFormAccess(
        context,
        formId,
        PermissionLevel.VIEWER,
        'Access denied: You do not have permission to view automations for this form'
      );

      const automations = await automationService.listAutomationsByForm(formId);
      return canEditPermission(accessCheck.permission)
        ? automations.map((a) => forEditor(a, accessCheck.permission))
        : automations.map(withoutDraft);
    },

    automation: async (
      _: any,
      { id }: { id: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.VIEWER,
        'Access denied: You do not have permission to view this automation'
      );
      return canEditPermission(accessCheck.permission) ? forEditor(automation, accessCheck.permission) : withoutDraft(automation);
    },

    automationRuns: async (
      _: any,
      { automationId, limit, offset }: { automationId: string; limit?: number; offset?: number },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(automationId);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.VIEWER,
        'Access denied: You do not have permission to view runs for this automation'
      );

      const runs = await automationService.listAutomationRuns(automationId, limit, offset);
      const canEdit = canEditPermission(accessCheck.permission);
      return runs.map((run) => ({ ...run, _canEdit: canEdit }));
    },

    automationRun: async (
      _: any,
      { id }: { id: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const run = await automationService.getAutomationRunWithAutomation(id);

      const accessCheck = await assertFormAccess(
        context,
        run.automation.formId,
        PermissionLevel.VIEWER,
        'Access denied: You do not have permission to view this automation run'
      );

      return { ...run, _canEdit: canEditPermission(accessCheck.permission) };
    },
  },

  Mutation: {
    createAutomation: async (
      _: any,
      {
        formId,
        name,
        triggerType,
        template,
      }: { formId: string; name: string; triggerType: string; template?: string },
      context: { auth: BetterAuthContext }
    ) => {
      const accessCheck = await assertFormAccess(
        context,
        formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to create automations for this form'
      );

      const created = await automationService.createAutomation({
        formId,
        organizationId: accessCheck.form.organizationId,
        name,
        triggerType,
        template,
        createdBy: context.auth.user!.id,
      });
      trackOrgEvent('automation_created', created.organizationId, {
        profileId: context.auth.user!.id,
        properties: {
          automation_id: created.id,
          form_id: formId,
          trigger_type: created.triggerType,
          template: template ?? undefined,
          ...describeAutomationGraph(created.graph),
        },
      });
      return forEditor(created, accessCheck.permission);
    },

    duplicateAutomation: async (
      _: any,
      { id }: { id: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to duplicate this automation'
      );

      const duplicate = await automationService.duplicateAutomation(automation, context.auth.user!.id);
      return forEditor(duplicate, accessCheck.permission);
    },

    updateAutomation: async (
      _: any,
      {
        id,
        name,
        graph,
        triggerConfig,
      }: { id: string; name?: string; graph?: any; triggerConfig?: any },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to update this automation'
      );

      if (graph !== undefined) {
        assertCanPublishDelivery(accessCheck.permission, [graph, automation.graph], 'edit the live version of');
      }

      const updated = await automationService.updateAutomation(
        automation,
        { name, graph, triggerConfig },
        context.auth.user!.id
      );
      if (graph !== undefined || triggerConfig !== undefined) {
        await audit(
          'automation.updated',
          'Automation',
          automation.id,
          context.auth.user!.id,
          { formId: automation.formId, graphChanged: graph !== undefined, triggerConfigChanged: triggerConfig !== undefined },
          automation.organizationId
        );
      }
      return forEditor(updated, accessCheck.permission);
    },

    saveAutomationDraft: async (
      _: any,
      {
        id,
        graph,
        triggerConfig,
        baseRevision,
        force,
      }: { id: string; graph?: any; triggerConfig?: any; baseRevision: number; force?: boolean },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to edit this automation'
      );

      const saved = await automationService.saveAutomationDraft(
        automation,
        { graph, triggerConfig, baseRevision, force },
        context.auth.user!.id
      );
      return { ...saved, automation: forEditor(saved.automation, accessCheck.permission) };
    },

    publishAutomation: async (
      _: any,
      { id, baseRevision, activate }: { id: string; baseRevision: number; activate?: boolean },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to publish this automation'
      );

      assertCanPublishDelivery(
        accessCheck.permission,
        [automation.draftGraph ?? automation.graph],
        'publish'
      );

      const published = await automationService.publishAutomation(automation, { baseRevision, activate }, context.auth.user!.id);
      trackAutomationStatusChange(published, automation.status, published.status, context.auth.user!.id, 'publish');
      return forEditor(published, accessCheck.permission);
    },

    discardAutomationDraft: async (
      _: any,
      { id }: { id: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to discard changes to this automation'
      );

      const discarded = await automationService.discardAutomationDraft(automation);
      return forEditor(discarded, accessCheck.permission);
    },

    setAutomationStatus: async (
      _: any,
      { id, status }: { id: string; status: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const accessCheck = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to change this automation status'
      );

      if (status === 'ACTIVE') {
        assertCanPublishDelivery(accessCheck.permission, [automation.graph], 'activate');
      }

      const updated = await automationService.setAutomationStatus(automation, status);
      trackAutomationStatusChange(updated, automation.status, status, context.auth.user!.id, 'status');
      await audit(
        'automation.status_changed',
        'Automation',
        automation.id,
        context.auth.user!.id,
        { formId: automation.formId, from: automation.status, to: status },
        automation.organizationId
      );
      return forEditor(updated, accessCheck.permission);
    },

    deleteAutomation: async (
      _: any,
      { id }: { id: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to delete this automation'
      );

      const deleted = await automationService.deleteAutomation(automation);
      await audit(
        'automation.deleted',
        'Automation',
        automation.id,
        context.auth.user!.id,
        { formId: automation.formId, name: automation.name },
        automation.organizationId
      );
      return deleted;
    },

    testAutomation: async (
      _: any,
      { id, responseId }: { id: string; responseId?: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const automation = await automationService.getAutomationById(id);
      const { permission } = await assertFormAccess(
        context,
        automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to test this automation'
      );
      await assertCanTestSteps(automation, permission, context.auth.user!.id);

      // Every email action in a test run is redirected to whoever pressed Test, so a rehearsal can
      // never reach a real respondent — the engine skips the send outright if this is missing.
      const { id: userId, email } = context.auth.user!;
      return automationService.testAutomation(
        automation,
        responseId,
        email,
        permission === PermissionLevel.OWNER ? undefined : userId
      );
    },

    cancelAutomationRun: async (
      _: any,
      { runId }: { runId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const run = await automationService.getAutomationRunWithAutomation(runId);

      await assertFormAccess(
        context,
        run.automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to cancel this automation run'
      );

      return automationService.cancelAutomationRun(runId);
    },

    retryAutomationRun: async (
      _: any,
      { runId }: { runId: string },
      context: { auth: BetterAuthContext }
    ) => {
      requireAuth(context.auth);
      const run = await automationService.getAutomationRunWithAutomation(runId);

      const { permission } = await assertFormAccess(
        context,
        run.automation.formId,
        PermissionLevel.EDITOR,
        'Access denied: You need EDITOR access to retry this automation run'
      );
      if ((run.context as { test?: boolean } | null)?.test) {
        await assertCanTestSteps(run.automation, permission, context.auth.user!.id);
      }

      return automationService.retryAutomationRun(runId);
    },
  },

  Automation: {
    graph: (parent: { graph?: unknown; _revealSecrets?: boolean }) => projectGraph(parent.graph, parent),
    draftGraph: (parent: { draftGraph?: unknown; _revealSecrets?: boolean }) =>
      parent.draftGraph == null ? parent.draftGraph : projectGraph(parent.draftGraph, parent),
    createdAt: (parent: { createdAt: Date | string }) => toISOString(parent.createdAt),
    updatedAt: (parent: { updatedAt: Date | string }) => toISOString(parent.updatedAt),
    lastDigestedAt: (parent: { lastDigestedAt: Date | string | null }) => toISOString(parent.lastDigestedAt),
    lastRunAt: (parent: { lastRunAt: Date | string | null }) => toISOString(parent.lastRunAt),
    draftUpdatedAt: (parent: { draftUpdatedAt?: Date | string | null }) => toISOString(parent.draftUpdatedAt),
    publishedAt: (parent: { publishedAt?: Date | string | null }) => toISOString(parent.publishedAt),
    draftUpdatedBy: (parent: { draftUpdatedById?: string | null }) => lookupEditor(parent.draftUpdatedById),
    publishedBy: (parent: { publishedById?: string | null }) => lookupEditor(parent.publishedById),
    hasUnpublishedChanges: (parent: {
      _hasUnpublishedChanges?: boolean;
      draftGraph?: unknown;
      draftTriggerConfig?: unknown;
    }) => parent._hasUnpublishedChanges ?? (parent.draftGraph != null || parent.draftTriggerConfig != null),
  },

  AutomationRun: {
    startedAt: (parent: { startedAt: Date | string }) => toISOString(parent.startedAt),
    completedAt: (parent: { completedAt: Date | string | null }) => toISOString(parent.completedAt),
    // Receiver replies are never returned in full; the short excerpt is for editors only.
    context: (parent: { context?: unknown; _canEdit?: boolean }) =>
      redactRunOutput(parent.context, parent._canEdit === true),
    stepRuns: async (parent: { id: string; _canEdit?: boolean }) => {
      const stepRuns = await automationService.listStepRuns(parent.id);
      return stepRuns.map((stepRun) => ({ ...stepRun, _canEdit: parent._canEdit === true }));
    },
  },

  AutomationStepRun: {
    output: (parent: { output?: unknown; _canEdit?: boolean }) => redactRunOutput(parent.output, parent._canEdit === true),
    startedAt: (parent: { startedAt: Date | string }) => toISOString(parent.startedAt),
    finishedAt: (parent: { finishedAt: Date | string | null }) => toISOString(parent.finishedAt),
  },
};
