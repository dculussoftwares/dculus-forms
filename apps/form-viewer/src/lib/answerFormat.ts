import {
  evaluateConditions,
  FieldType,
  FillableFormField,
  type FormResponsesByPage,
  type FormSchema,
} from '@dculus/types';
import { createRecallAnswerSource, resolveRecallText } from '@dculus/utils';

export interface AnsweredQuestion {
  fieldId: string;
  label: string;
  /** Display text, or null when the respondent left it blank. */
  answer: string | null;
}

/** "forms/f1/1712345678901-<uuid>-cv.pdf" → "cv.pdf", matching the renderer's file chips. */
export const fileNameFromKey = (key: string) =>
  (key.split('/').pop() ?? key).replace(/^\d{13}-[0-9a-f-]{36}-/i, '');

const formatAnswer = (type: string, value: unknown, labels: { yes: string; no: string }): string | null => {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value)) {
    const items = value.filter((item) => item !== null && item !== undefined && item !== '').map(String);
    if (items.length === 0) return null;
    return (type === FieldType.FILE_UPLOAD_FIELD ? items.map(fileNameFromKey) : items).join(', ');
  }
  if (typeof value === 'boolean') return value ? labels.yes : labels.no;
  return typeof value === 'object' ? null : String(value);
};

const groupResponsesByPage = (
  schema: FormSchema,
  data: Record<string, unknown>
): FormResponsesByPage =>
  Object.fromEntries(
    schema.pages.map((page) => [
      page.id,
      Object.fromEntries(
        page.fields
          .filter((field) => Object.prototype.hasOwnProperty.call(data, field.id))
          .map((field) => [field.id, data[field.id]])
      ),
    ])
  );

/**
 * Every question on the form as it looks now, paired with the respondent's answer.
 * Hidden fields are left out: the respondent never saw them.
 */
export function listAnsweredQuestions(
  schema: FormSchema,
  data: Record<string, unknown>,
  labels: { yes: string; no: string }
): AnsweredQuestion[] {
  // A question quoting an earlier answer reads as it did while answering: "Thanks Ada!"
  const visibility = evaluateConditions(schema.conditions, groupResponsesByPage(schema, data), schema);
  const fieldPageIds = new Map<string, string>();
  for (const page of schema.pages) {
    for (const field of page.fields) fieldPageIds.set(field.id, page.id);
  }

  return schema.pages.flatMap((page) =>
    page.fields
      .filter(
        (field): field is FillableFormField =>
          field instanceof FillableFormField && !field.deleted && field.type !== FieldType.HIDDEN_FIELD
      )
      .map((field) => {
        const answerSource = createRecallAnswerSource(schema, data, undefined, {
          kind: 'field',
          fieldId: field.id,
        });
        const recall = {
          ...answerSource,
          isHidden: (fieldId: string) => {
            const pageId = fieldPageIds.get(fieldId);
            return (
              visibility.hiddenFieldIds.has(fieldId) ||
              (pageId !== undefined && visibility.hiddenPageIds.has(pageId))
            );
          },
        };
        return {
          fieldId: field.id,
          label: resolveRecallText(field.label, recall),
          answer: formatAnswer(field.type, data[field.id], labels),
        };
      })
  );
}
