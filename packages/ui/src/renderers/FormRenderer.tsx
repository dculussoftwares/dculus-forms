import React, { useEffect, useMemo, useCallback, useState } from 'react';
import type { FormSchema, FormLayout, RespondentGradeView } from '@dculus/types';
import { LayoutRenderer } from './LayoutRenderer';
import type { LayoutScreen } from '../types';
import type { QuizResultScreenLabels } from './QuizResultScreen';
import { RendererMode } from '@dculus/utils';
import { useFormResponseStore, useFormResponseUtils } from '../stores/useFormResponseStore';
import { useConditionalVisibility } from '../hooks/useConditionalVisibility';
import {
  FormResponseContext,
  type FormResponseContextValue,
  type ResponseCopySettings,
} from './FormResponseContext';

// Re-exported for existing importers; the definitions live in
// FormResponseContext.ts to avoid circular imports through the renderer chain
export {
  FormResponseContext,
  useFormResponseContext,
  type FormResponseContextValue,
  type ResponseCopySettings,
} from './FormResponseContext';

export interface FormRendererProps {
  formSchema?: FormSchema;
  cdnEndpoint?: string;
  className?: string;
  mode: RendererMode;
  onResponseChange?: (responses: Record<string, any>) => void;
  /** Return the submission promise to keep navigation locked and Submit busy until it settles. */
  onFormSubmit?: (formId: string, responses: Record<string, any>) => void | Promise<void>;
  /** Async updates share the same navigation lock and busy indicator as submissions. */
  onResponseUpdate?: (responseId: string, responses: Record<string, any>) => void | Promise<void>;
  onLayoutChange?: (updates: Partial<FormLayout>) => void;
  formId?: string;
  existingResponseData?: Record<string, any>;
  responseId?: string;
  /** "Send me a copy of my responses" — only relevant to the public form-viewer. */
  responseCopySettings?: ResponseCopySettings;
  onResponseCopyConsentChange?: (consent: boolean) => void;
  /** Page id to open on first render instead of the first page. Falls back to the first page if not found. */
  initialPageId?: string;
  /** Fires with the visible page's id on first render and on every navigation (e.g. to save a resume point). */
  onPageChange?: (pageId: string) => void;
  /** Forces which screen the layout shows (intro/pages/thankYou), overriding its own toggle state. */
  screenOverride?: LayoutScreen;
  /** Resolved (mention-substituted) thank-you message. Falls back to `formSchema.layout.thankYouContent` when absent. */
  thankYouMessage?: string;
  /** Present only after a real submission — renders the "Submit another response" action on the thank-you screen. */
  onSubmitAnother?: () => void;
  /** e.g. "We've sent a copy of your responses to you@example.com." shown under the thank-you message. */
  responseCopyNotice?: string;
  /**
   * Present only when the server graded this submission synchronously
   * (epic #289, D3) — renders `QuizResultScreen` in the existing thank-you
   * screen slot. Absent for every non-quiz form/response.
   */
  gradeResult?: RespondentGradeView;
  /** Override the default English `QuizResultScreen` copy (e.g. a translated app). */
  quizResultLabels?: Partial<QuizResultScreenLabels>;
  /**
   * Native Quiz (epic #289, Story 16/#320, D9) — present only when this is an
   * identity-gated quiz submission with a deferred grade release
   * ('afterReview'/'scheduled'), so the respondent has somewhere to come back
   * to. Absent for every other case, leaving existing thank-you screens
   * byte-for-byte unaffected.
   */
  resultLink?: {
    href: string;
    label: string;
    description?: string;
    copyLabel?: string;
    copiedLabel?: string;
    openLabel?: string;
  };
  /**
   * Form Embed v1 — switches every layout to its content-height shell so the
   * host page can size the iframe from the content. Set only by
   * `/embed/:shortUrl`; undefined everywhere else.
   */
  embedded?: boolean;
  /** Message for a failed submit; the pages screen shows it right above its Submit button. */
  submitError?: string;
  onDismissSubmitError?: () => void;
}

export const FormRenderer: React.FC<FormRendererProps> = ({
  formSchema,
  cdnEndpoint,
  className = '',
  mode,
  onResponseChange,
  onFormSubmit,
  onResponseUpdate,
  onLayoutChange,
  formId,
  existingResponseData,
  responseId,
  responseCopySettings,
  onResponseCopyConsentChange,
  initialPageId,
  onPageChange,
  screenOverride,
  thankYouMessage,
  onSubmitAnother,
  responseCopyNotice,
  gradeResult,
  quizResultLabels,
  resultLink,
  embedded,
  submitError,
  onDismissSubmitError,
}) => {
  const { getFormattedResponses } = useFormResponseUtils();
  const store = useFormResponseStore();
  const [initializationKey, setInitializationKey] = useState<string>('');
  const { hiddenFieldIds, hiddenPageIds, getHiddenFieldIds, requiredOverrides, getRequiredOverrides } =
    useConditionalVisibility(formSchema);

  // Initialize form with existing response data when in EDIT mode - SYNCHRONOUSLY
  useMemo(() => {
    // Only initialize in EDIT mode with valid data
    if (mode !== RendererMode.EDIT || !existingResponseData || Object.keys(existingResponseData).length === 0) {
      return false;
    }

    // Create a unique key for this initialization to prevent re-running
    const currentKey = `${mode}-${JSON.stringify(existingResponseData)}-${formSchema?.pages?.length || 0}`;

    if (currentKey !== initializationKey) {
      if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log('FormRenderer - Synchronously initializing with existing data:', existingResponseData);

      // Clear existing responses first
      store.clearAllResponses();

      if (formSchema?.pages) {
        // Create a mapping of fieldId to pageId
        const fieldToPageMap: Record<string, string> = {};
        formSchema.pages.forEach((page: any) => {
          page.fields?.forEach((field: any) => {
            if (field.id) {
              fieldToPageMap[field.id] = page.id;
            }
          });
        });

        if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log('FormRenderer - Field to page mapping:', fieldToPageMap);
        if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log('FormRenderer - Existing response data fields:', Object.keys(existingResponseData));

        // Build page responses object
        const pageResponses: Record<string, Record<string, any>> = {};

        Object.entries(existingResponseData).forEach(([fieldId, value]) => {
          // Prevent prototype pollution by checking fieldId is not a prototype property
          if (fieldId === '__proto__' || fieldId === 'constructor' || fieldId === 'prototype') {
            console.warn('FormRenderer - Skipping potentially dangerous field ID:', fieldId);
            return;
          }
          const pageId = fieldToPageMap[fieldId] || formSchema.pages[0]?.id || 'default';
          // Also check pageId for prototype pollution
          if (pageId === '__proto__' || pageId === 'constructor' || pageId === 'prototype') {
            console.warn('FormRenderer - Skipping potentially dangerous page ID:', pageId);
            return;
          }
          if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log(`FormRenderer - Mapping field ${fieldId} to page ${pageId}`);
          if (!Object.prototype.hasOwnProperty.call(pageResponses, pageId)) {
            pageResponses[pageId] = {};
          }
          pageResponses[pageId][fieldId] = value;
        });

        if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log('FormRenderer - Final page responses:', pageResponses);

        // Set all page responses SYNCHRONOUSLY before render
        Object.entries(pageResponses).forEach(([pageId, responses]) => {
          if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log(`FormRenderer - Setting page ${pageId} responses:`, responses);
          store.setPageResponses(pageId, responses);
        });
      } else {
        // Fallback: put all fields in a default page
        store.setPageResponses('default', existingResponseData);
      }

      if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'development') console.log('FormRenderer - Synchronous initialization completed');

      // Update the key to prevent re-running
      setInitializationKey(currentKey);
      return true;
    }

    return initializationKey === currentKey;
  }, [mode, existingResponseData, formSchema, store, initializationKey]);

  // Memoize callback to prevent unnecessary re-subscriptions
  const handleResponseChange = useCallback(() => {
    if (onResponseChange) {
      onResponseChange(getFormattedResponses());
    }
  }, [onResponseChange, getFormattedResponses]);

  // Optional: Notify parent component when responses change
  useEffect(() => {
    if (onResponseChange) {
      const unsubscribe = useFormResponseStore.subscribe(handleResponseChange);
      return () => unsubscribe();
    }
  }, [onResponseChange, handleResponseChange]);

  // Memoize context value to prevent unnecessary re-renders
  const contextValue: FormResponseContextValue = useMemo(() => ({
    formSchema,
    mode,
    onFormSubmit,
    onResponseUpdate,
    formId,
    responseId,
    responseCopySettings,
    onResponseCopyConsentChange,
    onPageChange,
    hiddenFieldIds,
    hiddenPageIds,
    getHiddenFieldIds,
    requiredOverrides,
    getRequiredOverrides,
    submitError,
    onDismissSubmitError,
  }), [formSchema, mode, onFormSubmit, onResponseUpdate, formId, responseId, responseCopySettings, onResponseCopyConsentChange, onPageChange, hiddenFieldIds, hiddenPageIds, getHiddenFieldIds, requiredOverrides, getRequiredOverrides, submitError, onDismissSubmitError]);

  return (
    <FormResponseContext.Provider value={contextValue}>
      <LayoutRenderer
        layoutCode={formSchema?.layout.code ?? 'L9'}
        layout={formSchema?.layout}
        pages={formSchema?.pages ?? []}
        className={className}
        cdnEndpoint={cdnEndpoint}
        mode={mode}
        onLayoutChange={onLayoutChange}
        initialPageId={initialPageId}
        screenOverride={screenOverride}
        thankYouMessage={thankYouMessage}
        onSubmitAnother={onSubmitAnother}
        responseCopyNotice={responseCopyNotice}
        gradeResult={gradeResult}
        quizResultLabels={quizResultLabels}
        resultLink={resultLink}
        embedded={embedded}
      />
    </FormResponseContext.Provider>
  );
};
