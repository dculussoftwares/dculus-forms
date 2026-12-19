import { deserializeFormSchema } from '@dculus/types';
import type { FormSchema, QuestionGradeResult, QuizSettings } from '@dculus/types';
import type { ResponseGrade as ResponseGradeRow } from '#prisma-client';
import { responseGradeRepository, responseRepository, formRepository } from '../../repositories/index.js';
import { getFormSchemaFromHocuspocus } from '../hocuspocus.js';
import { logger } from '../../lib/logger.js';
import { gradeResponse } from './gradingEngine.js';
import { saveGrade, type GradeStatus } from './gradingService.js';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Responses regraded per database round trip when a whole form is regraded. */
const REGRADE_BATCH_SIZE = 200;

export interface QuizGradingContext {
  schema: FormSchema;
  settings: QuizSettings;
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Loads what grading needs for a form: its live schema (collaboration document, falling back to
 * the stored column) and its quiz settings. Null when the form is not an enabled quiz.
 */
export const loadQuizGradingContext = async (formId: string): Promise<QuizGradingContext | null> => {
  const form = await formRepository.findUnique({
    where: { id: formId },
    select: { settings: true, formSchema: true },
  });
  const settings = (form?.settings as { quiz?: QuizSettings } | null)?.quiz;
  if (!form || !settings?.enabled) return null;
  const rawSchema = (await getFormSchemaFromHocuspocus(formId)) ?? form.formSchema;
  if (!rawSchema) return null;
  return { schema: deserializeFormSchema(rawSchema), settings };
};

/**
 * Re-runs the grading engine for one response's current answers and replaces its grade.
 *
 * A manual override (a grader's points/comment) is kept for a question whose answer did not
 * change, with its points clamped to the question's current value; every other question takes the
 * fresh automatic result. A grade a human already finished (REVIEWED / RELEASED) stays in that
 * state as long as nothing is waiting for manual grading again.
 */
export const regradeResponseRecord = async (
  responseId: string,
  data: Record<string, unknown>,
  context: QuizGradingContext,
  existing?: ResponseGradeRow | null
): Promise<ResponseGradeRow> => {
  const previous = existing === undefined ? await responseGradeRepository.findByResponseId(responseId) : existing;
  const result = gradeResponse(context.schema, context.settings, data);

  const previousDetail: QuestionGradeResult[] = Array.isArray(previous?.detail)
    ? (previous!.detail as unknown as QuestionGradeResult[])
    : [];
  const overrides = new Map(previousDetail.filter((q) => q.overriddenBy).map((q) => [q.fieldId, q]));

  const detail = result.questions.map((question) => {
    const override = overrides.get(question.fieldId);
    if (!override || !sameValue(override.submittedValue, question.submittedValue)) return question;
    return {
      ...question,
      correct: override.correct,
      pointsAwarded: round2(Math.min(Math.max(override.pointsAwarded, 0), question.pointValue)),
      overriddenBy: override.overriddenBy,
      ...(override.graderComment !== undefined ? { graderComment: override.graderComment } : {}),
    };
  });

  const score = round2(detail.reduce((sum, q) => sum + q.pointsAwarded, 0));
  const maxScore = result.maxScore;
  const percentage = maxScore > 0 ? round2((score / maxScore) * 100) : 0;
  const passThreshold = context.settings.passThresholdPercent ?? 60;
  const pending = detail.some((q) => q.correct === null);

  let status: GradeStatus = pending ? 'NEEDS_REVIEW' : 'AUTO_GRADED';
  if (!pending && (previous?.status === 'REVIEWED' || previous?.status === 'RELEASED')) {
    status = previous.status;
  }

  return saveGrade({
    responseId,
    score,
    maxScore,
    percentage,
    passed: percentage >= passThreshold,
    status,
    autoScore: result.score,
    detail,
    gradedById: previous?.gradedById ?? null,
    releasedAt: status === 'RELEASED' ? previous?.releasedAt ?? null : null,
    schemaVersion: previous?.schemaVersion,
    attemptNumber: previous?.attemptNumber,
    integrity: previous?.integrity,
  });
};

/**
 * Called after a response's answers were edited: recomputes its grade so the score never goes
 * stale. Best effort, like grading at submit — a failure is logged and never fails the edit.
 */
export const regradeAfterEdit = async (responseId: string): Promise<ResponseGradeRow | null> => {
  try {
    const response = await responseRepository.findUnique({
      where: { id: responseId },
      select: { id: true, formId: true, data: true },
    });
    if (!response) return null;
    const context = await loadQuizGradingContext(response.formId);
    if (!context) return null;
    return await regradeResponseRecord(responseId, (response.data ?? {}) as Record<string, unknown>, context);
  } catch (error) {
    logger.error('Error regrading quiz response after edit:', error);
    return null;
  }
};

export interface RegradeFormResult {
  regradedCount: number;
  failedCount: number;
}

/**
 * Regrades every (non-deleted) response of a quiz form against the current answer keys, points and
 * pass threshold. Responses are processed in id-ordered batches; one failing response is counted
 * and skipped rather than aborting the run.
 */
export const regradeFormResponses = async (formId: string): Promise<RegradeFormResult> => {
  const context = await loadQuizGradingContext(formId);
  if (!context) return { regradedCount: 0, failedCount: 0 };

  let regradedCount = 0;
  let failedCount = 0;
  let cursor: string | undefined;

  for (;;) {
    const batch = await responseRepository.findMany({
      where: { formId, deletedAt: null },
      orderBy: { id: 'asc' },
      take: REGRADE_BATCH_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, data: true },
    });
    if (batch.length === 0) break;

    const grades = await responseGradeRepository.findMany({
      where: { responseId: { in: batch.map((r) => r.id) } },
    });
    const gradeByResponse = new Map(grades.map((g) => [g.responseId, g]));

    for (const response of batch) {
      try {
        await regradeResponseRecord(
          response.id,
          (response.data ?? {}) as Record<string, unknown>,
          context,
          gradeByResponse.get(response.id) ?? null
        );
        regradedCount += 1;
      } catch (error) {
        failedCount += 1;
        logger.error(`Error regrading response ${response.id}:`, error);
      }
    }

    cursor = batch[batch.length - 1].id;
    if (batch.length < REGRADE_BATCH_SIZE) break;
  }

  return { regradedCount, failedCount };
};
