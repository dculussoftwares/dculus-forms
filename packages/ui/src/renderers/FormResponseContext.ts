import { createContext, useContext } from 'react';
import type { FormSchema } from '@dculus/types';
import type { RendererMode } from '@dculus/utils';

export interface ResponseCopySettings {
  enabled: boolean;
  mode: 'always' | 'respondentChoice';
}

// Context for sharing form response state throughout the form.
// Lives in its own module so consumers deep in the renderer chain
// (PageRenderer, SinglePageForm) don't import FormRenderer and close a
// circular module dependency (FormRenderer → LayoutRenderer → PageRenderer).
export interface FormResponseContextValue {
  formSchema?: FormSchema;
  mode: RendererMode;
  onFormSubmit?: (formId: string, responses: Record<string, any>) => void | Promise<void>;
  onResponseUpdate?: (responseId: string, responses: Record<string, any>) => void | Promise<void>;
  formId?: string;
  responseId?: string;
  responseCopySettings?: ResponseCopySettings;
  onResponseCopyConsentChange?: (consent: boolean) => void;
  /** Fires with the visible page's id on first render and on every navigation. */
  onPageChange?: (pageId: string) => void;
  // Conditional logic — one evaluation shared by rendering, validation,
  // navigation, and submit (docs/conditional-logic-v1-strategy.md §3.1)
  hiddenFieldIds: ReadonlySet<string>;
  hiddenPageIds: ReadonlySet<string>;
  getHiddenFieldIds: () => ReadonlySet<string>;
  // Conditional required/unrequired overrides (v2)
  requiredOverrides: ReadonlyMap<string, boolean>;
  getRequiredOverrides: () => ReadonlyMap<string, boolean>;
  /** A failed submit, shown next to the Submit button. */
  submitError?: string;
  onDismissSubmitError?: () => void;
  /**
   * Uploads a respondent's file as soon as it is picked and resolves with its
   * storage key, which then replaces the File in the answer. Absent: files stay
   * as Files and the host uploads them at submit.
   */
  uploadFile?: UploadFileFn;
  /** Rendered inside the embed frame (`/embed/:shortUrl`), where the host sizes the iframe from the content. */
  embedded?: boolean;
}

export interface UploadFileOptions {
  /**
   * Called as the file's bytes are sent, with the fraction sent so far (0–1).
   * An uploader that cannot measure progress never calls it; the file field
   * then shows an indeterminate "Uploading…".
   */
  onProgress?: (fraction: number) => void;
}

/**
 * Uploads a respondent's file and resolves with its storage key. The options
 * argument is optional, so an uploader written as `(file, fieldId)` still fits.
 */
export type UploadFileFn = (file: File, fieldId: string, options?: UploadFileOptions) => Promise<string>;

export const FormResponseContext = createContext<FormResponseContextValue | null>(null);

export const useFormResponseContext = () => {
  const context = useContext(FormResponseContext);
  if (!context) {
    throw new Error('useFormResponseContext must be used within a FormRenderer');
  }
  return context;
};
