import React, { useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useForm, FormProvider, Resolver, FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FieldType, FormPage, buildPageTree, countQuestionFields, pageHasGrid } from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormFieldRenderer, LastFieldContext } from './FormFieldRenderer';
import { GridRenderer } from './GridRenderer';
import { createPageSchema } from '../utils/zodSchemaBuilder';
import { FormValidationState } from '../types/validation';
import { useFormInitialization, useFormValidation, useStoreSync, useFormSubmission } from '../hooks';
import { FormControls } from '../components';
import { DEFAULT_LAYOUT_STYLES, FORM_CONSTANTS } from '../constants/formStyles';
import { useFormResponseStore } from '../stores/useFormResponseStore';
import { FormResponseContext } from './FormResponseContext';

interface FieldStyles {
  container: string;
  label: string;
  input: string;
  textarea: string;
  select: string;
  labelEmphasis?: string;
  optionBadges?: boolean;
  card?: boolean;
}

export interface LayoutStyles {
  field: FieldStyles;
  submitButton: string;
}

export interface SinglePageFormProps {
  page: FormPage;
  layoutStyles?: LayoutStyles;
  mode?: RendererMode;
  onSubmit: (pageId: string, data: Record<string, any>) => void;
  showSubmitButton?: boolean;
  submitButtonText?: string;
  className?: string;
  formRef?: React.RefObject<{ 
    submit: () => void;
    validate: () => Promise<boolean>;
    getValidationState: () => FormValidationState;
    showAllValidationErrors: () => Promise<void>;
  }>;
  onValidationChange?: (isValid: boolean) => void;
  enableRealtimeValidation?: boolean;
  /**
   * Card mode: this form renders only a subset ("virtual page") of the real
   * page `page.id`. Store writes then merge into the page bucket and store
   * comparisons are limited to these field ids. Omit for the default
   * replace-the-whole-page behaviour.
   */
  scopeFieldIds?: readonly string[];
}

export const SinglePageForm: React.FC<SinglePageFormProps> = ({
  page,
  layoutStyles,
  mode = RendererMode.PREVIEW,
  onSubmit,
  showSubmitButton = false,
  submitButtonText = FORM_CONSTANTS.DEFAULT_SUBMIT_TEXT,
  className = '',
  formRef,
  onValidationChange,
  enableRealtimeValidation = true,
  scopeFieldIds,
}) => {
  // Initialize custom hooks
  const { getInitialValues, store } = useFormInitialization(page, scopeFieldIds);

  // Conditional visibility — read null-safely so SinglePageForm keeps working
  // outside a FormRenderer (stories, isolated previews): no context = nothing hidden
  const responseContext = useContext(FormResponseContext);
  const hiddenFieldIds = responseContext?.hiddenFieldIds;
  const requiredOverrides = responseContext?.requiredOverrides;
  const getHiddenFieldIds = responseContext?.getHiddenFieldIds;
  const getRequiredOverrides = responseContext?.getRequiredOverrides;

  // Visibility can change while typing on this page, so the schema is looked
  // up with the current hidden set at validation time instead of being
  // memoized on [page] — a hidden required field must never block validation
  // (strategy doc §4.1). Validation runs per keystroke (mode: onChange), so
  // the built schema is cached by a signature of the hidden set and only
  // rebuilt when visibility actually changes. Required overrides are included
  // in the cache signature for the same reason.
  const schemaCacheRef = useRef<{ signature: string; resolver: Resolver<FieldValues> } | null>(null);
  const resolver = useCallback<Resolver<FieldValues>>(
    (values, context, options) => {
      const hidden = getHiddenFieldIds?.();
      const overrides = getRequiredOverrides?.();
      const hiddenSig = hidden && hidden.size > 0 ? [...hidden].sort().join(',') : '';
      const overrideSig = overrides && overrides.size > 0
        ? [...overrides.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}:${v}`).join(',')
        : '';
      const signature = `${hiddenSig}|${overrideSig}`;
      if (schemaCacheRef.current?.signature !== signature) {
        schemaCacheRef.current = {
          signature,
          resolver: zodResolver(createPageSchema(page, hidden, overrides)),
        };
      }
      return schemaCacheRef.current.resolver(values, context, options);
    },
    [page, getHiddenFieldIds, getRequiredOverrides]
  );

  // A page change must invalidate the cached schema even if the hidden-set
  // signature happens to match
  useEffect(() => {
    schemaCacheRef.current = null;
  }, [page]);

  // Initialize React Hook Form
  const methods = useForm({
    defaultValues: getInitialValues(),
    mode: enableRealtimeValidation ? 'onChange' : 'onSubmit',
    resolver,
    criteriaMode: 'all',
  });

  const { handleSubmit, reset, control } = methods;

  // Initialize validation hook
  const {
    isValid,
    isSubmitting,
    validatePage,
    getValidationState,
    showAllValidationErrors,
    getFormattedErrors
  } = useFormValidation(methods, page, onValidationChange);

  // Initialize submission hook
  const { submitCurrentValues } = useFormSubmission(
    methods,
    page,
    store,
    onSubmit,
    getHiddenFieldIds,
    getRequiredOverrides,
    scopeFieldIds
  );

  // Initialize store synchronization
  useStoreSync(control, page.id, store, () => {
    reset(getInitialValues());
  }, scopeFieldIds);

  // Expose methods to parent via ref
  useImperativeHandle(formRef, () => ({
    submit: submitCurrentValues,
    validate: validatePage,
    getValidationState,
    showAllValidationErrors,
  }), [submitCurrentValues, validatePage, getValidationState, showAllValidationErrors]);

  // Determine styles to use
  const styles = layoutStyles || DEFAULT_LAYOUT_STYLES;

  // Hidden fields unmount but keep their store values (re-showing restores the
  // typed input); values are stripped only at submit — strategy doc §4/§5
  const visibleFields = useMemo(
    () =>
      hiddenFieldIds && hiddenFieldIds.size > 0
        ? page.fields.filter((field) => !hiddenFieldIds.has(field.id))
        : page.fields,
    [page.fields, hiddenFieldIds]
  );

  // Grid-less pages never build a tree, so their markup stays exactly as before (R2)
  const hasGrid = useMemo(() => (page.fields ? pageHasGrid(page.fields) : false), [page.fields]);
  const pageTree = useMemo(
    () => (hasGrid ? buildPageTree(visibleFields) : null),
    [hasGrid, visibleFields]
  );
  // The last answerable field: its keyboard Enter key reads "done" (see FormFieldRenderer)
  const lastFieldId = useMemo(() => {
    for (let i = visibleFields.length - 1; i >= 0; i--) {
      const f = visibleFields[i] as { id: string; label?: unknown; type: string };
      if (typeof f.label === 'string' && f.type !== FieldType.RICH_TEXT_FIELD && f.type !== FieldType.HIDDEN_FIELD) return f.id;
    }
    return undefined;
  }, [visibleFields]);

  // Early return for empty pages
  if (
    !page.fields ||
    page.fields.length === 0 ||
    (hasGrid && countQuestionFields(page.fields) === 0)
  ) {
    return (
      <div className={`text-center py-8 ${className}`}>
        <p className="text-gray-500 text-sm">
          {FORM_CONSTANTS.EMPTY_PAGE_MESSAGE}
        </p>
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <LastFieldContext.Provider value={lastFieldId}>
      {/* Both submit paths (this <form> and the imperative formRef.submit()
          used by page navigation) go through submitCurrentValues so they
          persist the identical raw-values payload — see useFormSubmission */}
      <form
        onSubmit={handleSubmit(() => {
          void submitCurrentValues();
        })}
        className={`space-y-4 ${className}`}
      >
        <div className="space-y-4">
          {pageTree
            ? pageTree.map((node) =>
                node.kind === 'grid' ? (
                  <GridRenderer
                    key={node.grid.id}
                    node={node}
                    control={control}
                    fieldStyles={styles.field}
                    mode={mode}
                    hiddenFieldIds={hiddenFieldIds}
                    requiredOverrides={requiredOverrides}
                  />
                ) : (
                  <FormFieldRenderer
                    key={node.field.id}
                    field={node.field}
                    control={control}
                    fieldStyles={styles.field}
                    mode={mode}
                    requiredOverride={requiredOverrides?.get(node.field.id)}
                  />
                )
              )
            : visibleFields.map((field) => (
            <FormFieldRenderer
              key={field.id}
              field={field}
              control={control}
              fieldStyles={styles.field}
              mode={mode}
              requiredOverride={requiredOverrides?.get(field.id)}
            />
          ))}
        </div>

        <FormControls
          showSubmitButton={showSubmitButton}
          submitButtonText={submitButtonText}
          isSubmitting={isSubmitting}
          isValid={isValid}
          errors={getFormattedErrors()}
          buttonStyles={styles.submitButton}
        />
      </form>
      </LastFieldContext.Provider>
    </FormProvider>
  );
};

// Hook to access form methods from outside the component
export const useSinglePageForm = (page: FormPage) => {
  const store = useFormResponseStore();
  
  return {
    submitPage: (formRef: React.RefObject<HTMLFormElement>) => {
      // Trigger form submission programmatically
      if (formRef.current) {
        formRef.current.requestSubmit();
      }
    },
    getPageData: () => {
      return store.getPageResponses(page.id);
    },
    hasPageData: () => {
      const responses = store.getPageResponses(page.id);
      return Object.keys(responses).length > 0;
    },
  };
};
