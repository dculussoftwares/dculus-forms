import { useCallback, useMemo } from 'react';
import { FieldType, FormPage, isLayoutField } from '@dculus/types';
import { useFormResponseStore } from '../stores/useFormResponseStore';
import { createPageDefaultValues } from '../utils/zodSchemaBuilder';
import { projectToScope } from '../utils/projectToScope';

/**
 * Custom hook for handling form initialization with store data
 * Optimizes the initialization process and eliminates timing dependencies
 */
export const useFormInitialization = (page: FormPage, scopeFieldIds?: readonly string[]) => {
  const store = useFormResponseStore();

  // Get default field value based on field type
  const getFieldDefaultValue = useCallback((fieldType: FieldType) => {
    switch (fieldType) {
      case FieldType.CHECKBOX_FIELD:
      case FieldType.FILE_UPLOAD_FIELD:
        return [];
      default:
        return '';
    }
  }, []);

  // Create cleaned initial values for the form
  const getInitialValues = useCallback(() => {
    const defaults = createPageDefaultValues(page);
    const storedResponses = projectToScope(store.getPageResponses(page.id), scopeFieldIds);

    // Use stored responses if they exist, fallback to defaults
    const hasStoredData = Object.keys(storedResponses).length > 0;
    const merged = hasStoredData
      ? { ...defaults, ...storedResponses }
      : defaults;

    // Ensure no undefined values in the merged object
    const cleanedValues: Record<string, any> = {};

    page.fields.forEach((field) => {
      if (isLayoutField(field)) return;
      const value = merged[field.id];
      cleanedValues[field.id] =
        value !== undefined ? value : getFieldDefaultValue(field.type);
    });

    return cleanedValues;
  }, [page, store, getFieldDefaultValue, scopeFieldIds]);

  // Check if the form has stored data (for conditional logic)
  const hasStoredData = useMemo(() => {
    const storedResponses = projectToScope(store.getPageResponses(page.id), scopeFieldIds);
    return Object.keys(storedResponses).length > 0;
  }, [store, page.id, scopeFieldIds]);

  // Get current store values (memoized to prevent unnecessary recalculations)
  const currentStoreValues = useMemo(() => {
    return projectToScope(store.getPageResponses(page.id), scopeFieldIds);
  }, [store, page.id, scopeFieldIds]);

  return {
    getInitialValues,
    hasStoredData,
    currentStoreValues,
    store,
  };
};
