/**
 * Pure checks behind the "Ready to publish?" dialog: things that are valid enough to save but
 * almost certainly unfinished (template placeholders, empty containers, default option lists,
 * broken logic, unkeyed quiz questions). Every issue is a warning — publishing is never blocked.
 */
import {
  FieldType,
  computeLogicHealth,
  getGridChildren,
  isLayoutField,
  type ConditionalRule,
  type FormField,
  type FormPage,
} from '@dculus/types';
// Leaf import: the barrel re-exports quiz.ts through a cycle that leaves these consts undefined under jest
import { isGradableFieldType, FIELD_TYPE_DEFAULT_GRADING_MODE, type FieldGrading } from '@dculus/types/quiz.js';
import { FIELD_CONFIGS } from '../store/helpers/fieldHelpers';
import { hasAnswerKey } from '../utils/quizGrading';

export type ReadinessIssueId =
  | 'richTextPlaceholder'
  | 'emptyGrids'
  | 'defaultOptions'
  | 'defaultLabels'
  | 'emptyPages'
  | 'logicIssues'
  | 'quizUnkeyed'
  | 'checkboxMinSelections';

export interface ReadinessIssue {
  id: ReadinessIssueId;
  count: number;
}

export const RICH_TEXT_PLACEHOLDER = 'Enter your rich text content here';
const DEFAULT_OPTION = /^option\s*\d+$/i;
const CHOICE_TYPES = new Set<string>([
  FieldType.SELECT_FIELD,
  FieldType.RADIO_FIELD,
  FieldType.CHECKBOX_FIELD,
]);

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();

/** True when a rich-text block still carries the template text (or nothing at all). */
export const isRichTextPlaceholder = (content: unknown): boolean => {
  const text = typeof content === 'string' ? stripHtml(content) : '';
  return text === '' || text.includes(RICH_TEXT_PLACEHOLDER);
};

/** True when a choice field has no real options: none at all, or only the starter "Option N" list. */
export const hasNoRealOptions = (options: unknown): boolean => {
  const list = Array.isArray(options)
    ? options.map((o) => String(o ?? '').trim()).filter((o) => o !== '')
    : [];
  return list.length === 0 || list.every((o) => DEFAULT_OPTION.test(o));
};

/** True when the label is still the name the field type was created with ("Slider", "Radio"). */
export const hasDefaultTypeLabel = (field: FormField): boolean => {
  const defaultLabel = FIELD_CONFIGS[field.type as FieldType]?.label;
  const label = (field as { label?: unknown }).label;
  return Boolean(defaultLabel) && typeof label === 'string' && label.trim().toLowerCase() === defaultLabel!.toLowerCase();
};

export interface ReadinessInput {
  pages: readonly FormPage[];
  conditions?: readonly ConditionalRule[];
  quizEnabled?: boolean;
}

export const analyzePublishReadiness = ({
  pages,
  conditions = [],
  quizEnabled = false,
}: ReadinessInput): ReadinessIssue[] => {
  const counts: Record<ReadinessIssueId, number> = {
    richTextPlaceholder: 0,
    emptyGrids: 0,
    defaultOptions: 0,
    defaultLabels: 0,
    emptyPages: 0,
    logicIssues: 0,
    quizUnkeyed: 0,
    checkboxMinSelections: 0,
  };

  for (const page of pages) {
    const fields = ((page.fields ?? []) as FormField[]).filter((f) => !f.deleted);
    if (fields.length === 0) counts.emptyPages++;

    for (const field of fields) {
      if (field.type === FieldType.RICH_TEXT_FIELD) {
        if (isRichTextPlaceholder((field as { content?: unknown }).content)) counts.richTextPlaceholder++;
        continue;
      }
      if (isLayoutField(field)) {
        if (getGridChildren(fields, field.id).length === 0) counts.emptyGrids++;
        continue;
      }
      if (CHOICE_TYPES.has(field.type)) {
        const options = (field as { options?: unknown }).options;
        if (hasNoRealOptions(options)) counts.defaultOptions++;
        if (field.type === FieldType.CHECKBOX_FIELD) {
          const min = (field as { validation?: { minSelections?: number } }).validation?.minSelections;
          const total = Array.isArray(options) ? options.length : 0;
          if (typeof min === 'number' && min > total) counts.checkboxMinSelections++;
        }
      }
      if (hasDefaultTypeLabel(field)) counts.defaultLabels++;
      if (quizEnabled && isGradableFieldType(field.type as FieldType)) {
        const grading = (field as { grading?: FieldGrading }).grading;
        // Long Text / File Upload grade by hand: no key is expected, so they never count as unkeyed
        const manualByDefault = !grading && FIELD_TYPE_DEFAULT_GRADING_MODE[field.type as FieldType] === 'manual';
        if (!manualByDefault && !hasAnswerKey(grading)) counts.quizUnkeyed++;
      }
    }
  }

  counts.logicIssues = computeLogicHealth([...conditions], [...pages]).issues.length;

  return (Object.keys(counts) as ReadinessIssueId[])
    .filter((id) => counts[id] > 0)
    .map((id) => ({ id, count: counts[id] }));
};
