import { generateId } from '@dculus/utils';
import type { Prisma } from '#prisma-client';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { createPluginContext } from '../../plugins/core/context.js';
import { normalizeFileName, toOneDriveFileName } from '../../plugins/core/fileName.js';
import { getPluginHandler } from '../../plugins/core/registry.js';
import { NonRetryableError, type SheetDocument, type SheetStore } from '../../plugins/core/sheetStore.js';
import type { PluginEvent } from '../../plugins/core/types.js';
import { withPrisma, type RepositoryContext } from '../../repositories/baseRepository.js';
import {
  automationStepRepository,
  createAutomationStepRepository,
} from '../../repositories/automationStepRepository.js';
import { canUseConnectionId } from '../connectionService.js';
import { getConnectionAccessToken, missingConnectionMessage } from '../connectionCredentials.js';
import { findSheetNode, listSheetNodes, SHEET_ACTIONS, stepBinding, toHandlerConfig, type SheetNode } from './sheetGraph.js';

/**
 * Runs spreadsheet steps for automations: live runs, first creation, renames and backfills all go
 * through `runSheetStep`, so they agree on where the token, the file and the receipts live.
 *
 * One worker at a time touches a step's file. That is a lease stored in the step's state rather
 * than an advisory lock held for the whole step: a lock would pin a database connection during
 * every Google / Microsoft call, and production has only a couple per replica. The advisory lock
 * only guards the short transactions that read and change the state.
 */
interface StepLease {
  owner: string;
  until: number;
}

/** Shape of `automation_step_state.data`. */
export interface SheetStepState {
  /** Account + place the file belongs to (see `stepBinding`). */
  binding?: string;
  document?: SheetDocument;
  fileName?: string;
  lease?: StepLease;
}

interface SheetAutomation {
  id: string;
  formId: string;
  organizationId: string;
  /** As the caller loaded it. Steps run with the live graph, read again under the step lock. */
  graph: unknown;
}

export interface SheetStepResult {
  success?: boolean;
  skipped?: boolean;
  skipReason?: string;
  error?: string;
  nonRetryable?: boolean;
  rowsAppended?: number;
  [key: string]: unknown;
}

const LEASE_MS = 60_000;
const LEASE_RENEW_MS = 20_000;
const LEASE_WAIT_MS = 30_000;
const LEASE_POLL_MS = 400;
/** How long publishing waits for files to be created before letting that finish in the background. */
const SYNC_WAIT_MS = 15_000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const readState = (row: { data: unknown } | null | undefined): SheetStepState =>
  row?.data && typeof row.data === 'object' && !Array.isArray(row.data) ? (row.data as SheetStepState) : {};

type StepRepository = ReturnType<typeof createAutomationStepRepository>;

const withStepLock = <T>(automationId: string, nodeId: string, work: (repository: StepRepository, context: RepositoryContext) => Promise<T>): Promise<T> =>
  prisma.$transaction(async (tx) => {
    const context = withPrisma(tx as any);
    const repository = createAutomationStepRepository(context);
    await repository.lockStep(automationId, nodeId);
    return work(repository, context);
  });

const save = (repository: StepRepository, automationId: string, nodeId: string, state: SheetStepState) =>
  repository.saveState(automationId, nodeId, state as unknown as Prisma.InputJsonValue);

/**
 * Takes the lease on the step as it is published now. `state` is absent when there was nothing to
 * claim: no such step any more (then `node` is absent too), no account chosen, or one that
 * `accountUserId` may not use (`isRefused`).
 *
 * The graph is read under the lock because callers may hold an older one: a run queued before a
 * publish must neither write to the old place nor reset what the publish set up.
 */
const claimStep = async (
  { id: automationId, organizationId }: SheetAutomation,
  nodeId: string,
  owner: string,
  expectedActionType?: string,
  accountUserId?: string
): Promise<{ node?: SheetNode; state?: SheetStepState; isRefused?: boolean }> => {
  const deadline = Date.now() + LEASE_WAIT_MS;
  for (;;) {
    const claimed = await withStepLock(automationId, nodeId, async (repository, context) => {
      const node = findSheetNode(await repository.findLiveGraph(automationId), nodeId);
      if (!node || (expectedActionType && node.actionType !== expectedActionType)) return {};
      if (!node.connectionId) return { node };
      if (accountUserId && !(await canUseConnectionId(node.connectionId, organizationId, accountUserId, context))) {
        return { node, isRefused: true };
      }
      const binding = stepBinding(node);
      let state = readState(await repository.findState(automationId, node.id));
      if (state.lease && state.lease.until > Date.now()) return null;
      if (state.binding !== undefined && state.binding !== binding) {
        // Another account or place was picked: that is a new file, holding nothing yet.
        await repository.deleteReceipts(automationId, [node.id]);
        state = {};
      }
      const next: SheetStepState = { ...state, binding, lease: { owner, until: Date.now() + LEASE_MS } };
      await save(repository, automationId, node.id, next);
      return { node, state: next };
    });
    if (claimed) return claimed;
    if (Date.now() > deadline) throw new Error('This spreadsheet is busy with other responses; it will be tried again');
    await wait(LEASE_POLL_MS);
  }
};

/** Changes the state while still holding the lease. A lost lease means the step was reset or taken over. */
const updateClaimed = (
  automationId: string,
  nodeId: string,
  owner: string,
  change: (state: SheetStepState, repository: StepRepository) => Promise<SheetStepState | void>
): Promise<void> =>
  withStepLock(automationId, nodeId, async (repository) => {
    const state = readState(await repository.findState(automationId, nodeId));
    if (state.lease?.owner !== owner) throw new Error('This step was changed while it was running');
    const next = await change(state, repository);
    if (next) await save(repository, automationId, nodeId, next);
  });

const createStore = (
  automation: SheetAutomation,
  node: SheetNode,
  owner: string,
  state: SheetStepState
): SheetStore => {
  const { provider } = SHEET_ACTIONS[node.actionType];
  const target = { id: node.connectionId, organizationId: automation.organizationId, provider };
  let token = '';
  return {
    getAccessToken: async () => (token = await getConnectionAccessToken(target)),
    onUnauthorized: async () => {
      token = await getConnectionAccessToken(target, token);
    },
    document: state.document ?? {},
    saveDocument: (changes, fileName) =>
      updateClaimed(automation.id, node.id, owner, async (current, repository) => {
        const isNewFile = !!(changes.spreadsheetId || changes.workbookId);
        // A recreated file starts empty, whatever the deleted one held.
        if (isNewFile) await repository.deleteReceipts(automation.id, [node.id]);
        return {
          ...current,
          document: isNewFile ? changes : { ...current.document, ...changes },
          ...(fileName === undefined ? {} : { fileName }),
        };
      }),
    receipts: {
      unsent: async (responseIds) => {
        const received = new Set(await automationStepRepository.findReceivedIds(automation.id, node.id, responseIds));
        return new Set(responseIds.filter((id) => !received.has(id)));
      },
      markSent: (responseIds) =>
        updateClaimed(automation.id, node.id, owner, (_state, repository) =>
          repository.addReceipts(automation.id, node.id, responseIds)
        ),
    },
  };
};

const configuredName = (node: SheetNode): string =>
  node.actionType === 'microsoft-sheets' ? toOneDriveFileName(node.fileName) : normalizeFileName(node.fileName);

/**
 * Runs one spreadsheet step with its live settings. Failures come back in the result, or are thrown
 * when they are worth a retry; `nonRetryable` marks those only a person can fix.
 */
export const runSheetStep = async (
  automation: SheetAutomation,
  nodeId: string,
  event: PluginEvent,
  /** Stable across retries of this delivery. */
  deliveryId: string,
  expectedActionType?: string,
  /** For a test run: refuse an account this user may not use, even if it was published after the test began. */
  accountUserId?: string
): Promise<SheetStepResult> => {
  const owner = generateId();
  const { node, state, isRefused } = await claimStep(automation, nodeId, owner, expectedActionType, accountUserId);
  if (!node) return { skipped: true, skipReason: 'This step was removed from the automation.' };
  if (isRefused) {
    return {
      success: false,
      error: 'This step uses an account that is not shared with the person testing it.',
      nonRetryable: true,
    };
  }
  if (!state) {
    return { success: false, error: missingConnectionMessage(SHEET_ACTIONS[node.actionType].provider), nonRetryable: true };
  }
  const heartbeat = setInterval(() => {
    updateClaimed(automation.id, nodeId, owner, async (current) => ({
      ...current,
      lease: { owner, until: Date.now() + LEASE_MS },
    })).catch((error) => logger.warn(`[Sheet Steps] Lease of ${automation.id}:${nodeId} not renewed: ${error.message}`));
  }, LEASE_RENEW_MS);
  heartbeat.unref?.();

  try {
    const handler = getPluginHandler(node.actionType);
    if (!handler) throw new NonRetryableError(`No handler registered for action type: ${node.actionType}`);
    return await handler(
      { id: deliveryId, config: toHandlerConfig(node) },
      event,
      createPluginContext(
        undefined,
        deliveryId,
        { kind: 'automation', organizationId: automation.organizationId },
        createStore(automation, node, owner, state)
      )
    );
  } finally {
    clearInterval(heartbeat);
    await updateClaimed(automation.id, nodeId, owner, async ({ lease: _lease, ...rest }) => rest).catch((error) =>
      logger.warn(`[Sheet Steps] Lease of ${automation.id}:${nodeId} not released: ${error.message}`)
    );
  }
};

const maintenanceEvent = (automation: SheetAutomation, type: 'plugin.provision' | 'plugin.rename'): PluginEvent => ({
  type,
  formId: automation.formId,
  organizationId: automation.organizationId,
  data: {},
  timestamp: new Date(),
});

/** Forgets what steps no longer in the live graph owned, and what re-pointed steps wrote elsewhere. */
const dropStaleState = async (automationId: string): Promise<void> => {
  for (const nodeId of await automationStepRepository.listOwnedNodeIds(automationId)) {
    await withStepLock(automationId, nodeId, async (repository) => {
      const { binding } = readState(await repository.findState(automationId, nodeId));
      const node = findSheetNode(await repository.findLiveGraph(automationId), nodeId);
      if (node && (binding === undefined || binding === stepBinding(node))) return;
      await repository.deleteStates(automationId, [nodeId]);
      await repository.deleteReceipts(automationId, [nodeId]);
      await repository.deleteJobs(automationId, [nodeId]);
    });
  }
};

const prepareFile = async (automation: SheetAutomation & { status: string }, node: SheetNode): Promise<void> => {
  const state = readState(await automationStepRepository.findState(automation.id, node.id));
  const hasFile = !!(state.document?.spreadsheetId || state.document?.workbookId);
  const name = configuredName(node);
  if (hasFile ? !name || name === state.fileName : automation.status !== 'ACTIVE') return;

  const type = hasFile ? 'plugin.rename' : 'plugin.provision';
  const result = await runSheetStep(automation, node.id, maintenanceEvent(automation, type), `${automation.id}:${node.id}`);
  if (!result?.success) {
    logger.warn(`[Sheet Steps] ${type} of ${automation.id}:${node.id} did not succeed: ${result?.error ?? result?.skipReason}`);
    return;
  }
  if (!hasFile) return;
  await withStepLock(automation.id, node.id, async (repository) => {
    const current = readState(await repository.findState(automation.id, node.id));
    const live = findSheetNode(await repository.findLiveGraph(automation.id), node.id);
    // A newer name published meanwhile is applied by that publish.
    if (current.binding !== state.binding || !live || configuredName(live) !== name) return;
    await save(repository, automation.id, node.id, { ...current, fileName: name });
  });
};

/**
 * After the live graph changed: cleans up, then creates missing files (only while the automation is
 * on) and renames existing ones. Best effort — the first response creates the file otherwise — so
 * this never throws, and stops being waited for after a while.
 */
export const syncSheetSteps = async (
  automation: SheetAutomation & { status: string },
  previousGraph?: unknown
): Promise<void> => {
  const nodes = listSheetNodes(automation.graph);
  if (nodes.length === 0 && listSheetNodes(previousGraph).length === 0) return;

  const work = (async () => {
    await dropStaleState(automation.id);
    for (const node of nodes) {
      if (!node.connectionId) continue;
      await prepareFile(automation, node).catch((error) =>
        logger.warn(`[Sheet Steps] Preparing ${automation.id}:${node.id} failed: ${error.message}`)
      );
    }
  })().catch((error) => logger.warn(`[Sheet Steps] Sync of ${automation.id} failed: ${error.message}`));

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((resolve) => { timer = setTimeout(resolve, SYNC_WAIT_MS); })]);
  clearTimeout(timer);
};
