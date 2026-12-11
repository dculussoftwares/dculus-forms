import { buildFlowSteps, parseStepKey, resolvePageMode, PageModeType } from '@dculus/types';
import type { FormPage } from '@dculus/types';

export const STEP_KEY_MAX_LEN = 200;
export const STEP_INDEX_MAX = 500;

export interface StepProgressInput {
  stepKey: string;
  stepIndex: number;
  stepCount: number;
}

/** Returns an error message, or null when the progress report is acceptable. */
export function validateStepProgress(input: StepProgressInput): string | null {
  if (typeof input.stepKey !== 'string' || input.stepKey.length === 0 || input.stepKey.length > STEP_KEY_MAX_LEN) {
    return `Invalid stepKey: must be 1-${STEP_KEY_MAX_LEN} characters`;
  }
  for (const [name, value] of [['stepIndex', input.stepIndex], ['stepCount', input.stepCount]] as const) {
    if (!Number.isInteger(value) || value < 0 || value > STEP_INDEX_MAX) {
      return `Invalid ${name}: must be an integer between 0 and ${STEP_INDEX_MAX}`;
    }
  }
  if (input.stepIndex >= Math.max(input.stepCount, 1)) {
    return 'Invalid stepIndex: must be lower than stepCount';
  }
  return null;
}

export interface FurthestStepGroup {
  furthestStepKey: string | null;
  furthestStepIndex: number | null;
  count: number;
}

export interface CardDropoffStep {
  stepKey: string;
  label: string;
  index: number;
  reached: number;
}

export interface CardDropoff {
  isCardMode: boolean;
  steps: CardDropoffStep[];
  /** View sessions in range that reported card progress */
  sessions: number;
  /** Submissions in range */
  completions: number;
}

interface SchemaLike {
  pages?: FormPage[];
  layout?: { pageMode?: unknown } | null;
}

/**
 * Funnel for a card-mode form: for each card in the CURRENT order, how many sessions reached it.
 * A session's position comes from its furthest step key in the current order; a key no longer
 * present (card removed, or a statement) is resolved through its anchor question, and otherwise
 * falls back to the stored index (clamped to the current card count).
 */
export function computeCardDropoff(
  schema: SchemaLike | null | undefined,
  groups: FurthestStepGroup[],
  completions: number
): CardDropoff {
  const pages = (schema?.pages ?? []).map((page) => ({
    ...page,
    fields: (page.fields ?? []).filter((field) => !field.deleted),
  })) as FormPage[];
  if (resolvePageMode(schema?.layout) !== PageModeType.CARDS) {
    return { isCardMode: false, steps: [], sessions: 0, completions };
  }
  const flow = buildFlowSteps(pages, 'cards');
  const fieldsById = new Map(pages.flatMap((page) => page.fields ?? []).map((field) => [field.id, field]));
  const positionOf = new Map(flow.map((step, i) => [step.key, i]));

  const endingAt = new Array<number>(flow.length).fill(0);
  let sessions = 0;
  for (const group of groups) {
    if (group.count <= 0) continue;
    let position = group.furthestStepKey !== null ? positionOf.get(group.furthestStepKey) : undefined;
    if (position === undefined && group.furthestStepKey !== null) {
      const { anchorId } = parseStepKey(group.furthestStepKey);
      if (anchorId !== undefined) {
        const holder = flow.findIndex((step) => step.fieldIds.includes(anchorId));
        if (holder >= 0) position = holder;
      }
    }
    if (position === undefined) {
      if (group.furthestStepIndex === null || flow.length === 0) continue;
      position = Math.min(Math.max(group.furthestStepIndex, 0), flow.length - 1);
    }
    endingAt[position] += group.count;
    sessions += group.count;
  }

  let running = 0;
  const reachedAt = new Array<number>(flow.length).fill(0);
  for (let i = flow.length - 1; i >= 0; i--) {
    running += endingAt[i];
    reachedAt[i] = running;
  }

  const steps = flow.map((step, i) => {
    const anchor = parseStepKey(step.key).anchorId;
    const field = anchor !== undefined ? fieldsById.get(anchor) : undefined;
    const label = (field as { label?: string } | undefined)?.label;
    return {
      stepKey: step.key,
      label: typeof label === 'string' ? label : '',
      index: i,
      reached: reachedAt[i],
    };
  });
  return { isCardMode: true, steps, sessions, completions };
}
