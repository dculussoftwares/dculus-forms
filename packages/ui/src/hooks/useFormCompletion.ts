import { useCallback } from 'react';
import { evaluateConditions, stripHiddenResponses, type FormPage } from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { normalizeUrlAnswers } from '../renderers/normalizeUrlAnswers';
import { useFormResponseStore } from '../stores/useFormResponseStore';
import { useFormResponseContext } from '../renderers/FormResponseContext';

/**
 * The submit gate shared by every presentation (docs/card-forms-strategy.md D2).
 *
 * Runs a final visibility pass over the complete answer set and strips hidden
 * fields' values (and whole hidden pages) before anything downstream (file
 * upload, "send me a copy" recipient lookup, GraphQL submit, response-edit
 * tracking) sees the data. EDIT mode flows through this same choke point.
 */
export const useFormCompletion = (
  pages: FormPage[],
  onFormComplete?: (allData: Record<string, Record<string, any>>) => void | Promise<void>
) => {
  const store = useFormResponseStore();
  const { onFormSubmit, onResponseUpdate, formId, responseId, mode: contextMode, formSchema } =
    useFormResponseContext();

  return useCallback(async () => {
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
};
