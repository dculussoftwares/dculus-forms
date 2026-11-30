import React, { useCallback, useContext } from 'react';
import {
  hasRecallTokens,
  type FormField,
  type FormSchema,
} from '@dculus/types';
import {
  mentionSpansToRecallTokens,
  resolveRecallHtml,
  resolveRecallText,
  type RecallAnswerSource,
} from '@dculus/utils';
import { FormResponseContext } from '../renderers/FormResponseContext';
import { useFormResponseStore, type FormResponseState } from '../stores/useFormResponseStore';

/**
 * Live answer recall for the renderers. Only text that holds a `{{fieldId}}`
 * token subscribes to the response store, and it re-renders only when its own
 * resolved string changes, not on every keystroke elsewhere in the form.
 */

interface RecallIndex {
  fields: Map<string, { field: FormField; pageId: string }>;
}

const INDEX_CACHE = new WeakMap<FormSchema, RecallIndex>();

const indexOf = (schema: FormSchema | undefined): RecallIndex | undefined => {
  if (!schema) return undefined;
  let index = INDEX_CACHE.get(schema);
  if (!index) {
    const fields = new Map<string, { field: FormField; pageId: string }>();
    for (const page of schema.pages ?? []) {
      for (const field of page.fields ?? []) {
        if (!field.deleted) fields.set(field.id, { field, pageId: page.id });
      }
    }
    index = { fields };
    INDEX_CACHE.set(schema, index);
  }
  return index;
};

type Resolve = (text: string, source: RecallAnswerSource) => string;

const useResolved = (text: string, resolve: Resolve): string => {
  const context = useContext(FormResponseContext);
  const index = indexOf(context?.formSchema);
  const hiddenFieldIds = context?.hiddenFieldIds;
  const hiddenPageIds = context?.hiddenPageIds;

  const selector = useCallback(
    (state: FormResponseState): string => {
      const source: RecallAnswerSource = {
        getField: (fieldId) => index?.fields.get(fieldId)?.field,
        getAnswer: (fieldId) => {
          const entry = index?.fields.get(fieldId);
          return entry ? state.responses[entry.pageId]?.[fieldId] : undefined;
        },
        isHidden: (fieldId) => {
          if (hiddenFieldIds?.has(fieldId)) return true;
          const pageId = index?.fields.get(fieldId)?.pageId;
          return pageId !== undefined && Boolean(hiddenPageIds?.has(pageId));
        },
      };
      return resolve(text, source);
    },
    [text, index, hiddenFieldIds, hiddenPageIds, resolve]
  );
  return useFormResponseStore(selector);
};

const LiveRecallText: React.FC<{ text: string }> = ({ text }) => <>{useResolved(text, resolveRecallText)}</>;

/** Text that may quote an earlier answer. Text without a token renders as is, with no subscription. */
export const RecallText: React.FC<{ text: string | null | undefined }> = ({ text }) =>
  hasRecallTokens(text) ? <LiveRecallText text={text} /> : <>{text ?? null}</>;

/** Hook forms, for attribute values (placeholders) and rich-text HTML. Call them only for text that holds a reference. */
export const useRecallText = (text: string): string => useResolved(text, resolveRecallText);
export const useRecallHtml = (html: string): string => useResolved(html, resolveRecallHtml);

/** True when HTML holds a token or a field mention pill. */
export const hasRecallInHtml = (html: string | null | undefined): html is string =>
  typeof html === 'string' && hasRecallTokens(mentionSpansToRecallTokens(html));
