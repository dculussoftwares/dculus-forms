import React, { useEffect, useMemo, useRef } from 'react';
import { type FlowStep, type FormPage, parseStepKey, stepProgress } from '@dculus/types';
import { cn, stripHtmlAndTruncate } from '@dculus/utils';
import { Check } from 'lucide-react';
import { RecallText } from '../../hooks/useRecall';
import { useFormResponseStore } from '../../stores/useFormResponseStore';
import { themedSurfaceClass, useFormTheme } from '../../layouts/shared/tokens';

const LABEL_MAX_LENGTH = 120;
export const QUESTION_LIST_ATTR = 'data-df-question-list';

const isEmpty = (value: unknown): boolean => {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object' && !(value instanceof File) && !(value instanceof Date)) {
    return Object.values(value as Record<string, unknown>).every(isEmpty);
  }
  return false;
};

const labelOf = (field: FormPage['fields'][number]): string => (field as { label?: string }).label ?? '';

interface QuestionListPanelProps {
  id: string;
  pages: FormPage[];
  steps: FlowStep[];
  /** Index of the card on screen. */
  index: number;
  showNumbers: boolean;
  /** Key of the first step with an invalid answer, or undefined when every step is valid. Recomputed when answers change. */
  getFirstInvalidKey: () => string | undefined;
  /** Jump to the step at this index in `steps`. */
  onSelect: (stepIndex: number) => void;
  /** Close and hand focus back to the Questions button. */
  onClose: () => void;
}

/**
 * Respondent question list for card forms. Lists question and grid cards only: a statement
 * card (rich text with nothing to answer) has no label or number and is not counted in
 * "X of Y", so it is left out; respondents still pass it with the arrows. The panel is
 * rendered inside the form root (never a portal), so it keeps the form's theme variables
 * and works inside an iframe.
 */
export const QuestionListPanel: React.FC<QuestionListPanelProps> = ({
  id,
  pages,
  steps,
  index,
  showNumbers,
  getFirstInvalidKey,
  onSelect,
  onClose,
}) => {
  const theme = useFormTheme();
  const panelRef = useRef<HTMLDivElement>(null);
  // Subscribing re-renders the list (answered marks, jump limit) as answers change
  const responses = useFormResponseStore((state) => state.responses);

  const fieldById = useMemo(() => {
    const map = new Map<string, { pageId: string; field: FormPage['fields'][number] }>();
    for (const page of pages) for (const field of page.fields) map.set(field.id, { pageId: page.id, field });
    return map;
  }, [pages]);

  // `responses` is the change signal for the sweep
  const invalidKey = useMemo(() => getFirstInvalidKey(), [getFirstInvalidKey, responses, steps]);
  const limit = invalidKey === undefined ? Infinity : steps.findIndex((candidate) => candidate.key === invalidKey);

  const items = steps
    .map((step, stepIndex) => ({ step, stepIndex }))
    .filter(({ step }) => step.kind === 'question' || step.kind === 'grid')
    .map(({ step, stepIndex }) => {
      const { anchorId } = parseStepKey(step.key);
      const anchor = anchorId ? fieldById.get(anchorId) : undefined;
      const children = step.fieldIds
        .map((fieldId) => fieldById.get(fieldId))
        .filter((entry): entry is NonNullable<typeof entry> => !!entry);
      // A grid container has no label of its own: use its first labelled child
      const labelled = step.kind === 'grid' ? children.find((entry) => labelOf(entry.field) && entry.field.id !== anchorId) : anchor;
      const rawLabel = labelled ? labelOf(labelled.field) : '';
      // Rich-text preambles and grid containers hold no value, so only real answers count
      const answered = children.some((entry) => !isEmpty(responses[entry.pageId]?.[entry.field.id]));
      return {
        step,
        stepIndex,
        number: stepProgress(steps, stepIndex).position,
        label: stripHtmlAndTruncate(rawLabel, LABEL_MAX_LENGTH),
        fieldId: labelled?.field.id,
        answered,
        allowed: stepIndex <= limit || stepIndex === index,
      };
    });

  // Move focus into the panel on open: the current question
  useEffect(() => {
    const target =
      panelRef.current?.querySelector<HTMLElement>('[aria-current="step"]') ??
      panelRef.current?.querySelector<HTMLElement>('button');
    target?.focus({ preventScroll: true });
  }, []);

  // Outside click closes; the toggle button handles its own clicks
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(`[${QUESTION_LIST_ATTR}-toggle]`)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      ref={panelRef}
      id={id}
      role="region"
      aria-label="Questions"
      {...{ [QUESTION_LIST_ATTR]: '' }}
      data-testid="viewer-question-list"
      onKeyDown={handleKeyDown}
      className={themedSurfaceClass(
        'absolute bottom-full right-0 mb-2 w-[min(22rem,calc(100vw-2rem))] max-h-[min(60vh,24rem)] overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-900',
        theme
      )}
    >
      <ul className="m-0 list-none p-0">
        {items.map((item) => (
          <li key={item.step.key}>
            <button
              type="button"
              data-testid="viewer-question-list-item"
              data-step-key={item.step.key}
              aria-current={item.stepIndex === index ? 'step' : undefined}
              aria-disabled={item.allowed ? undefined : true}
              title={item.allowed ? undefined : 'Answer the required question before this one first'}
              onClick={() => {
                if (item.allowed) onSelect(item.stepIndex);
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-current',
                item.stepIndex === index && 'font-semibold',
                item.allowed
                  ? 'text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800'
                  : 'cursor-not-allowed text-gray-400 dark:text-gray-500'
              )}
            >
              {showNumbers && (
                <span data-df-muted="" className="w-6 shrink-0 tabular-nums text-xs text-gray-500 dark:text-gray-400">
                  {item.number}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">
                {item.label ? (
                  <RecallText text={item.label} location={item.fieldId ? { kind: 'field', fieldId: item.fieldId } : undefined} />
                ) : (
                  'Untitled question'
                )}
              </span>
              {item.answered && (
                <>
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="sr-only">Answered</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
