import React, { useState, useRef, useCallback, useEffect, useId, useMemo } from 'react';
import { FormPage, PageModeType, resolvePageMode, isPageNameShown } from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { SinglePageForm, LayoutStyles } from './SinglePageForm';
import { useFormFlow } from '../hooks/useFormFlow';
import { useFormCompletion } from '../hooks/useFormCompletion';
import { FormValidationState, FormNavigationState } from '../types/validation';
import { useFormResponseContext } from './FormResponseContext';
import { RecallText } from '../hooks/useRecall';
import { Loader2 } from 'lucide-react';
import {
  CTA_BUTTON_CLASS,
  NAV_FOOTER_CLASS,
  themedProgressClass,
  enterAdvancesFrom,
  focusField,
  revealTopOf,
  SendCopyCheckbox,
  SubmitErrorAlert,
} from './navigationShared';
import { CardRenderer } from './cards/CardRenderer';
import {
  mutedTextTokenClass,
  themedButtonClass,
  themedSurfaceClass,
  useFormTheme,
} from '../layouts/shared/tokens';

export type { LayoutStyles } from './SinglePageForm';

export interface PageRendererProps {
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

interface PageErrorItem {
  fieldId: string;
  label?: string;
  message: string;
}

const ClassicPageRenderer: React.FC<PageRendererProps> = ({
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
  const {
    mode: contextMode,
    responseCopySettings,
    onResponseCopyConsentChange,
    onPageChange,
    hiddenFieldIds,
    hiddenPageIds,
    submitError,
    onDismissSubmitError,
  } = useFormResponseContext();
  const rootRef = useRef<HTMLDivElement>(null);
  const pageLabelId = `${useId()}-page-label`;

  // Conditional logic: navigation, progress, and submit-vs-OK all operate on
  // the visible pages only (strategy doc §7). The shared flow core keeps the
  // respondent on the same page by id when logic shifts or hides pages.
  const flow = useFormFlow({
    pages,
    mode: 'multipage',
    hiddenFieldIds,
    hiddenPageIds,
    initialKey: initialPageId,
  });
  const { steps: visibleSteps, index: currentPageIndex, goTo: navigateToIndex } = flow;
  const pageById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);

  const [pageValidationStates, setPageValidationStates] = useState<Record<string, boolean>>({});
  const [validationErrors, setValidationErrors] = useState<PageErrorItem[]>([]);
  // A field that logic hides can no longer be fixed, so its error leaves the banner too
  useEffect(() => {
    if (hiddenFieldIds.size === 0) return;
    setValidationErrors((prev) =>
      prev.some((error) => hiddenFieldIds.has(error.fieldId))
        ? prev.filter((error) => !hiddenFieldIds.has(error.fieldId))
        : prev
    );
  }, [hiddenFieldIds]);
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

  const currentPage = flow.currentStep ? pageById.get(flow.currentStep.pageId) : undefined;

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
    const isLastPage = currentPageIndex >= visibleSteps.length - 1;
    const currentPageValid = pageValidationStates[currentPage?.id ?? ''] ?? false;
    const currentPageAttempts = pageAttemptCounts[currentPage?.id ?? ''] ?? 0;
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
  }, [currentPageIndex, visibleSteps.length, pageValidationStates, currentPage?.id, enableStrictValidation, pageAttemptCounts]);

  const handleValidationChange = useCallback((pageId: string, isValid: boolean) => {
    setPageValidationStates(prev => ({ ...prev, [pageId]: isValid }));
  }, []);

  const currentPageValidationHandler = useCallback((isValid: boolean) => {
    if (currentPage) handleValidationChange(currentPage.id, isValid);
  }, [currentPage?.id, handleValidationChange]);

  const handlePageSubmit = useCallback((pageId: string, data: Record<string, any>) => {
    if (onPageSubmit) onPageSubmit(pageId, data);
  }, [onPageSubmit]);

  const handleFormComplete = useFormCompletion(pages, onFormComplete);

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
      if (newIndex < visibleSteps.length) {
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
  }, [currentPage, currentPageIndex, visibleSteps.length, navigateToIndex, onValidationError, handleFormComplete, pageAttemptCounts]);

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
  const showsPageTitle = showPageNavigation && !!currentPage?.title && isPageNameShown(currentPage);

  const progressPercent = visibleSteps.length > 0
    ? Math.round(((currentPageIndex + 1) / visibleSteps.length) * 100)
    : 0;

  return (
    <div
      ref={rootRef}
      // A named group, so the focus it receives on a page change announces "Page 2 of 4: <title>"
      role="group"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      aria-labelledby={visibleSteps.length > 1 ? pageLabelId : undefined}
      className={`flex flex-col min-h-full outline-none ${mutedClass ? `${mutedClass} ` : ''}${className}`}
      data-testid="viewer-page"
      data-page-index={currentPageIndex}
    >
      {/* The group's spoken name; hidden, since the counter and title below already show it */}
      {visibleSteps.length > 1 && (
        <span id={pageLabelId} hidden>
          {`Page ${currentPageIndex + 1} of ${visibleSteps.length}`}
          {showsPageTitle && currentPage && (
            <>
              {': '}
              <RecallText text={currentPage.title} location={{ kind: 'page', pageId: currentPage.id }} />
            </>
          )}
        </span>
      )}

      {/* Progress bar + page counter */}
      {showPageNavigation && visibleSteps.length > 1 && (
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
            Page {currentPageIndex + 1} of {visibleSteps.length}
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
          <SendCopyCheckbox checked={sendResponseCopy} onChange={handleResponseCopyConsentChange} />
        )}

      {/* Submit failures sit right above the button that was just pressed */}
      {submitError && <SubmitErrorAlert message={submitError} onDismiss={onDismissSubmitError} />}

      {/* Typeform-style navigation footer */}
      {showPageNavigation && (
        <div className={themedSurfaceClass(NAV_FOOTER_CLASS, theme)}>
          <div className="max-w-4xl mx-auto px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              {/* Ghost previous button */}
              <button
                data-testid="viewer-prev-button"
                onClick={goToPrevPage}
                disabled={isNavigating || !navigationState.canGoPrevious}
                data-df-muted=""
                className="flex min-h-11 min-w-11 items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300 transition-colors disabled:opacity-0 disabled:pointer-events-none"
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
                    Next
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

/**
 * Picks the presentation: one question per screen when the form's layout asks
 * for it, otherwise the classic one-page-per-screen flow. Builder editing
 * (EDIT mode) and renderers without navigation always stay classic.
 */
export const PageRenderer: React.FC<PageRendererProps> = (props) => {
  const { formSchema, mode: contextMode } = useFormResponseContext();
  const cards =
    resolvePageMode(formSchema?.layout) === PageModeType.CARDS &&
    contextMode !== RendererMode.EDIT &&
    props.showPageNavigation !== false;
  return cards ? <CardRenderer {...props} /> : <ClassicPageRenderer {...props} />;
};
