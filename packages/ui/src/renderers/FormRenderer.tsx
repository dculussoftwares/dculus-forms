import React, { useEffect, useLayoutEffect, useMemo, useCallback, useState } from 'react';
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

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Splits flat `{ fieldId: answer }` data into `{ pageId: { fieldId: answer } }`. */
export function groupAnswersByPage(
  formSchema: FormSchema | undefined,
  data: Record<string, unknown>
): Record<string, Record<string, unknown>> {
  const pageOfField = new Map<string, string>();
  for (const page of formSchema?.pages ?? []) {
    for (const field of page.fields ?? []) {
      if (field.id) pageOfField.set(field.id, page.id);
    }
  }
  const fallbackPageId = formSchema?.pages?.[0]?.id ?? 'default';
  // Built in Maps and turned into objects with fromEntries, which defines own
  // properties: no assignment can ever reach Object.prototype.
  const pages = new Map<string, Map<string, unknown>>();
  for (const [fieldId, value] of Object.entries(data)) {
    const pageId = pageOfField.get(fieldId) ?? fallbackPageId;
    if (UNSAFE_KEYS.has(fieldId) || UNSAFE_KEYS.has(pageId)) continue;
    let answers = pages.get(pageId);
    if (!answers) pages.set(pageId, (answers = new Map()));
    answers.set(fieldId, value);
  }
  return Object.fromEntries([...pages].map(([pageId, answers]) => [pageId, Object.fromEntries(answers)]));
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
  const { hiddenFieldIds, hiddenPageIds, getHiddenFieldIds, requiredOverrides, getRequiredOverrides } =
    useConditionalVisibility(formSchema);

  // EDIT mode loads the existing answers into the store. Each page's form reads its
  // defaults from the store once, on mount, so the pages render only after the load.
  // The load runs in a layout effect (not during render): writing to a shared store
  // while rendering breaks under StrictMode and concurrent rendering.
  const editDataKey = useMemo(() => {
    if (mode !== RendererMode.EDIT || !existingResponseData || Object.keys(existingResponseData).length === 0) {
      return null;
    }
    return `${JSON.stringify(existingResponseData)}-${formSchema?.pages?.length || 0}`;
  }, [mode, existingResponseData, formSchema?.pages?.length]);
  const [loadedEditDataKey, setLoadedEditDataKey] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (editDataKey === null || editDataKey === loadedEditDataKey || !existingResponseData) return;
    const { clearAllResponses, setPageResponses } = useFormResponseStore.getState();
    clearAllResponses();
    for (const [pageId, responses] of Object.entries(groupAnswersByPage(formSchema, existingResponseData))) {
      setPageResponses(pageId, responses);
    }
    setLoadedEditDataKey(editDataKey);
  }, [editDataKey, loadedEditDataKey, existingResponseData, formSchema]);

  const answersReady = editDataKey === null || editDataKey === loadedEditDataKey;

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
      {answersReady && <LayoutRenderer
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
      />}
    </FormResponseContext.Provider>
  );
};
