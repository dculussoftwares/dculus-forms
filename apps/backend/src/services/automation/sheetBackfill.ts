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
/** `automationStepStates` counts at most this many responses one by one when conditions apply. */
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

/** Whether the automation, run for this response, gets to the step. */
export const responseReachesStep = (
  automation: Pick<BackfillAutomation, 'graph' | 'triggerType'>,
  nodeId: string,
  response: UnsentResponse
): boolean => {
  const { nodes, edges } = asGraph(automation.graph);

  // A schedule's conditions look at the digest as a whole ("only if there are new responses"), which
  // says nothing about one response. Its digest filters do.
  if (automation.triggerType === 'schedule') {
    const digest = nodes.find((node) => node.type === 'digest');
    const filters = digest?.type === 'digest' ? (digest.data?.filters ?? []) : [];
    return filters.length === 0 || applyResponseFilters([response as any], filters).length === 1;
  }

  const data = triggerData(response);
  const visited = new Set<string>();
  let current = nodes.find((node) => node.type === 'trigger')?.id;
  while (current && !visited.has(current)) {
    if (current === nodeId) return true;
    visited.add(current);
    const from = nodes.find((node) => node.id === current);
    const branch =
      from?.type === 'condition' ? String(evaluateCondition(from.data.rules, from.data.combinator, data)) : undefined;
    current = edges.find((edge) => edge.source === from?.id && (!branch || edge.sourceHandle === branch))?.target;
  }
  return false;
};

const hasSelection = (automation: Pick<BackfillAutomation, 'graph'>): boolean =>
  asGraph(automation.graph).nodes.some(
    (node) => node.type === 'condition' || (node.type === 'digest' && (node.data?.filters ?? []).length > 0)
  );

const cursorOf = (response: UnsentResponse): ResponseCursor => ({ submittedAt: response.submittedAt, id: response.id });

const countPending = async (automation: BackfillAutomation, nodeId: string, limit = Infinity): Promise<number> => {
  if (!hasSelection(automation)) return automationStepRepository.countUnsent(automation.formId, automation.id, nodeId);

  let count = 0;
  let scanned = 0;
  let cursor: ResponseCursor | undefined;
  while (scanned < limit) {
    const page = await automationStepRepository.listUnsent(automation.formId, automation.id, nodeId, SCAN_PAGE_SIZE, cursor);
    count += page.filter((response) => responseReachesStep(automation, nodeId, response)).length;
    scanned += page.length;
    if (page.length < SCAN_PAGE_SIZE) break;
    cursor = cursorOf(page[page.length - 1]);
  }
  return count;
};

/** The file and the number of responses still missing from it, for every published spreadsheet step. */
export const listStepStates = async (automation: BackfillAutomation) => {
  const nodes = listSheetNodes(automation.graph);
  if (nodes.length === 0) return [];
  const states = new Map(
    (await automationStepRepository.listStates(automation.id)).map((row) => [row.nodeId, readState(row)])
  );
  const result = [];
  for (const node of nodes) {
    const state = states.get(node.id);
    result.push({
      nodeId: node.id,
      fileUrl: state?.document?.spreadsheetUrl ?? state?.document?.workbookUrl ?? null,
      fileName: state?.fileName ?? null,
      pendingResponses: await countPending(automation, node.id, PENDING_SCAN_LIMIT),
    });
  }
  return result;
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
  if (!node.config.connectionId) throw badRequest('Choose an account for this step first');
  return node;
};

export const startAutomationBackfill = async (automation: BackfillAutomation, nodeId: string, userId: string) => {
  const node = requireStep(automation, nodeId);
  if (automation.status !== 'ACTIVE') throw badRequest('Turn this automation on first');
  const boss = getBoss();
  if (!boss) throw badRequest('Automations are not running on this server');

  const totalCount = await countPending(automation, nodeId);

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
    const isDone = totalCount === 0;
    return repository.createJob({
      id: generateId(),
      automationId: automation.id,
      nodeId,
      status: isDone ? 'completed' : 'running',
      totalCount,
      startedById: userId,
      ...(isDone ? { completedAt: new Date() } : {}),
    });
  });

  if (job.status === 'running') {
    try {
      await enqueueBatch(boss, { jobId: job.id });
    } catch (error) {
      await finish(job.id, 'failed', 'Could not be started');
      throw error;
    }
  }
  return { job, actionType: node.actionType };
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
  if (!automation || automation.status !== 'ACTIVE' || !findSheetNode(automation.graph, nodeId)) {
    await finish(jobId, 'cancelled', 'Stopped because the automation was turned off or changed');
    return;
  }
  const form = await formRepository.findUnique({ where: { id: automation.formId }, select: { deletedAt: true } });
  if (!form || form.deletedAt) {
    await finish(jobId, 'cancelled', 'Stopped because the form was deleted');
    return;
  }

  const after = cursor ? { submittedAt: new Date(cursor.submittedAt), id: cursor.id } : undefined;
  const page = await automationStepRepository.listUnsent(automation.formId, automationId, nodeId, BATCH_SIZE, after);
  if (page.length === 0) {
    await finish(jobId, 'completed');
    return;
  }

  const batch = page.filter((response) => responseReachesStep(automation, nodeId, response));
  if (batch.length > 0) {
    const failure = await writeBatch(automation, nodeId, batch, jobId);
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
    const written = result.rowsAppended ?? 0;
    await automationStepRepository.updateRunningJob(jobId, {
      processedCount: { increment: written },
      succeededCount: { increment: written },
    });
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
