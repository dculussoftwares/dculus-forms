import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FieldType,
  buildFlowSteps,
  evaluateConditions,
  findFirstInvalidStep,
  isLayoutField,
  resolveCardOptions,
  resolveResumeKey,
  stepProgress,
  type FormField,
  type FormPage,
  isPageNameShown,
} from '@dculus/types';
import { RendererMode, cn } from '@dculus/utils';
import { ArrowDown, ArrowUp, ListOrdered, Loader2 } from 'lucide-react';
import { SinglePageForm, type LayoutStyles } from '../SinglePageForm';
import type { PageRendererProps } from '../PageRenderer';
import { useFormResponseContext } from '../FormResponseContext';
import { useFormFlow } from '../../hooks/useFormFlow';
import { useFormCompletion } from '../../hooks/useFormCompletion';
import { RecallText } from '../../hooks/useRecall';
import { useAutoAdvance } from './useAutoAdvance';
import { useFormResponseStore } from '../../stores/useFormResponseStore';
import { createPageDefaultValues, validatePageData } from '../../utils/zodSchemaBuilder';
import { DEFAULT_LAYOUT_STYLES } from '../../constants/formStyles';
import type { FormValidationState } from '../../types/validation';
import {
  mutedTextTokenClass,
  themedButtonClass,
  useFormTheme,
} from '../../layouts/shared/tokens';
import { CARD_COLUMN_CLASS, cardTitleClass, useCardStage } from '../../layouts/shared/CardStage';
import {
  CTA_BUTTON_CLASS,
  FOCUSABLE_SELECTOR,
  SendCopyCheckbox,
  SubmitErrorAlert,
  enterAdvancesFrom,
  focusField,
  revealTopOf,
  themedProgressClass,
} from '../navigationShared';
import { useStableStageHeight } from './useStableStageHeight';
import { useKeepFocusedVisible } from './useKeepFocusedVisible';
import { QUESTION_LIST_ATTR, QuestionListPanel } from './QuestionListPanel';

/** True for an answer a respondent has not given (false and 0 are answers). */
const isEmptyAnswer = (value: unknown): boolean => {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object' && !(value instanceof File) && !(value instanceof Date)) {
    return Object.values(value as Record<string, unknown>).every(isEmptyAnswer);
  }
  return false;
};

const isAnswerableField = (field: FormField): boolean =>
  !field.deleted &&
  !isLayoutField(field) &&
  field.type !== FieldType.RICH_TEXT_FIELD &&
  field.type !== FieldType.HIDDEN_FIELD;

// Square corner buttons (up, down, question list), readable over a picture too
const CHROME_BUTTON_CLASS =
  'inline-flex h-11 w-11 items-center justify-center rounded-md bg-white text-gray-700 shadow-md ring-1 ring-black/10 transition-colors hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none dark:bg-gray-800 dark:text-gray-100 dark:ring-white/20 dark:hover:bg-gray-700';
const HEADING_FONT_LABEL = 'font-[family-name:var(--df-font-heading)]';
const CARD_CTA_CLASS = cn(CTA_BUTTON_CLASS, 'rounded-lg px-6 py-3 text-base text-primary-foreground');

type FormHandle = {
  submit: () => void;
  validate: () => Promise<boolean>;
  getValidationState: () => FormValidationState;
  showAllValidationErrors: () => Promise<void>;
};

/**
 * One question per screen (docs/card-forms-strategy.md §3). A projection over the
 * same pages and answers as the classic renderer: it runs on the shared form-flow
 * core, renders each card through SinglePageForm with a "virtual page" scoped to
 * the card's fields, and submits through the same gate.
 */
export const CardRenderer: React.FC<PageRendererProps> = ({
  pages,
  className = '',
  layoutStyles,
  mode = RendererMode.PREVIEW,
  onPageSubmit,
  onFormComplete,
  onValidationError,
  initialPageId,
}) => {
  const theme = useFormTheme();
  const {
    mode: contextMode,
    responseCopySettings,
    onResponseCopyConsentChange,
    onPageChange,
    hiddenFieldIds,
    hiddenPageIds,
    formSchema,
    requiredOverrides,
    submitError,
    onDismissSubmitError,
    embedded,
  } = useFormResponseContext();
  const cardOptions = useMemo(() => resolveCardOptions(formSchema?.layout), [formSchema?.layout]);
  const rootRef = useRef<HTMLDivElement>(null);
  const stage = useCardStage();
  const stageMinHeight = useStableStageHeight(rootRef, !!embedded);
  useKeepFocusedVisible(rootRef);
  const contentRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<FormHandle>(null);
  const baseId = useId();
  const labelId = `${baseId}-card-label`;
  const questionListId = `${baseId}-question-list`;
  const questionListButtonRef = useRef<HTMLButtonElement>(null);
  const [questionListOpen, setQuestionListOpen] = useState(false);

  const [initialKey] = useState(() => resolveResumeKey(pages, 'cards', initialPageId));
  const flow = useFormFlow({ pages, mode: 'cards', hiddenFieldIds, hiddenPageIds, initialKey });
  const { steps, index, currentStep: step, goTo } = flow;
  const pageById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const page = step ? pageById.get(step.pageId) : undefined;

  const [isNavigating, setIsNavigating] = useState(false);
  const inFlight = useRef(false);
  const [sendResponseCopy, setSendResponseCopy] = useState(false);
  const [pendingErrorKey, setPendingErrorKey] = useState<string | undefined>();
  // Once a submit attempt found something to fix, every Next sweeps all questions again
  const sweepArmed = useRef(false);

  const handleResponseCopyConsentChange = useCallback(
    (checked: boolean) => {
      setSendResponseCopy(checked);
      onResponseCopyConsentChange?.(checked);
    },
    [onResponseCopyConsentChange]
  );

  const handleFormComplete = useFormCompletion(pages, onFormComplete);

  // The card's slice of the real page: same page id, so answers, logic, drafts and prefill are unchanged
  const stepFieldKey = step ? step.fieldIds.join('|') : '';
  const virtualPage = useMemo<FormPage | undefined>(() => {
    if (!page || !step) return undefined;
    const ids = new Set(step.fieldIds);
    return { ...page, fields: page.fields.filter((field) => ids.has(field.id)) };
  }, [page, step?.key, stepFieldKey]);

  // Classic seeds a page's defaults when the page is shown; do the same for the whole real
  // page here, so a card opened mid-page (preview deep-link) still submits earlier defaults.
  // Only missing values are filled: drafts, prefill and explicit blanks are kept.
  useEffect(() => {
    if (!page) return;
    const store = useFormResponseStore.getState();
    const missing: Record<string, unknown> = {};
    for (const [fieldId, value] of Object.entries(createPageDefaultValues(page))) {
      if (store.getFieldValue(page.id, fieldId) === undefined) missing[fieldId] = value;
    }
    if (Object.keys(missing).length > 0) store.mergePageResponses(page.id, missing);
  }, [page]);

  const answerableFields = useMemo(
    () => (virtualPage ? virtualPage.fields.filter(isAnswerableField) : []),
    [virtualPage]
  );
  const answerableIds = useMemo(() => answerableFields.map((field) => field.id), [answerableFields]);

  const pageAnswers = useFormResponseStore((state) => (page ? state.responses[page.id] : undefined));
  const hasAnswer = answerableIds.some((id) => !isEmptyAnswer(pageAnswers?.[id]));
  const allOptional = answerableFields.every(
    (field) => !(requiredOverrides.get(field.id) ?? (field as { validation?: { required?: boolean } }).validation?.required ?? false)
  );

  const cardLayoutStyles = useMemo<LayoutStyles>(() => {
    const base = layoutStyles ?? DEFAULT_LAYOUT_STYLES;
    return {
      ...base,
      field: {
        ...base.field,
        // A grid card keeps its fields at the normal size; the grid is the unit, not each label
        labelEmphasis:
          step?.kind === 'question'
            ? cn(
                stage ? cardTitleClass(stage.narrow) : 'text-[23px] sm:text-[30px] font-semibold leading-tight',
                theme.tokens.headingFont ? HEADING_FONT_LABEL : ''
              )
            : undefined,
        card: step?.kind === 'question' ? true : undefined,
        // Hotkey letters (A, B, C...) on the options of a single-question card
        optionBadges: step?.kind === 'question' ? true : undefined,
      },
    };
  }, [layoutStyles, step?.kind, theme.tokens.headingFont, stage?.narrow]);

  const stepKey = step?.key;
  useEffect(() => {
    if (stepKey) onPageChange?.(stepKey);
  }, [stepKey, onPageChange]);

  // Direction of the last move, for the entrance animation. Nothing moves on first render.
  const previousIndex = useRef(index);
  const direction = useRef<'none' | 'next' | 'prev'>('none');
  if (previousIndex.current !== index) {
    direction.current = index > previousIndex.current ? 'next' : 'prev';
    previousIndex.current = index;
  }

  // Progress never runs backwards because logic revealed more questions; going back may lower it.
  const progress = stepProgress(steps, index);
  const progressIndex = useRef(index);
  const maxPercent = useRef(0);
  if (index < progressIndex.current) maxPercent.current = progress.percent;
  else maxPercent.current = Math.max(maxPercent.current, progress.percent);
  progressIndex.current = index;
  const percent = maxPercent.current;

  // Takes focus for the card on screen. On touch the card itself takes it: no keyboard pops
  // up and the layout holds still.
  const focusCard = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const finePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
    const control = finePointer ? contentRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) : null;
    (control ?? root).focus({ preventScroll: true });
  }, []);

  // Opened by the Start button (a user gesture). Never on a first page load, so an embed never steals focus.
  const autoFocus = !!stage?.autoFocus;
  useEffect(() => {
    if (autoFocus) focusCard();
  }, []);

  // A new card: bring it into view and move focus
  const shownKey = useRef(stepKey);
  useEffect(() => {
    if (shownKey.current === stepKey) return;
    shownKey.current = stepKey;
    const root = rootRef.current;
    if (!root) return;
    stage?.scrollToTop();
    revealTopOf(root);
    focusCard();
  }, [stepKey]);

  const focusFirstInvalid = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const invalid = root.querySelector<HTMLElement>('[data-field-id] [aria-invalid="true"]');
    const container = invalid?.closest<HTMLElement>('[data-field-id]');
    if (container?.dataset.fieldId) focusField(root, container.dataset.fieldId);
  }, []);

  // A flagged question the rendered steps did not list yet: go to it once they do
  useEffect(() => {
    if (!pendingErrorKey || stepKey === pendingErrorKey) return;
    const target = steps.findIndex((candidate) => candidate.key === pendingErrorKey);
    if (target >= 0) goTo(target);
  }, [pendingErrorKey, stepKey, steps, goTo]);

  // After a jump back to a question the sweep flagged, show its errors once the card has mounted
  useEffect(() => {
    if (!pendingErrorKey || stepKey !== pendingErrorKey) return;
    let cancelled = false;
    void (async () => {
      await formRef.current?.showAllValidationErrors?.();
      if (cancelled) return;
      focusFirstInvalid();
      setPendingErrorKey(undefined);
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingErrorKey, stepKey, focusFirstInvalid]);

  // Reads visibility straight from the store, as the submit gate does, so values seeded in
  // the same click (hidden defaults) count before React re-renders
  const sweepForInvalid = useCallback(() => {
    const store = useFormResponseStore.getState();
    const visibility = evaluateConditions(formSchema?.conditions, store.getAllResponses(), { pages });
    const freshSteps = buildFlowSteps(pages, 'cards', visibility);
    const invalidByPage = new Map<string, Set<string>>();
    const invalidIn = (pageId: string): Set<string> => {
      let invalid = invalidByPage.get(pageId);
      if (!invalid) {
        invalid = new Set();
        const target = pageById.get(pageId);
        if (target) {
          const result = validatePageData(
            target,
            store.getPageResponses(pageId),
            visibility.hiddenFieldIds,
            visibility.requiredOverrides
          );
          for (const error of result.errors) invalid.add(error.field.split('.')[0]);
        }
        invalidByPage.set(pageId, invalid);
      }
      return invalid;
    };
    return findFirstInvalidStep(pages, freshSteps, (pageId, fieldId) => invalidIn(pageId).has(fieldId));
  }, [formSchema, pageById, pages]);

  const goNext = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsNavigating(true);
    try {
      if (!step || !page) {
        // Conditions can hide every question, but submission still needs the same lock
        await handleFormComplete();
        return;
      }

      const form = formRef.current;
      if (form) {
        const valid = await form.validate();
        if (!valid) {
          await form.showAllValidationErrors?.();
          const current = formRef.current;
          if (!current) return;
          const order = answerableIds;
          const messages = Object.keys(current.getValidationState().errors).sort(
            (a, b) => order.indexOf(a) - order.indexOf(b)
          );
          focusFirstInvalid();
          onValidationError?.(page.id, messages);
          return;
        }
        form.submit();
      }

      const isLast = index >= steps.length - 1;
      if (isLast || sweepArmed.current) {
        // Hidden-type fields never get a card. Seed any unset one first, so the sweep sees the
        // same visibility the submit gate will (a hidden default can reveal a required question)
        const store = useFormResponseStore.getState();
        for (const hiddenPage of pages) {
          for (const field of hiddenPage.fields) {
            if (field.deleted || field.type !== FieldType.HIDDEN_FIELD) continue;
            if (store.getFieldValue(hiddenPage.id, field.id) === undefined) {
              store.mergePageResponses(hiddenPage.id, {
                [field.id]: (field as { defaultValue?: string }).defaultValue || '',
              });
            }
          }
        }
        const found = sweepForInvalid();
        if (found) {
          sweepArmed.current = true;
          const target = steps.findIndex((candidate) => candidate.key === found.stepKey);
          if (target < 0) {
            // Revealed by a value seeded just now: open it once the next render lists it
            setPendingErrorKey(found.stepKey);
          } else if (target !== index) {
            setPendingErrorKey(found.stepKey);
            goTo(target);
          } else {
            await formRef.current?.showAllValidationErrors?.();
            focusFirstInvalid();
          }
          return;
        }
      }

      if (isLast) {
        await handleFormComplete();
      } else goTo(index + 1);
    } catch (error) {
      console.error('Navigation error:', error);
    } finally {
      inFlight.current = false;
      setIsNavigating(false);
    }
  }, [
    step,
    page,
    index,
    steps,
    pages,
    answerableIds,
    goTo,
    handleFormComplete,
    focusFirstInvalid,
    onValidationError,
    sweepForInvalid,
  ]);

  // Hotkeys and auto-advance for a card holding exactly one question (never a grid card)
  const choiceField = step?.kind === 'question' && answerableFields.length === 1 ? answerableFields[0] : undefined;
  const isAnswerValid = useCallback((): boolean => {
    if (!page || !choiceField) return false;
    const store = useFormResponseStore.getState();
    const visibility = evaluateConditions(formSchema?.conditions, store.getAllResponses(), { pages });
    const result = validatePageData(
      page,
      store.getPageResponses(page.id),
      visibility.hiddenFieldIds,
      visibility.requiredOverrides
    );
    return !result.errors.some((error) => error.field.split('.')[0] === choiceField.id);
  }, [page, choiceField, formSchema, pages]);
  useAutoAdvance({
    rootRef,
    field: choiceField,
    pageId: page?.id,
    stepKey,
    isLast: flow.isLast,
    advance: goNext,
    isAnswerValid,
    enabled: cardOptions.autoAdvance,
    suspended: questionListOpen,
  });

  const goPrev = useCallback(() => {
    if (inFlight.current || !step || index <= 0) return;
    formRef.current?.submit();
    setPendingErrorKey(undefined);
    goTo(index - 1);
  }, [step, index, goTo]);

  const closeQuestionList = useCallback(() => {
    setQuestionListOpen(false);
    questionListButtonRef.current?.focus({ preventScroll: true });
  }, []);

  const toggleQuestionList = () => {
    if (questionListOpen) {
      closeQuestionList();
      return;
    }
    // Commit what is typed on this card so the jump limit sees it
    formRef.current?.submit();
    setQuestionListOpen(true);
  };

  const getFirstInvalidKey = useCallback(() => sweepForInvalid()?.stepKey, [sweepForInvalid]);

  // Same movement as the arrows: commit the card, then go. The new card takes focus itself
  // (see the step-change effect); jumping to the card already shown focuses it here.
  const jumpTo = useCallback(
    (target: number) => {
      if (inFlight.current) return;
      formRef.current?.submit();
      setPendingErrorKey(undefined);
      setQuestionListOpen(false);
      if (target === index) rootRef.current?.focus({ preventScroll: true });
      else goTo(target);
    },
    [index, goTo]
  );

  if (pages.length === 0) {
    return (
      <div className={`text-center py-12 ${className}`}>
        <p className="text-gray-500 dark:text-gray-400">
          No pages created yet. Add pages and fields to see them here.
        </p>
      </div>
    );
  }

  // A dropdown that already has a value: Enter moves on (like a radio's auto-advance) instead of
  // reopening the list. Runs in the capture phase because the select opens itself on Enter.
  const handleKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || target.getAttribute('role') !== 'combobox') return;
    if (target.getAttribute('aria-expanded') === 'true' || target.hasAttribute('data-placeholder')) return;
    if (!target.closest('[data-field-id]')) return;
    event.preventDefault();
    event.stopPropagation();
    void goNext();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.shiftKey || event.altKey) return;
    const target = event.target;
    const modified = event.ctrlKey || event.metaKey;
    const advances = modified
      ? target instanceof HTMLTextAreaElement || enterAdvancesFrom(target)
      : enterAdvancesFrom(target);
    if (!advances) return;
    event.preventDefault();
    // Blur first so the field commits what was typed (a phone number commits on blur) before validation
    (target as HTMLElement).blur();
    void goNext();
  };

  const isLast = flow.isLast;
  const isStatement = step?.kind === 'statement';
  const showsQuestionNumber = cardOptions.showQuestionNumbers && !!step && (step.kind === 'question' || step.kind === 'grid');
  const showsEyebrow = !!page && !!page.title && isPageNameShown(page);
  const actionLabel = isStatement ? 'Continue' : hasAnswer || !allOptional ? 'Next' : 'Skip';
  const mutedClass = mutedTextTokenClass(theme);
  const animation =
    direction.current === 'none'
      ? ''
      : direction.current === 'next'
        ? 'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-[250ms]'
        : 'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-4 motion-safe:duration-[250ms]';
  const announcement = step && !isStatement && progress.total > 0 ? `Question ${progress.position} of ${progress.total}` : '';

  const showsList = cardOptions.showQuestionList && steps.some((candidate) => candidate.kind !== 'statement');
  const chrome = (
    <div
      data-testid="viewer-card-chrome"
      className={cn('absolute inset-0 flex items-end justify-end p-3 pointer-events-none', stage?.chromeClass, mutedClass)}
    >
      <div className="pointer-events-auto flex items-center gap-2">
        {progress.total > 0 && cardOptions.progressStyle !== 'none' && (
          <div data-testid="viewer-card-progress">
            {cardOptions.progressStyle === 'bar' && (
              <div
                // Positioned against the whole chrome layer: a bar across the top of the stage
                className="absolute top-0 inset-x-0 h-[5px] bg-gray-500/20 overflow-hidden"
                role="progressbar"
                aria-label="Form progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <div className={themedProgressClass(theme)} style={{ width: `${percent}%` }} />
              </div>
            )}
            <span
              data-df-muted=""
              className="inline-flex h-10 items-center rounded-md bg-white px-3 text-xs tabular-nums text-gray-600 shadow-md ring-1 ring-black/10 dark:bg-gray-800 dark:text-gray-300 dark:ring-white/20"
            >
              {progress.position} of {progress.total}
            </span>
          </div>
        )}
        {showsList && (
          <div className="relative">
            <button
              ref={questionListButtonRef}
              type="button"
              data-testid="viewer-question-list-button"
              {...{ [`${QUESTION_LIST_ATTR}-toggle`]: '' }}
              onClick={toggleQuestionList}
              disabled={isNavigating}
              aria-label="Questions"
              aria-haspopup="true"
              aria-expanded={questionListOpen}
              aria-controls={questionListOpen ? questionListId : undefined}
              className={CHROME_BUTTON_CLASS}
            >
              <ListOrdered className="w-4 h-4" aria-hidden="true" />
            </button>
            {questionListOpen && (
              <QuestionListPanel
                id={questionListId}
                pages={pages}
                steps={steps}
                index={index}
                showNumbers={cardOptions.showQuestionNumbers}
                getFirstInvalidKey={getFirstInvalidKey}
                onSelect={jumpTo}
                onClose={closeQuestionList}
              />
            )}
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="viewer-prev-button"
            onClick={goPrev}
            disabled={isNavigating || index <= 0}
            aria-label="Previous question"
            className={CHROME_BUTTON_CLASS}
          >
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="viewer-card-next-arrow"
            onClick={goNext}
            disabled={isNavigating || isLast}
            aria-label="Next question"
            className={CHROME_BUTTON_CLASS}
          >
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      role="group"
      tabIndex={-1}
      onKeyDownCapture={handleKeyDownCapture}
      onKeyDown={handleKeyDown}
      aria-label={announcement || 'Form'}
      style={stageMinHeight ? { minHeight: stageMinHeight } : undefined}
      className={`relative flex-1 flex flex-col outline-none ${mutedClass ? `${mutedClass} ` : ''}${className}`}
      data-presentation={cardOptions.presentation}
      data-testid="viewer-card"
      data-step-key={step?.key}
    >
      <div className="sr-only" aria-live="polite" data-testid="viewer-card-announcer">
        {announcement}
      </div>

      <div
        ref={contentRef}
        // Bottom room keeps the last row clear of the corner buttons
        className={cn('flex-1 flex flex-col justify-center pt-10 pb-28', CARD_COLUMN_CLASS)}
      >
        <div key={step?.key ?? 'empty'} className={animation}>
          {step && showsEyebrow && page && (
            <p
              id={labelId}
              data-df-muted=""
              data-testid="viewer-card-section"
              className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <RecallText text={page.title} location={{ kind: 'page', pageId: page.id }} />
            </p>
          )}
          {showsQuestionNumber && (
            <p
              data-df-muted=""
              data-testid="viewer-card-number"
              className="mb-1 text-sm font-semibold tabular-nums text-gray-500 dark:text-gray-400"
              aria-hidden="true"
            >
              {progress.position} →
            </p>
          )}

          {virtualPage && (
            <SinglePageForm
              key={step?.key}
              page={virtualPage}
              scopeFieldIds={answerableIds}
              formRef={formRef}
              showSubmitButton={false}
              enableRealtimeValidation={true}
              layoutStyles={cardLayoutStyles}
              mode={mode}
              onSubmit={(pageId, data) => onPageSubmit?.(pageId, data)}
            />
          )}

          {isLast && contextMode !== RendererMode.EDIT && responseCopySettings?.enabled && responseCopySettings.mode === 'respondentChoice' && (
            <SendCopyCheckbox checked={sendResponseCopy} onChange={handleResponseCopyConsentChange} />
          )}

          {submitError && <SubmitErrorAlert message={submitError} onDismiss={onDismissSubmitError} />}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {isLast ? (
              <button
                data-testid="viewer-submit-button"
                onClick={goNext}
                disabled={isNavigating}
                aria-busy={isNavigating}
                className={themedButtonClass(CARD_CTA_CLASS, theme)}
              >
                {contextMode === RendererMode.EDIT ? 'Update Response' : 'Submit'}
                {isNavigating ? (
                  <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            ) : (
              <button
                data-testid="viewer-next-button"
                onClick={goNext}
                disabled={isNavigating}
                className={themedButtonClass(CARD_CTA_CLASS, theme)}
              >
                {actionLabel}
                <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            )}
            <span data-df-muted="" className="hidden sm:inline text-xs text-gray-500 dark:text-gray-300" aria-hidden="true">
              press Enter ↵
            </span>
          </div>
        </div>
      </div>

      {/* On a CardStage the progress bar and arrows sit on the stage, which does not scroll */}
      {stage ? stage.chromeHost && createPortal(chrome, stage.chromeHost) : chrome}
    </div>
  );
};
