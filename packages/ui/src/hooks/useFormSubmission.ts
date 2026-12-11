import { useCallback } from 'react';
import { UseFormReturn } from 'react-hook-form';
import { FieldValues } from 'react-hook-form';
import { FormPage } from '@dculus/types';
import { validatePageData } from '../utils/zodSchemaBuilder';
import { projectToScope } from '../utils/projectToScope';

/**
 * Custom hook for handling form submission logic
 * Centralizes validation, store updates, and error handling
 */
export const useFormSubmission = (
  methods: UseFormReturn<FieldValues>,
  page: FormPage,
  store: any,
  onSubmit: (pageId: string, data: Record<string, any>) => void,
  // Read at validation time — this second, independent validation must see the
  // same hidden set as the RHF resolver, or navigating with a hidden required
  // field silently drops the page's visible answers (strategy doc §4.2)
  getHiddenFieldIds?: () => ReadonlySet<string>,
  getRequiredOverrides?: () => ReadonlyMap<string, boolean>,
  // Card mode: merge into the page bucket instead of replacing it
  scopeFieldIds?: readonly string[]
) => {
  const { getValues } = methods;

  // Handle form submission with validation.
  //
  // `data` is deliberately the RAW react-hook-form values, not the
  // resolver-parsed output: the visibility-aware page schema omits hidden
  // fields' keys, so persisting parsed output would wipe a hidden field's
  // typed value from the store on every navigation. Policy is keep-while-
  // filling, strip at final submit (strategy doc §9.5) — the store mirrors
  // raw input (same shape useStoreSync writes) and normalization/stripping
  // happens once, at handleFormComplete.
  const handleSubmit = useCallback(async (data: Record<string, any>) => {
    try {
      // Validate the data using our schema
      const validationResult = validatePageData(
        page,
        data,
        getHiddenFieldIds?.(),
        getRequiredOverrides?.()
      );

      if (validationResult.isValid) {
        // Save to store and trigger callback
        if (scopeFieldIds) {
          store.mergePageResponses(page.id, projectToScope(data, scopeFieldIds));
        } else {
          store.setPageResponses(page.id, data);
        }
        onSubmit(page.id, data);
        return { success: true };
      } else {
        console.error('Form validation failed:', validationResult.errors);
        return {
          success: false,
          error: 'Validation failed',
          validationErrors: validationResult.errors
        };
      }
    } catch (error: unknown) {
      console.error('Form submission error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown submission error'
      };
    }
  }, [page, store, onSubmit, getHiddenFieldIds, getRequiredOverrides, scopeFieldIds]);

  // Submit current form values programmatically
  const submitCurrentValues = useCallback(() => {
    const currentData = getValues();
    return handleSubmit(currentData);
  }, [getValues, handleSubmit]);

  // Check if form is ready for submission
  const isReadyForSubmission = useCallback((isValid: boolean, hasRequiredData: boolean = true) => {
    return isValid && hasRequiredData;
  }, []);

  return {
    handleSubmit,
    submitCurrentValues,
    isReadyForSubmission
  };
};
