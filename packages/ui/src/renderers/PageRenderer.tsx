import React, { useState, useRef, useCallback, useEffect, useId, useMemo } from 'react';
import { FieldType, FormPage, evaluateConditions, isLayoutField, stripHiddenResponses } from '@dculus/types';
import { normalizeUrlAnswers } from './normalizeUrlAnswers';
import { RendererMode, cn } from '@dculus/utils';
import { SinglePageForm, LayoutStyles } from './SinglePageForm';
import { useFormResponseStore } from '../stores/useFormResponseStore';
import { FormValidationState, FormNavigationState } from '../types/validation';
import { useFormResponseContext } from './FormResponseContext';
import { RecallText } from '../hooks/useRecall';
import { Checkbox } from '../checkbox';
import { Loader2 } from 'lucide-react';
import {
  mutedTextTokenClass,
  themedButtonClass,
  themedSurfaceClass,
  useFormTheme,
  type ResolvedFormTheme,
} from '../layouts/shared/tokens';

export type { LayoutStyles } from './SinglePageForm';

interface PageRendererProps {
  pages: FormPage[];
  className?: string;
  showPageNavigation?: boolean;
  layoutStyles?: LayoutStyles;
  mode?: RendererMode;
  onPageSubmit?: (pageId: string, data: Record<string, any>) => void;
  onFormComplete?: (allData: Record<string, Record<string, any>>) => void | Promise<void>;
  onValidationError?: (pageId: string, errors: string[]) => void;
  enableStrictValidation?: boolean;
  showValidationSummary?: boolean;
  /** Page id to open on first render instead of the first page. Falls back to the first page if not found. */
  initialPageId?: string;
}

const CTA_BUTTON_CLASS =
  'flex items-center gap-2.5 px-8 py-3.5 text-sm font-semibold text-white bg-primary hover:bg-primary/90 rounded-full shadow-md hover:shadow-lg transition-all duration-200 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed';

const NAV_FOOTER_CLASS =
  'sticky bottom-0 left-0 right-0 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm border-t border-gray-100 dark:border-gray-800 mt-4 sm:mt-10 z-10';

const PROGRESS_CLASS = 'h-full bg-primary transition-all duration-500 ease-out rounded-full';

const themedProgressClass = (theme: ResolvedFormTheme) =>
  theme.hasPrimary ? cn(PROGRESS_CLASS, 'bg-[var(--df-primary)]') : PROGRESS_CLASS;

/** Input types where Enter means "I'm done with this answer" rather than toggling or picking. */
const ENTER_ADVANCES_INPUT_TYPES = new Set([
  'text', 'email', 'number', 'tel', 'url', 'search', 'password', 'date', 'time', 'datetime-local', 'month', 'week',
]);

/**
 * Whether Enter pressed on `target` should move to the next page. Only plain
 * single-line text boxes qualify: textareas keep newlines, and buttons,
 * checkboxes, radios and comboboxes (country pickers, autocompletes) keep
 * their own Enter behaviour.
 */
const enterAdvancesFrom = (target: EventTarget | null): target is HTMLInputElement => {
  if (!(target instanceof HTMLInputElement)) return false;
  if (!ENTER_ADVANCES_INPUT_TYPES.has(target.type)) return false;
  if (target.getAttribute('role') === 'combobox' || target.getAttribute('aria-expanded') === 'true') return false;
  return !target.closest('[cmdk-root], [role="listbox"], [role="dialog"]');
};

/**
 * Brings the top of `element` into view after a page change, inside whichever
 * container actually scrolls (each layout has its own pane). It only ever
 * scrolls up: a page that already starts on screen stays put, so layouts with
 * a hero above the questions don't jump.
 */
const revealTopOf = (element: HTMLElement) => {
  const GAP = 16;
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      const above = element.getBoundingClientRect().top - node.getBoundingClientRect().top;
      if (above < 0) node.scrollTop = Math.max(0, node.scrollTop + above - GAP);
      return;
    }
  }
  const above = element.getBoundingClientRect().top;
  if (above < 0) window.scrollTo({ top: Math.max(0, window.scrollY + above - GAP) });
};

/** Controls a respondent can tab to: skips disabled ones, roving-tabindex siblings and hidden mirror inputs. */
const FOCUSABLE_SELECTOR = ['input:not([type="hidden"])', 'textarea', 'select', 'button', '[tabindex]']
  .map((selector) => `${selector}:not([disabled]):not([tabindex="-1"]):not([aria-hidden="true"])`)
  .join(', ');

/** Moves focus to a field's first control and centres it, for the error summary's links. */
const focusField = (root: HTMLElement | null, fieldId: string) => {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(fieldId) : fieldId.replace(/["\\]/g, '\\$&');
  const container = root?.querySelector<HTMLElement>(`[data-field-id="${escaped}"]`);
  if (!container) return;
  container.scrollIntoView?.({ block: 'center' });
  container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
};

interface PageErrorItem {
  fieldId: string;
  label?: string;
  message: string;
}

/**
 * A page holding hidden fields but nothing the respondent can see (every other
 * field is hidden by logic, or there is none). It stays in the form, so its
 * hidden values are kept and submitted, but navigation steps over it rather
 * than showing a blank page. Pages without hidden fields are never affected.
 */
const showsNothingButHiddenFields = (page: FormPage, hiddenFieldIds: ReadonlySet<string>): boolean => {
  let hasHiddenField = false;
  for (const field of page.fields ?? []) {
    if (field.deleted || isLayoutField(field)) continue;
    if (field.type === FieldType.HIDDEN_FIELD) hasHiddenField = true;
    else if (!hiddenFieldIds.has(field.id)) return false;
  }
  return hasHiddenField;
};

export const PageRenderer: React.FC<PageRendererProps> = ({
  pages,
  className = '',
  showPageNavigation = true,
  layoutStyles,
  mode = RendererMode.PREVIEW,
  onPageSubmit,
  onFormComplete,
  onValidationError,
  enableStrictValidation = true,
  showValidationSummary = true,
  initialPageId,
}) => {
  const theme = useFormTheme();
  const store = useFormResponseStore();
  const {
    onFormSubmit,
    onResponseUpdate,
    formId,
    responseId,
    mode: contextMode,
    responseCopySettings,
    onResponseCopyConsentChange,
    onPageChange,
    hiddenFieldIds,
    hiddenPageIds,
    formSchema,
    submitError,
    onDismissSubmitError,
  } = useFormResponseContext();
  const rootRef = useRef<HTMLDivElement>(null);
  const pageLabelId = `${useId()}-page-label`;

  // Conditional logic: navigation, progress, and submit-vs-OK all operate on
  // the visible pages only (strategy doc §7). Computed before currentPageIndex's
  // initial state so an initialPageId can be resolved against the right list.
  const visiblePages = useMemo(() => {
    const shown = pages.filter(
      (page) => !hiddenPageIds.has(page.id) && !showsNothingButHiddenFields(page, hiddenFieldIds)
    );
    return shown.length === pages.length ? pages : shown;
  }, [pages, hiddenPageIds, hiddenFieldIds]);

  const [currentPageIndex, setCurrentPageIndex] = useState(() => {
    if (!initialPageId) return 0;
    const index = visiblePages.findIndex((page) => page.id === initialPageId);
    return index >= 0 ? index : 0;
  });
  const [pageValidationStates, setPageValidationStates] = useState<Record<string, boolean>>({});
  const [validationErrors, setValidationErrors] = useState<PageErrorItem[]>([]);
  const [pageAttemptCounts, setPageAttemptCounts] = useState<Record<string, number>>({});
  const [isNavigating, setIsNavigating] = useState(false);
  const navigationInFlight = useRef(false);
  const [sendResponseCopy, setSendResponseCopy] = useState(false);

  const handleResponseCopyConsentChange = useCallback((checked: boolean) => {
    setSendResponseCopy(checked);
    onResponseCopyConsentChange?.(checked);
  }, [onResponseCopyConsentChange]);

  const currentPageFormRef = useRef<{
    submit: () => void;
    validate: () => Promise<boolean>;
    getValidationState: () => FormValidationState;
    showAllValidationErrors: () => Promise<void>;
  }>(null);

  // currentPageIndex indexes into visiblePages; currentPageIdRef remembers
  // which page the user is actually on so the index can be reconciled when
  // visibility changes shift the list.
  const currentPage = visiblePages[currentPageIndex];
  const currentPageIdRef = useRef<string | undefined>(undefined);
  if (currentPageIdRef.current === undefined) {
    currentPageIdRef.current = currentPage?.id;
  }

  const navigateToIndex = useCallback((index: number) => {
    currentPageIdRef.current = visiblePages[index]?.id;
    setCurrentPageIndex(index);
  }, [visiblePages]);

  // Reconcile the numeric index when visibility changes move or hide the
  // page the user is on: follow the page if it just shifted position, and
  // clamp to the nearest previous visible page (never strand the user) when
  // an answer hid the current page itself.
  useEffect(() => {
    if (visiblePages.length === 0) return;
    const intendedId = currentPageIdRef.current;
    const intendedIndex = intendedId
      ? visiblePages.findIndex((page) => page.id === intendedId)
      : -1;
    if (intendedIndex >= 0) {
      if (intendedIndex !== currentPageIndex) setCurrentPageIndex(intendedIndex);
      return;
    }
    const originalIndex = pages.findIndex((page) => page.id === intendedId);
    let target = 0;
    for (let i = visiblePages.length - 1; i >= 0; i--) {
      const visibleOriginalIndex = pages.findIndex((page) => page.id === visiblePages[i].id);
      if (visibleOriginalIndex <= originalIndex) {
        target = i;
        break;
      }
    }
    currentPageIdRef.current = visiblePages[target]?.id;
    if (target !== currentPageIndex) setCurrentPageIndex(target);
  }, [visiblePages, currentPageIndex, pages]);

  const currentPageId = currentPage?.id;
  useEffect(() => {
    if (currentPageId) onPageChange?.(currentPageId);
  }, [currentPageId, onPageChange]);

  // A new page starts at its top with focus on it (so screen readers announce
  // it). Never on the first render: opening the form must not steal focus.
  const shownPageIdRef = useRef(currentPageId);
  useEffect(() => {
    if (shownPageIdRef.current === currentPageId) return;
    shownPageIdRef.current = currentPageId;
    const root = rootRef.current;
    if (!showPageNavigation || !root) return;
    revealTopOf(root);
    root.focus({ preventScroll: true });
  }, [currentPageId, showPageNavigation]);

  const navigationState: FormNavigationState = useMemo(() => {
    const isFirstPage = currentPageIndex === 0;
    const isLastPage = currentPageIndex >= visiblePages.length - 1;
    const currentPageValid = pageValidationStates[currentPage?.id] ?? false;
    const currentPageAttempts = pageAttemptCounts[currentPage?.id] ?? 0;
    const isFirstAttempt = currentPageAttempts === 0;
    const showLenientValidation = isFirstAttempt && !currentPageValid;

    return {
      canGoNext: true,
      canGoPrevious: !isFirstPage,
      isFirstPage,
      isLastPage,
      currentPageValid,
      isFirstAttempt,
      showLenientValidation,
    };
  }, [currentPageIndex, visiblePages.length, pageValidationStates, currentPage?.id, enableStrictValidation, pageAttemptCounts]);

  const handleValidationChange = useCallback((pageId: string, isValid: boolean) => {
    setPageValidationStates(prev => ({ ...prev, [pageId]: isValid }));
  }, []);

  const currentPageValidationHandler = useCallback((isValid: boolean) => {
    if (currentPage) handleValidationChange(currentPage.id, isValid);
  }, [currentPage?.id, handleValidationChange]);

  const handlePageSubmit = useCallback((pageId: string, data: Record<string, any>) => {
    if (onPageSubmit) onPageSubmit(pageId, data);
  }, [onPageSubmit]);

  const handleFormComplete = useCallback(async () => {
    // Submit-time enforcement gate (strategy doc §5): run a final visibility
    // pass over the complete answer set and strip hidden fields' values (and
    // whole hidden pages) before anything downstream — file upload, "send me
    // a copy" recipient lookup, GraphQL submit, response-edit tracking —
    // sees the data. EDIT mode flows through this same choke point.
    const allData = store.getAllResponses();
    const finalVisibility = evaluateConditions(formSchema?.conditions, allData, { pages });
    const strippedData = stripHiddenResponses(allData, finalVisibility);
    // URL and address answers are stored normalized, whichever callback receives them
    const { byPage: normalizedData, flat: formattedData } = normalizeUrlAnswers(pages, strippedData);

    if (contextMode === RendererMode.EDIT && onResponseUpdate && responseId) {
      await onResponseUpdate(responseId, formattedData);
    } else if (onFormSubmit && formId) {
      await onFormSubmit(formId, formattedData);
    } else if (onFormComplete) {
      await onFormComplete(normalizedData);
    }
  }, [store, formSchema, pages, contextMode, onResponseUpdate, responseId, onFormSubmit, formId, onFormComplete]);

  const goToNextPage = useCallback(async () => {
    if (navigationInFlight.current) return;
    navigationInFlight.current = true;
    setIsNavigating(true);
    try {
      setValidationErrors([]);
      if (!currentPage) {
        // Conditions can hide every page, but submission still needs the same lock.
        await handleFormComplete();
        return;
      }

      const currentPageAttempts = pageAttemptCounts[currentPage.id] ?? 0;
      setPageAttemptCounts(prev => ({ ...prev, [currentPage.id]: currentPageAttempts + 1 }));

      if (currentPageFormRef.current) {
        const isValid = await currentPageFormRef.current.validate();

        if (!isValid) {
          if (currentPageFormRef.current?.showAllValidationErrors) {
            await currentPageFormRef.current.showAllValidationErrors();
          }

          // Read the handle again after the awaits: its validation state is from the latest
          // render. If the page unmounted meanwhile (form closed mid-check), there is nothing to show.
          const pageForm = currentPageFormRef.current;
          if (!pageForm) return;
          const validationState = pageForm.getValidationState();
          const fieldOrder = currentPage.fields.map((field) => field.id);
          const errorItems: PageErrorItem[] = Object.entries(validationState.errors)
            .map(([fieldId, error]) => ({
              fieldId,
              label: (currentPage.fields.find((field) => field.id === fieldId) as { label?: string } | undefined)?.label,
              message:
                error && typeof error === 'object' && 'message' in error && error.message
                  ? String(error.message)
                  // Composite answers (e.g. an address) report errors per part, without a message of their own
                  : 'Please check this answer',
            }))
            .sort((a, b) => fieldOrder.indexOf(a.fieldId) - fieldOrder.indexOf(b.fieldId));
          setValidationErrors(errorItems);
          // Take the respondent straight to the first thing to fix
          if (errorItems[0]) focusField(rootRef.current, errorItems[0].fieldId);

          if (onValidationError) onValidationError(currentPage.id, errorItems.map((item) => item.message));
          return;
        }
      }

      if (currentPageFormRef.current) currentPageFormRef.current.submit();

      const newIndex = currentPageIndex + 1;
      if (newIndex < visiblePages.length) {
        navigateToIndex(newIndex);
      } else {
        await handleFormComplete();
      }
    } catch (error) {
      console.error('Navigation error:', error);
      setValidationErrors([
        { fieldId: '', message: error instanceof Error ? error.message : 'An error occurred during validation' },
      ]);
    } finally {
      navigationInFlight.current = false;
      setIsNavigating(false);
    }
  }, [currentPage, currentPageIndex, visiblePages.length, navigateToIndex, onValidationError, handleFormComplete, pageAttemptCounts]);

  const goToPrevPage = useCallback(async () => {
    if (navigationInFlight.current || !currentPage || currentPageIndex <= 0) return;
    if (currentPageFormRef.current) currentPageFormRef.current.submit();
    navigateToIndex(currentPageIndex - 1);
    setValidationErrors([]);
  }, [currentPage, currentPageIndex, navigateToIndex]);

  if (pages.length === 0) {
    return (
      <div className={`text-center py-12 ${className}`}>
        <p className="text-gray-500 dark:text-gray-400">
          No pages created yet. Add pages and fields to see them here.
        </p>
      </div>
    );
  }

  // Enter in a single-line answer moves on, as the footer's "press Enter" hint promises.
  // Cancelling it also stops the browser's implicit submit of the page's <form>.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!showPageNavigation || event.key !== 'Enter' || event.defaultPrevented) return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (!enterAdvancesFrom(event.target)) return;
    event.preventDefault();
    // Blur first so the field commits what was typed (a phone number commits on blur) before validation
    event.target.blur();
    void goToNextPage();
  };

  // Empty unless a custom surface colour is set, so unbranded forms keep their class string
  const mutedClass = mutedTextTokenClass(theme);
  const showsPageTitle = showPageNavigation && currentPage?.showPageName !== false && !!currentPage?.title;

  const progressPercent = visiblePages.length > 0
    ? Math.round(((currentPageIndex + 1) / visiblePages.length) * 100)
    : 0;

  return (
    <div
      ref={rootRef}
      // A named group, so the focus it receives on a page change announces "Page 2 of 4: <title>"
      role="group"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      aria-labelledby={visiblePages.length > 1 ? pageLabelId : undefined}
      className={`flex flex-col min-h-full outline-none ${mutedClass ? `${mutedClass} ` : ''}${className}`}
      data-testid="viewer-page"
      data-page-index={currentPageIndex}
    >
      {/* The group's spoken name; hidden, since the counter and title below already show it */}
      {visiblePages.length > 1 && (
        <span id={pageLabelId} hidden>
          {`Page ${currentPageIndex + 1} of ${visiblePages.length}`}
          {showsPageTitle && currentPage && (
            <>
              {': '}
              <RecallText text={currentPage.title} location={{ kind: 'page', pageId: currentPage.id }} />
            </>
          )}
        </span>
      )}

      {/* Progress bar + page counter */}
      {showPageNavigation && visiblePages.length > 1 && (
        <div className="flex items-center gap-3 mb-4 sm:mb-8">
          <div className="flex-1 h-0.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
            <div
              className={themedProgressClass(theme)}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <span
            data-df-muted=""
            className="text-xs text-gray-500 dark:text-gray-400 tabular-nums flex-shrink-0"
            data-testid="viewer-page-indicator"
          >
            Page {currentPageIndex + 1} of {visiblePages.length}
          </span>
        </div>
      )}

      {/* Page title */}
      {showsPageTitle && (
        <div className="mb-4 sm:mb-8">
          {/* h2: the layout's intro or form title is the h1 */}
          <h2
            className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight"
            data-testid="viewer-page-title"
          >
            <RecallText
              text={currentPage?.title}
              location={currentPage ? { kind: 'page', pageId: currentPage.id } : undefined}
            />
          </h2>
        </div>
      )}

      {/* Validation error summary */}
      {showPageNavigation && showValidationSummary && validationErrors.length > 0 && (
        <div
          className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4 mb-8"
          data-testid="validation-error-summary"
          role="alert"
        >
          <div className="flex items-start gap-3">
            <svg className="h-5 w-5 text-red-400 dark:text-red-500 flex-shrink-0 mt-0.5" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                clipRule="evenodd"
              />
            </svg>
            <div>
              <h2 className="text-sm font-semibold text-red-800 dark:text-red-400">
                Please fix the following errors to continue
              </h2>
              <ul className="mt-1.5 text-sm text-red-700 dark:text-red-300 list-disc list-inside space-y-0.5">
                {validationErrors.map((error, index) => (
                  <li key={`${error.fieldId}-${index}`}>
                    {error.fieldId && error.label ? (
                      <>
                        <button
                          type="button"
                          data-testid="validation-error-link"
                          onClick={() => focusField(rootRef.current, error.fieldId)}
                          className="font-medium underline underline-offset-2 hover:text-red-900 dark:hover:text-red-200 text-left"
                        >
                          <RecallText text={error.label} location={{ kind: 'field', fieldId: error.fieldId }} />
                        </button>
                        {': '}
                        {error.message}
                      </>
                    ) : (
                      error.message
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Current page form */}
      <div className="flex-1">
        {currentPage && (
          <SinglePageForm
            key={currentPage.id}
            page={currentPage}
            layoutStyles={layoutStyles}
            mode={mode}
            onSubmit={handlePageSubmit}
            showSubmitButton={false}
            formRef={currentPageFormRef}
            onValidationChange={currentPageValidationHandler}
            enableRealtimeValidation={true}
          />
        )}
      </div>

      {/* "Send me a copy of my responses" — only on the last page, only when the
          form owner set responseCopy mode to respondentChoice. 'always' mode
          sends automatically with no UI, matching Google Forms' receipts behavior. */}
      {navigationState.isLastPage &&
        contextMode !== RendererMode.EDIT &&
        responseCopySettings?.enabled &&
        responseCopySettings.mode === 'respondentChoice' && (
          <div className="flex items-start space-x-2 mt-4 sm:mt-6">
            <Checkbox
              id="send-response-copy"
              data-testid="send-response-copy-checkbox"
              checked={sendResponseCopy}
              onCheckedChange={(checked) => handleResponseCopyConsentChange(Boolean(checked))}
            />
            <label
              htmlFor="send-response-copy"
              className="text-sm text-gray-600 dark:text-gray-400 cursor-pointer"
            >
              Send me a copy of my responses
            </label>
          </div>
        )}

      {/* Submit failures sit right above the button that was just pressed */}
      {submitError && (
        <div
          className="mt-4 sm:mt-6 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/20"
          role="alert"
          data-testid="viewer-submit-error"
        >
          <svg className="h-5 w-5 flex-shrink-0 text-red-500" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
              clipRule="evenodd"
            />
          </svg>
          <p className="flex-1 text-sm text-red-800 dark:text-red-300">{submitError}</p>
          {onDismissSubmitError && (
            <button
              type="button"
              onClick={onDismissSubmitError}
              aria-label="Dismiss"
              className="flex-shrink-0 text-red-500 hover:text-red-700 dark:hover:text-red-300"
            >
              <svg className="h-4 w-4" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          )}
        </div>
      )}

      {/* Typeform-style navigation footer */}
      {showPageNavigation && (
        <div className={themedSurfaceClass(NAV_FOOTER_CLASS, theme)}>
          <div className="max-w-4xl mx-auto px-4 py-4">
            <div className="flex items-center justify-between">
              {/* Ghost previous button */}
              <button
                data-testid="viewer-prev-button"
                onClick={goToPrevPage}
                disabled={isNavigating || !navigationState.canGoPrevious}
                data-df-muted=""
                className="flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 transition-colors disabled:opacity-0 disabled:pointer-events-none"
              >
                <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                Prev
              </button>

              {/* Pill next / submit button + Enter hint */}
              <div className="flex flex-col items-end gap-1">
                {navigationState.isLastPage ? (
                  <button
                    data-testid="viewer-submit-button"
                    onClick={goToNextPage}
                    disabled={isNavigating}
                    aria-busy={isNavigating}
                    className={themedButtonClass(CTA_BUTTON_CLASS, theme)}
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
                    onClick={goToNextPage}
                    disabled={isNavigating}
                    className={themedButtonClass(CTA_BUTTON_CLASS, theme)}
                  >
                    OK
                    <svg className="w-4 h-4" aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                )}
                <span data-df-muted="" className="hidden sm:inline text-xs text-gray-500 dark:text-gray-400 mr-1" aria-hidden="true">press Enter ↵</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
