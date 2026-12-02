import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { FieldType, FormPage, evaluateConditions, isLayoutField, normalizeUrlValue, stripHiddenResponses } from '@dculus/types';
import { RendererMode, cn } from '@dculus/utils';
import { SinglePageForm, LayoutStyles } from './SinglePageForm';
import { useFormResponseStore } from '../stores/useFormResponseStore';
import { FormValidationState, FormNavigationState } from '../types/validation';
import { useFormResponseContext } from './FormResponseContext';
import { RecallText } from '../hooks/useRecall';
import { Checkbox } from '../checkbox';
import { Loader2 } from 'lucide-react';
import {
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
  } = useFormResponseContext();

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
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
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
    // A URL answer is stored as a complete web address; complete one a respondent left
    // without a scheme (Enter can submit before the input's blur normalized it).
    const urlFieldIds = new Set<string>();
    for (const page of pages) {
      for (const field of page.fields) {
        if (field.type === FieldType.URL_FIELD) urlFieldIds.add(field.id);
      }
    }
    const formattedData: Record<string, any> = {};
    Object.values(strippedData).forEach((pageResponses) => {
      Object.entries(pageResponses).forEach(([fieldId, value]) => {
        const normalizedUrl = urlFieldIds.has(fieldId) ? normalizeUrlValue(value) : null;
        formattedData[fieldId] = normalizedUrl !== null ? normalizedUrl : value;
      });
    });

    if (contextMode === RendererMode.EDIT && onResponseUpdate && responseId) {
      await onResponseUpdate(responseId, formattedData);
    } else if (onFormSubmit && formId) {
      await onFormSubmit(formId, formattedData);
    } else if (onFormComplete) {
      await onFormComplete(strippedData);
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
          if (currentPageFormRef.current.showAllValidationErrors) {
            await currentPageFormRef.current.showAllValidationErrors();
          }

          const validationState = currentPageFormRef.current.getValidationState();
          const errorMessages = Object.values(validationState.errors)
            .map(error => {
              if (error && typeof error === 'object' && 'message' in error) return error.message as string;
              return 'Unknown error';
            })
            .filter(Boolean);
          setValidationErrors(errorMessages);

          if (onValidationError) onValidationError(currentPage.id, errorMessages);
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
      setValidationErrors([error instanceof Error ? error.message : 'An error occurred during validation']);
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

  const progressPercent = visiblePages.length > 0
    ? Math.round(((currentPageIndex + 1) / visiblePages.length) * 100)
    : 0;

  return (
    <div
      className={`flex flex-col min-h-full ${className}`}
      data-testid="viewer-page"
      data-page-index={currentPageIndex}
    >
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
            className="text-xs text-gray-400 dark:text-gray-500 tabular-nums flex-shrink-0"
            data-testid="viewer-page-indicator"
          >
            Page {currentPageIndex + 1} of {visiblePages.length}
          </span>
        </div>
      )}

      {/* Page title */}
      {showPageNavigation && currentPage?.showPageName !== false && currentPage?.title && (
        <div className="mb-4 sm:mb-8">
          <h3
            className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight"
            data-testid="viewer-page-title"
          >
            <RecallText
              text={currentPage?.title}
              location={currentPage ? { kind: 'page', pageId: currentPage.id } : undefined}
            />
          </h3>
        </div>
      )}

      {/* Validation error summary */}
      {showPageNavigation && showValidationSummary && validationErrors.length > 0 && (
        <div
          className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4 mb-8"
          data-testid="validation-error-summary"
        >
          <div className="flex items-start gap-3">
            <svg className="h-5 w-5 text-red-400 dark:text-red-500 flex-shrink-0 mt-0.5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                clipRule="evenodd"
              />
            </svg>
            <div>
              <h3 className="text-sm font-semibold text-red-800 dark:text-red-400">
                Please fix the following errors to continue
              </h3>
              <ul className="mt-1.5 text-sm text-red-700 dark:text-red-300 list-disc list-inside space-y-0.5">
                {validationErrors.map((error, index) => (
                  <li key={index}>{error}</li>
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
                className="flex items-center gap-1.5 text-sm font-medium text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 transition-colors disabled:opacity-0 disabled:pointer-events-none"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                )}
                <span className="hidden sm:inline text-xs text-gray-400 mr-1">press Enter ↵</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
