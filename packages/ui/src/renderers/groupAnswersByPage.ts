import type { FormSchema } from '@dculus/types';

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
