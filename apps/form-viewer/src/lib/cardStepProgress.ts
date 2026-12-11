import { buildFlowSteps, reconcileStepIndex, resolvePageMode, PageModeType } from '@dculus/types';
import type { FormSchema } from '@dculus/types';

/**
 * Position of a card step in the form's full card order (logic-hidden cards included, so indexes
 * stay stable between respondents). Null for classic forms and for out-of-range reports.
 */
export const cardStepProgress = (
  schema: FormSchema | null | undefined,
  stepKey: string
): { index: number; count: number } | null => {
  if (!schema || resolvePageMode(schema.layout) !== PageModeType.CARDS) return null;
  const steps = buildFlowSteps(schema.pages, 'cards');
  if (steps.length === 0) return null;
  const index = reconcileStepIndex(steps, steps, stepKey, schema.pages);
  const count = Math.min(steps.length, 500);
  return { index: Math.min(index, count - 1), count };
};
