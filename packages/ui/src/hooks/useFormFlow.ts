import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildFlowSteps, reconcileStepIndex, type FlowMode, type FlowStep, type FormPage } from '@dculus/types';

export interface UseFormFlowOptions {
  pages: FormPage[];
  mode: FlowMode;
  hiddenFieldIds: ReadonlySet<string>;
  hiddenPageIds: ReadonlySet<string>;
  /** Step key (or page id in classic mode) to open on first render. Unknown keys fall back to the first step. */
  initialKey?: string;
}

export interface FormFlow {
  /** Steps the respondent can currently reach, in order. */
  steps: FlowStep[];
  /** Index into `steps`. May briefly point past a step logic just removed; `currentStep` is then undefined for one render. */
  index: number;
  currentStep: FlowStep | undefined;
  isFirst: boolean;
  isLast: boolean;
  /** Moves to `steps[index]` and remembers its key, so logic changes can follow it. */
  goTo: (index: number) => void;
}

/**
 * Shared navigation state for the classic and card renderers
 * (docs/card-forms-strategy.md D2). The respondent's position is remembered by
 * step key, so when conditional logic adds or removes steps the renderer
 * follows the step it was on, or falls back to the nearest previous visible
 * step when that step itself disappears (never stranding the respondent).
 */
export const useFormFlow = ({
  pages,
  mode,
  hiddenFieldIds,
  hiddenPageIds,
  initialKey,
}: UseFormFlowOptions): FormFlow => {
  const steps = useMemo(
    () => buildFlowSteps(pages, mode, { hiddenFieldIds, hiddenPageIds }),
    [pages, mode, hiddenFieldIds, hiddenPageIds]
  );
  // The full order, used to place a step logic just hid relative to the visible ones
  const allSteps = useMemo(() => buildFlowSteps(pages, mode), [pages, mode]);

  const [index, setIndex] = useState(() => {
    if (!initialKey) return 0;
    const found = steps.findIndex((step) => step.key === initialKey);
    if (found >= 0) return found;
    // Cards: a requested card that logic hides right now (a preview deep-link, a draft
    // whose card a prefilled answer hid) opens on the nearest earlier visible card, not
    // the first one. Classic keeps its first-page fallback unchanged.
    return mode === 'cards' ? reconcileStepIndex(steps, allSteps, initialKey, pages) : 0;
  });

  // Which step the respondent is actually on, so the index can be reconciled
  // when visibility changes shift the list
  const currentStep = steps[index];
  const intendedKeyRef = useRef<string | undefined>(undefined);
  if (intendedKeyRef.current === undefined) {
    intendedKeyRef.current = currentStep?.key;
  }

  const goTo = useCallback(
    (next: number) => {
      intendedKeyRef.current = steps[next]?.key;
      setIndex(next);
    },
    [steps]
  );

  useEffect(() => {
    if (steps.length === 0) return;
    const target = reconcileStepIndex(steps, allSteps, intendedKeyRef.current, pages);
    if (steps[target]?.key !== intendedKeyRef.current) {
      // The intended step is gone: remember where the respondent landed instead
      intendedKeyRef.current = steps[target]?.key;
    }
    if (target !== index) setIndex(target);
  }, [steps, allSteps, index, pages]);

  return {
    steps,
    index,
    currentStep,
    isFirst: index === 0,
    isLast: index >= steps.length - 1,
    goTo,
  };
};
