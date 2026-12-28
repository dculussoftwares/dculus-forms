import { Prisma } from '#prisma-client';
import { PREVIEW_RESPONSE_SOURCE } from '../services/tagService.js';
import { resolvePrisma, type RepositoryContext } from './baseRepository.js';

export interface UnsentResponse {
  id: string;
  data: Record<string, any>;
  submittedAt: Date;
  quizScore: number | null;
  quizMaxScore: number | null;
  quizPercentage: number | null;
  quizPassed: boolean | null;
}

export interface ResponseCursor {
  submittedAt: Date;
  id: string;
}

/** Step state, receipts and backfill jobs of automation steps that write to a spreadsheet. */
export const createAutomationStepRepository = (context?: RepositoryContext) => {
  const prisma = resolvePrisma(context);

  /** Serializes everything that decides "who works on this step now"; released with the transaction. */
  const lockStep = async (automationId: string, nodeId: string): Promise<void> => {
    await prisma.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`automation-step:${automationId}:${nodeId}`}, 0))`
    );
  };

  /** --- State --- */
  const findState = async (automationId: string, nodeId: string) =>
    prisma.automationStepState.findUnique({ where: { automationId_nodeId: { automationId, nodeId } } });

  const listStates = async (automationId: string) => prisma.automationStepState.findMany({ where: { automationId } });

  const saveState = async (automationId: string, nodeId: string, data: Prisma.InputJsonValue): Promise<void> => {
    await prisma.automationStepState.upsert({
      where: { automationId_nodeId: { automationId, nodeId } },
      create: { automationId, nodeId, data },
      update: { data },
    });
  };

  const deleteStates = async (automationId: string, nodeIds: string[]): Promise<void> => {
    await prisma.automationStepState.deleteMany({ where: { automationId, nodeId: { in: nodeIds } } });
  };

  /** Node ids of an automation that own state, receipts or a backfill job. */
  const listOwnedNodeIds = async (automationId: string): Promise<string[]> => {
    const rows = await prisma.$queryRaw<Array<{ nodeId: string }>>(Prisma.sql`
      SELECT "nodeId" FROM "automation_step_state" WHERE "automationId" = ${automationId}
      UNION SELECT "nodeId" FROM "automation_step_receipt" WHERE "automationId" = ${automationId}
      UNION SELECT "nodeId" FROM "automation_backfill_job" WHERE "automationId" = ${automationId}
    `);
    return rows.map((row) => row.nodeId);
  };

  /** --- Receipts --- */
  const findReceivedIds = async (automationId: string, nodeId: string, responseIds: string[]): Promise<string[]> =>
    responseIds.length === 0
      ? []
      : (
          await prisma.automationStepReceipt.findMany({
            where: { automationId, nodeId, responseId: { in: responseIds } },
            select: { responseId: true },
          })
        ).map((row) => row.responseId);

  const addReceipts = async (automationId: string, nodeId: string, responseIds: string[]): Promise<void> => {
    if (responseIds.length === 0) return;
    await prisma.automationStepReceipt.createMany({
      data: responseIds.map((responseId) => ({ automationId, nodeId, responseId })),
      skipDuplicates: true,
    });
  };

  const deleteReceipts = async (automationId: string, nodeIds: string[]): Promise<void> => {
    await prisma.automationStepReceipt.deleteMany({ where: { automationId, nodeId: { in: nodeIds } } });
  };

  // Preview submissions never trigger automations, so they are not "missing" from the sheet either.
  const withoutReceipt = (formId: string, automationId: string, nodeId: string) => Prisma.sql`
    r."formId" = ${formId}
      AND r."deletedAt" IS NULL
      AND COALESCE(r.metadata->>'source', '') <> ${PREVIEW_RESPONSE_SOURCE}
      AND NOT EXISTS (
        SELECT 1 FROM "automation_step_receipt" s
        WHERE s."automationId" = ${automationId} AND s."nodeId" = ${nodeId} AND s."responseId" = r.id
      )`;

  const countUnsent = async (formId: string, automationId: string, nodeId: string): Promise<number> => {
    const rows = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      SELECT COUNT(*)::bigint AS count FROM "response" r WHERE ${withoutReceipt(formId, automationId, nodeId)}
    `);
    return Number(rows[0]?.count ?? 0);
  };

  /** Responses with no receipt for this step, oldest first, after `cursor`. */
  const listUnsent = async (
    formId: string,
    automationId: string,
    nodeId: string,
    take: number,
    cursor?: ResponseCursor
  ): Promise<UnsentResponse[]> =>
    prisma.$queryRaw<UnsentResponse[]>(Prisma.sql`
      SELECT r.id, r.data, r."submittedAt", g.score AS "quizScore", g."maxScore" AS "quizMaxScore",
        g.percentage AS "quizPercentage", g.passed AS "quizPassed"
      FROM "response" r
      LEFT JOIN "response_grade" g ON g."responseId" = r.id
      WHERE ${withoutReceipt(formId, automationId, nodeId)}
        ${cursor ? Prisma.sql`AND (r."submittedAt", r.id) > (${cursor.submittedAt}, ${cursor.id})` : Prisma.empty}
      ORDER BY r."submittedAt" ASC, r.id ASC
      LIMIT ${take}
    `);

  /** --- Backfill jobs --- */
  const createJob = async (data: Prisma.AutomationBackfillJobUncheckedCreateInput) =>
    prisma.automationBackfillJob.create({ data });

  const findJob = async (id: string) => prisma.automationBackfillJob.findUnique({ where: { id } });

  const findLatestJob = async (automationId: string, nodeId: string) =>
    prisma.automationBackfillJob.findFirst({ where: { automationId, nodeId }, orderBy: { startedAt: 'desc' } });

  const findRunningJob = async (automationId: string, nodeId: string) =>
    prisma.automationBackfillJob.findFirst({ where: { automationId, nodeId, status: 'running' } });

  const listRunningJobs = async () => prisma.automationBackfillJob.findMany({ where: { status: 'running' } });

  /** Applies only while the job is running, so progress can never overwrite a cancellation. */
  const updateRunningJob = async (
    id: string,
    data: Prisma.AutomationBackfillJobUpdateManyMutationInput
  ): Promise<boolean> =>
    (await prisma.automationBackfillJob.updateMany({ where: { id, status: 'running' }, data })).count > 0;

  const deleteJobs = async (automationId: string, nodeIds: string[]): Promise<void> => {
    await prisma.automationBackfillJob.deleteMany({ where: { automationId, nodeId: { in: nodeIds } } });
  };

  return {
    lockStep,
    findState,
    listStates,
    saveState,
    deleteStates,
    listOwnedNodeIds,
    findReceivedIds,
    addReceipts,
    deleteReceipts,
    countUnsent,
    listUnsent,
    createJob,
    findJob,
    findLatestJob,
    findRunningJob,
    listRunningJobs,
    updateRunningJob,
    deleteJobs,
  };
};

export const automationStepRepository = createAutomationStepRepository();
