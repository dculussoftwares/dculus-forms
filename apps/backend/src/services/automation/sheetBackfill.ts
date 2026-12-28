import type { JobWithMetadata, PgBoss } from 'pg-boss';
import { createGraphQLError } from '#graphql-errors';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { generateId } from '@dculus/utils';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { withPrisma } from '../../repositories/baseRepository.js';
import { automationRepository } from '../../repositories/automationRepository.js';
import {
  automationStepRepository,
  createAutomationStepRepository,
  type ResponseCursor,
  type UnsentResponse,
} from '../../repositories/automationStepRepository.js';
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';
import { formRepository } from '../../repositories/formRepository.js';
import { applyResponseFilters } from '../responseFilterService.js';
import { AUTOMATION_BACKFILL_QUEUE, getBoss } from './boss.js';
import { evaluateCondition } from './conditionEvaluator.js';
import { findSheetNode, listSheetNodes, type SheetNode } from './sheetGraph.js';
import { readState, runSheetStep } from './sheetSteps.js';
import type { AutomationGraph } from './types.js';

/**
 * Adds responses a spreadsheet step has not written yet. Runs that one step only — never the emails
 * or webhooks around it. Conditions on the way to the step are honoured; delays are not waited for.
 *
 * Each pg-boss job handles one batch and queues the next before it completes, so a restart resumes
 * at the batch that was interrupted. Receipts make a repeated batch harmless.
 */
interface BackfillJobData {
  jobId: string;
  cursor?: { submittedAt: string; id: string };
}

const BATCH_SIZE = 50;
const SCAN_PAGE_SIZE = 500;
/** `automationStepStates` looks at no more than this many responses when conditions apply. */
const PENDING_SCAN_LIMIT = 5000;
const RETRY_LIMIT = 4;
const JOB_EXPIRE_SECONDS = 300;
/** No progress for this long means nothing is working on the job any more. */
const STALE_AFTER_MS = 30 * 60 * 1000;

interface BackfillAutomation {
  id: string;
  formId: string;
  organizationId: string;
  status: string;
  triggerType: string;
  version: number;
  graph: unknown;
}

const asGraph = (graph: unknown): AutomationGraph => {
  const { nodes, edges } = (graph ?? {}) as Partial<AutomationGraph>;
  return { nodes: Array.isArray(nodes) ? nodes : [], edges: Array.isArray(edges) ? edges : [] };
};

const triggerData = (response: UnsentResponse): Record<string, any> => ({
  ...response.data,
  responseId: response.id,
  submittedAt: response.submittedAt.toISOString(),
  isPreview: false,
  ...(response.quizScore === null
    ? {}
    : {
        quizScore: response.quizScore,
        quizMaxScore: response.quizMaxScore,
        quizPercentage: response.quizPercentage,
        quizPassed: response.quizPassed,
      }),
});

/** The steps among `nodeIds` that the automation, run for this response, gets to. */
export const stepsReached = (
  automation: Pick<BackfillAutomation, 'graph' | 'triggerType'>,
  nodeIds: string[],
  response: UnsentResponse
): string[] => {
  const { nodes, edges } = asGraph(automation.graph);

  // A schedule's conditions look at the digest as a whole ("only if there are new responses"), which
  // says nothing about one response. Its digest filters do.
  if (automation.triggerType === 'schedule') {
    const digest = nodes.find((node) => node.type === 'digest');
    const filters = digest?.type === 'digest' ? (digest.data?.filters ?? []) : [];
    return filters.length === 0 || applyResponseFilters([response as any], filters).length === 1 ? nodeIds : [];
  }

  const data = triggerData(response);
  const visited = new Set<string>();
  let current = nodes.find((node) => node.type === 'trigger')?.id;
  while (current && !visited.has(current)) {
    visited.add(current);
    const from = nodes.find((node) => node.id === current);
    const branch =
      from?.type === 'condition' ? String(evaluateCondition(from.data.rules, from.data.combinator, data)) : undefined;
    current = edges.find((edge) => edge.source === from?.id && (!branch || edge.sourceHandle === branch))?.target;
  }
  return nodeIds.filter((nodeId) => visited.has(nodeId));
};

const hasSelection = (automation: Pick<BackfillAutomation, 'graph'>): boolean =>
  asGraph(automation.graph).nodes.some(
    (node) => node.type === 'condition' || (node.type === 'digest' && (node.data?.filters ?? []).length > 0)
  );

const cursorOf = (response: UnsentResponse): ResponseCursor => ({ submittedAt: response.submittedAt, id: response.id });

/** Responses each step would still get. Reads the form's responses once, however many steps there are. */
const countPending = async (
  automation: BackfillAutomation,
  nodeIds: string[],
  limit = Infinity
): Promise<Map<string, number>> => {
  if (nodeIds.length === 0) return new Map();
  if (!hasSelection(automation)) return automationStepRepository.countUnsent(automation.formId, automation.id, nodeIds);

  const counts = new Map(nodeIds.map((nodeId) => [nodeId, 0]));
  let scanned = 0;
  let cursor: ResponseCursor | undefined;
  while (scanned < limit) {
    const page = await automationStepRepository.listUnsent(automation.formId, automation.id, nodeIds, SCAN_PAGE_SIZE, cursor);
    for (const response of page) {
      const missing = nodeIds.filter((nodeId) => !response.receivedBy.includes(nodeId));
      for (const nodeId of stepsReached(automation, missing, response)) counts.set(nodeId, counts.get(nodeId)! + 1);
    }
    scanned += page.length;
    if (page.length < SCAN_PAGE_SIZE) break;
    cursor = cursorOf(page[page.length - 1]);
  }
  return counts;
};

/**
 * Recent counts by automation, so polling (or many viewers) cannot make the same scan run over and
 * over. Per replica: another one may show a count up to this much older, which is only a hint.
 */
const PENDING_CACHE_MS = 10_000;
const PENDING_CACHE_SIZE = 200;
const pendingCache = new Map<string, { version: number; until: number; counts: Promise<Map<string, number>> }>();

const countPendingCached = (automation: BackfillAutomation, nodeIds: string[]): Promise<Map<string, number>> => {
  const cached = pendingCache.get(automation.id);
  if (cached && cached.until > Date.now() && cached.version === automation.version) return cached.counts;

  const entry = {
    version: automation.version,
    until: Date.now() + PENDING_CACHE_MS,
    counts: countPending(automation, nodeIds, PENDING_SCAN_LIMIT),
  };
  entry.counts.catch(() => {
    if (pendingCache.get(automation.id) === entry) pendingCache.delete(automation.id);
  });
  pendingCache.delete(automation.id);
  pendingCache.set(automation.id, entry);
  if (pendingCache.size > PENDING_CACHE_SIZE) pendingCache.delete(pendingCache.keys().next().value!);
  return entry.counts;
};

/** The file and the number of responses still missing from it, for every published spreadsheet step. */
export const listStepStates = async (automation: BackfillAutomation) => {
  const nodes = listSheetNodes(automation.graph);
  if (nodes.length === 0) return [];
  // A step without an account cannot add anything, so there is nothing to count for it.
  const countable = nodes.filter((node) => node.connectionId).map((node) => node.id);
  const [rows, pending] = await Promise.all([
    automationStepRepository.listStates(automation.id),
    countPendingCached(automation, countable),
  ]);
  const states = new Map(rows.map((row) => [row.nodeId, readState(row)]));
  return nodes.map(({ id }) => {
    const state = states.get(id);
    return {
      nodeId: id,
      fileUrl: state?.document?.spreadsheetUrl ?? state?.document?.workbookUrl ?? null,
      fileName: state?.fileName ?? null,
      pendingResponses: pending.get(id) ?? 0,
    };
  });
};

const enqueueBatch = async (boss: PgBoss, data: BackfillJobData): Promise<void> => {
  await boss.send(AUTOMATION_BACKFILL_QUEUE, data, {
    retryLimit: RETRY_LIMIT,
    retryDelay: 5,
    retryBackoff: true,
    expireInSeconds: JOB_EXPIRE_SECONDS,
  });
};

const badRequest = (message: string) => createGraphQLError(message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);

const requireStep = (automation: BackfillAutomation, nodeId: string): SheetNode => {
  const node = findSheetNode(automation.graph, nodeId);
  if (!node) throw badRequest('Publish this step before adding earlier responses');
  if (!node.connectionId) throw badRequest('Choose an account for this step first');
  return node;
};

/** Queues the job; its first batch counts what there is to add, so a big form does not hold up the request. */
export const startAutomationBackfill = async (automation: BackfillAutomation, nodeId: string, userId: string) => {
  requireStep(automation, nodeId);
  if (automation.status !== 'ACTIVE') throw badRequest('Turn this automation on first');
  const boss = getBoss();
  if (!boss) throw badRequest('Automations are not running on this server');

  const job = await prisma.$transaction(async (tx) => {
    const repository = createAutomationStepRepository(withPrisma(tx as any));
    await repository.lockStep(automation.id, nodeId);
    const running = await repository.findRunningJob(automation.id, nodeId);
    if (running) {
      if (Date.now() - running.updatedAt.getTime() < STALE_AFTER_MS) {
        throw createGraphQLError('Earlier responses are already being added', GRAPHQL_ERROR_CODES.AUTOMATION_BACKFILL_RUNNING);
      }
      await repository.updateRunningJob(running.id, {
        status: 'failed',
        errorMessage: 'Stopped responding',
        completedAt: new Date(),
      });
    }
    return repository.createJob({
      id: generateId(),
      automationId: automation.id,
      nodeId,
      status: 'running',
      totalCount: 0,
      startedById: userId,
    });
  });

  try {
    await enqueueBatch(boss, { jobId: job.id });
  } catch (error) {
    await finish(job.id, 'failed', 'Could not be started');
    throw error;
  }
  return job;
};

const finish = (jobId: string, status: 'completed' | 'cancelled' | 'failed', errorMessage?: string) =>
  automationStepRepository.updateRunningJob(jobId, {
    status,
    completedAt: new Date(),
    ...(errorMessage ? { errorMessage } : {}),
  });

export const findBackfillJob = (jobId: string) => automationStepRepository.findJob(jobId);

export const getLatestBackfillJob = (automationId: string, nodeId: string) =>
  automationStepRepository.findLatestJob(automationId, nodeId);

/** Sets the job's total before its first batch, or again when that batch is retried. False when there is nothing to write. */
const countJob = async (
  automation: BackfillAutomation,
  node: SheetNode,
  record: { id: string; totalCount: number; processedCount: number; startedById: string | null }
): Promise<boolean> => {
  const pending = (await countPending(automation, [node.id])).get(node.id) ?? 0;
  const totalCount = record.processedCount + pending;
  // Cancelled while counting: nothing may be written any more.
  if (!(await automationStepRepository.updateRunningJob(record.id, { totalCount }))) return false;
  if (record.totalCount === 0) {
    trackOrgEvent('automation_backfill_run', automation.organizationId, {
      profileId: record.startedById ?? undefined,
      properties: {
        automation_id: automation.id,
        form_id: automation.formId,
        action_type: node.actionType,
        response_count: totalCount,
      },
    });
  }
  return pending > 0;
};

/** Takes effect before the next batch; a batch already being written is finished. */
export const cancelAutomationBackfill = async (jobId: string) => {
  await finish(jobId, 'cancelled');
  return automationStepRepository.findJob(jobId);
};

export const processBackfillBatch = async (boss: PgBoss, job: JobWithMetadata<BackfillJobData>): Promise<void> => {
  const { jobId, cursor } = job.data;
  const record = await automationStepRepository.findJob(jobId);
  if (record?.status !== 'running') return;
  const { automationId, nodeId } = record;

  const automation = await automationRepository.findById(automationId);
  const node = findSheetNode(automation?.graph, nodeId);
  if (!automation || automation.status !== 'ACTIVE' || !node) {
    await finish(jobId, 'cancelled', 'Stopped because the automation was turned off or changed');
    return;
  }
  const form = await formRepository.findUnique({ where: { id: automation.formId }, select: { deletedAt: true } });
  if (!form || form.deletedAt) {
    await finish(jobId, 'cancelled', 'Stopped because the form was deleted');
    return;
  }

  if (!cursor && !(await countJob(automation, node, record))) {
    await finish(jobId, 'completed');
    return;
  }

  const after = cursor ? { submittedAt: new Date(cursor.submittedAt), id: cursor.id } : undefined;
  const page = await automationStepRepository.listUnsent(automation.formId, automationId, [nodeId], BATCH_SIZE, after);
  if (page.length === 0) {
    await finish(jobId, 'completed');
    return;
  }

  const batch = page.filter((response) => stepsReached(automation, [nodeId], response).length > 0);
  if (batch.length > 0) {
    const failure = await writeBatch(automation, nodeId, batch, jobId);
    pendingCache.delete(automationId);
    if (failure) {
      // One bad batch is never skipped: whatever broke it (access, the file) breaks the next one too.
      if (!failure.nonRetryable && job.retryCount < job.retryLimit) throw new Error(failure.message);
      await automationStepRepository.updateRunningJob(jobId, {
        status: 'failed',
        errorMessage: failure.message,
        failedCount: { increment: batch.length },
        processedCount: { increment: batch.length },
        completedAt: new Date(),
      });
      return;
    }
  }

  const last = page[page.length - 1];
  // Also marks progress for the staleness check when a page had nothing to write.
  if (!(await automationStepRepository.updateRunningJob(jobId, { updatedAt: new Date() }))) return;
  await enqueueBatch(boss, { jobId, cursor: { submittedAt: last.submittedAt.toISOString(), id: last.id } });
};

const writeBatch = async (
  automation: BackfillAutomation,
  nodeId: string,
  batch: UnsentResponse[],
  jobId: string
): Promise<{ message: string; nonRetryable: boolean } | null> => {
  try {
    const result = await runSheetStep(
      automation,
      nodeId,
      {
        type: 'automation.backfill',
        formId: automation.formId,
        organizationId: automation.organizationId,
        data: {
          __digestResponses: batch.map(({ id, submittedAt, data }) => ({ id, submittedAt: submittedAt.toISOString(), data })),
        },
        timestamp: new Date(),
      },
      `${jobId}:${nodeId}`
    );
    if (!result.success) {
      return { message: result.error ?? result.skipReason ?? 'Unknown error', nonRetryable: result.nonRetryable === true };
    }
    // Rows actually written: a live run may have added some of the batch in the meantime.
    await automationStepRepository.addWritten(jobId, result.rowsAppended ?? 0);
    return null;
  } catch (error: any) {
    return { message: error?.message ?? 'Unknown error', nonRetryable: error?.nonRetryable === true };
  }
};

export const registerBackfillWorker = async (boss: PgBoss): Promise<void> => {
  await boss.work(
    AUTOMATION_BACKFILL_QUEUE,
    { includeMetadata: true },
    async (jobs: JobWithMetadata<BackfillJobData>[]) => {
      for (const job of jobs) await processBackfillBatch(boss, job);
    }
  );
};

/** Restarts jobs whose queue entry was lost (e.g. it ran out of retries while the server was down). */
export const resumeStaleBackfills = async (boss: PgBoss): Promise<void> => {
  for (const job of await automationStepRepository.listRunningJobs()) {
    if (Date.now() - job.updatedAt.getTime() < STALE_AFTER_MS) continue;
    logger.info(`[Sheet Backfill] Resuming job ${job.id}`);
    await automationStepRepository.updateRunningJob(job.id, { updatedAt: new Date() });
    await enqueueBatch(boss, { jobId: job.id });
  }
};
