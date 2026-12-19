import { useMemo } from 'react';
import { deserializeFormSchema, type FormSchema } from '@dculus/types';
import { useFormBuilderStore } from '../store/useFormBuilderStore';

/**
 * The form's schema as the author currently sees it.
 *
 * `form.formSchema` comes from a GraphQL query that the Apollo cache keeps from page load, and
 * the server only persists the Y.js document on a debounce, so a field deleted or renamed in
 * the builder moments ago still appears in it. Pickers built from that copy (the Email `@`
 * mention list, an automation condition's field list) then offer fields that no longer exist.
 *
 * Inside the builder the collaboration store holds the live pages for this same form, so those
 * win; anywhere else (no live document for this form) the fetched schema is used as before.
 */
export const useLiveFormSchema = (form: { id?: string; formSchema?: unknown } | null | undefined): FormSchema | null => {
  const storeFormId = useFormBuilderStore((s) => s.formId);
  const pages = useFormBuilderStore((s) => s.pages);
  const layout = useFormBuilderStore((s) => s.layout);
  const isShuffleEnabled = useFormBuilderStore((s) => s.isShuffleEnabled);
  const isLive = !!form?.id && storeFormId === form.id && pages.length > 0;

  const fetched = useMemo<FormSchema | null>(() => {
    if (!form?.formSchema) return null;
    try {
      return deserializeFormSchema(form.formSchema as any);
    } catch {
      return null;
    }
  }, [form?.formSchema]);

  return useMemo<FormSchema | null>(
    () => (isLive ? { pages, layout, isShuffleEnabled } : fetched),
    [isLive, pages, layout, isShuffleEnabled, fetched]
  );
};
