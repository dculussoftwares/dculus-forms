/**
 * Per-field-type condition trigger configuration for the rule editor.
 *
 * Mirrors the operator table locked in docs/conditional-logic-v1-strategy.md
 * §3.1 — the evaluator (packages/types/src/conditions.ts) enforces the same
 * table at runtime; this module only drives which choices the editor offers
 * and which VALUE input it renders.
 */

import {
  ConditionOperator,
  ConditionalRule,
  FieldType,
  FillableFormField,
  FormField,
  FormPage,
  RichTextFormField,
  getGridChildren,
  resolveLabelForDisplay,
  isLayoutField,
} from '@dculus/types';
import type { RecallLabelSource } from '@dculus/types';
import { getActionFieldIds } from '@dculus/types';
import { mentionSpansToRecallTokens } from '@dculus/utils';

export const TRIGGER_OPERATORS: Partial<Record<FieldType, ConditionOperator[]>> = {
  [FieldType.TEXT_INPUT_FIELD]: [
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
  ],
  [FieldType.TEXT_AREA_FIELD]: [
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
  ],
  [FieldType.EMAIL_FIELD]: [
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
  ],
  [FieldType.PHONE_NUMBER_FIELD]: ['equals', 'notEquals', 'startsWith', 'isEmpty', 'isFilled'],
  [FieldType.URL_FIELD]: [
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
  ],
  // Stored as zero-padded "HH:mm", so before/after compare like the clock
  [FieldType.TIME_FIELD]: ['equals', 'notEquals', 'before', 'after', 'isEmpty', 'isFilled'],
  [FieldType.YES_NO_FIELD]: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  // A drawn signature is a stored file: only whether it is there
  [FieldType.SIGNATURE_FIELD]: ['isEmpty', 'isFilled'],
  // "Row X is / is not Y": the value names one row and one column
  [FieldType.MATRIX_FIELD]: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  // An address is matched as one line of text: "contains Chennai" matches any part
  [FieldType.ADDRESS_FIELD]: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  // "Ranked first is X": the choice operators, applied to the top-ranked option
  [FieldType.RANKING_FIELD]: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  // A hidden field holds link text (a campaign tag, a referrer), so it gets the text operators
  [FieldType.HIDDEN_FIELD]: [
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
  ],
  [FieldType.NUMBER_FIELD]: ['equals', 'notEquals', 'lessThan', 'greaterThan', 'isEmpty', 'isFilled'],
  [FieldType.RATING_FIELD]: ['equals', 'notEquals', 'lessThan', 'greaterThan', 'isEmpty', 'isFilled'],
  [FieldType.SLIDER_FIELD]: ['equals', 'notEquals', 'lessThan', 'greaterThan', 'isEmpty', 'isFilled'],
  [FieldType.DATE_FIELD]: ['equals', 'notEquals', 'before', 'after', 'isEmpty', 'isFilled'],
  [FieldType.SELECT_FIELD]: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  [FieldType.RADIO_FIELD]: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  [FieldType.CHECKBOX_FIELD]: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  // Answers are always a list of option names, so it reads like a checkbox even when single-pick
  [FieldType.IMAGE_CHOICE_FIELD]: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  [FieldType.FILE_UPLOAD_FIELD]: ['isEmpty', 'isFilled'],
};

export type ConditionValueInputKind = 'none' | 'text' | 'number' | 'date' | 'time' | 'yesNo' | 'matrixCell' | 'option';

/** Which VALUE editor the term row renders (JotForm-style STATE/VALUE morphing). */
export const getValueInputKind = (
  fieldType: FieldType,
  operator: ConditionOperator
): ConditionValueInputKind => {
  if (operator === 'isEmpty' || operator === 'isFilled') return 'none';
  switch (fieldType) {
    case FieldType.NUMBER_FIELD:
    case FieldType.RATING_FIELD:
    case FieldType.SLIDER_FIELD:
      return 'number';
    case FieldType.DATE_FIELD:
      return 'date';
    case FieldType.TIME_FIELD:
      return 'time';
    case FieldType.YES_NO_FIELD:
      return 'yesNo';
    case FieldType.MATRIX_FIELD:
      return 'matrixCell';
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
    case FieldType.RANKING_FIELD:
      return 'option';
    default:
      return 'text';
  }
};

export interface TriggerFieldOption {
  field: FillableFormField;
  page: FormPage;
  pageIndex: number;
}

/** Every field usable on the IF side — fillable fields only, RichText excluded. */
export const getTriggerFieldOptions = (pages: FormPage[]): TriggerFieldOption[] => {
  const options: TriggerFieldOption[] = [];
  pages.forEach((page, pageIndex) => {
    page.fields.forEach((field) => {
      if (field instanceof RichTextFormField) return;
      if (!(field.type in TRIGGER_OPERATORS)) return;
      options.push({ field: field as FillableFormField, page, pageIndex });
    });
  });
  return options;
};

export interface TargetFieldOption {
  field: FormField;
  label: string;
  page: FormPage;
  pageIndex: number;
  /** True for a column-group entry: targeting it shows/hides every question inside the grid. */
  isGroup?: boolean;
  /** Set on a group's children so the picker can indent them beneath it. */
  parentGridId?: string;
}

/**
 * `untitledLabel` is injected rather than built here: this module is pure and
 * has no `t`, and the field library already renders type names through i18n,
 * so an English literal would be the one untranslated field name in the UI.
 */
export const fieldDisplayLabel = (
  field: FormField,
  untitledLabel: string,
  /** The form's pages, so a label quoting another answer reads "Thanks [Full name]!". */
  labelSource?: RecallLabelSource | null
): string => {
  const labelled = field as { label?: string };
  if (labelled.label && labelled.label.trim() !== '') {
    return resolveLabelForDisplay(labelled.label, labelSource, untitledLabel);
  }
  if (field instanceof RichTextFormField) {
    const text = resolveLabelForDisplay(
      mentionSpansToRecallTokens(field.content).replace(/<[^>]*>/g, ' ').trim(),
      labelSource,
      untitledLabel
    ).trim();
    if (text) return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  }
  // An unlabelled field used to surface its raw nanoid in rule cards and pickers,
  // which reads as gibberish and is impossible to match against the canvas.
  return untitledLabel;
};

const MAX_GROUP_LABEL_FIELDS = 3;

/**
 * A grid has no label of its own, so it is named after the questions inside it
 * ("Name, Email, Phone…"). Built from the children's labels, which are already
 * user content, so it needs no translation.
 */
export const gridGroupLabel = (childLabels: string[], untitledLabel: string): string => {
  if (childLabels.length === 0) return untitledLabel;
  const shown = childLabels.slice(0, MAX_GROUP_LABEL_FIELDS).join(', ');
  return childLabels.length > MAX_GROUP_LABEL_FIELDS ? `${shown}…` : shown;
};

/**
 * Every field targetable on the DO side — including RichText info blocks. Layout
 * containers are excluded unless `includeGroups` is set (show/hide only): then each
 * non-empty grid is offered as a group entry directly above its children.
 */
export const getTargetFieldOptions = (
  pages: FormPage[],
  untitledLabel: string,
  { includeGroups = false }: { includeGroups?: boolean } = {}
): TargetFieldOption[] => {
  const options: TargetFieldOption[] = [];
  const labelSource = { pages };
  pages.forEach((page, pageIndex) => {
    page.fields.forEach((field) => {
      if (isLayoutField(field)) {
        if (!includeGroups || field.deleted) return;
        const children = getGridChildren(page.fields, field.id);
        if (children.length === 0) return;
        options.push({
          field,
          label: gridGroupLabel(
            children.map((child) => fieldDisplayLabel(child, untitledLabel, labelSource)),
            untitledLabel
          ),
          page,
          pageIndex,
          isGroup: true,
        });
        return;
      }
      const parentGridId = includeGroups && field.gridId ? field.gridId : undefined;
      options.push({
        field,
        label: fieldDisplayLabel(field, untitledLabel, labelSource),
        page,
        pageIndex,
        ...(parentGridId ? { parentGridId } : {}),
      });
    });
  });
  return options;
};

/**
 * Flat question order across pages (non-deleted fields, page order then field
 * order) — the same ordering the evaluator uses to resolve `skipToField`.
 */
export const getFieldPositions = (pages: FormPage[]): Map<string, number> => {
  const positions = new Map<string, number>();
  let next = 0;
  for (const page of pages) {
    for (const field of page.fields) {
      if (field.deleted) continue;
      positions.set(field.id, next++);
    }
  }
  return positions;
};

export interface RuleReferenceCheck {
  /** Term fieldIds that no longer exist in the schema */
  missingTermFieldIds: string[];
  /** Term values no longer among a choice field's options */
  staleOptionValues: Array<{ fieldId: string; value: string }>;
  /** Action field targets that no longer exist */
  missingActionFieldIds: string[];
  /** Action page targets that no longer exist */
  missingActionPageIds: string[];
  hasBrokenReferences: boolean;
}

/**
 * Detects dangling references (deleted fields/pages, renamed options) so the
 * rule list can badge them. The evaluator already treats these as inert
 * (locked decision §9.9) — this is purely a builder-side surfacing concern.
 */
export const checkRuleReferences = (
  rule: ConditionalRule,
  pages: FormPage[]
): RuleReferenceCheck => {
  const fieldsById = new Map<string, FormField>();
  const pageIds = new Set<string>();
  pages.forEach((page) => {
    pageIds.add(page.id);
    page.fields.forEach((field) => fieldsById.set(field.id, field));
  });

  const missingTermFieldIds: string[] = [];
  const staleOptionValues: Array<{ fieldId: string; value: string }> = [];
  for (const term of rule.terms) {
    const field = fieldsById.get(term.fieldId);
    if (!field) {
      missingTermFieldIds.push(term.fieldId);
      continue;
    }
    if (
      typeof term.value === 'string' &&
      getValueInputKind(field.type, term.operator) === 'option'
    ) {
      const options = (field as { options?: string[] }).options ?? [];
      if (!options.includes(term.value)) {
        staleOptionValues.push({ fieldId: term.fieldId, value: term.value });
      }
    }
  }

  const missingActionFieldIds: string[] = [];
  const missingActionPageIds: string[] = [];
  for (const action of rule.actions) {
    if ('fieldIds' in action || action.type === 'skipToField') {
      for (const fieldId of getActionFieldIds(action)) {
        if (!fieldsById.has(fieldId)) missingActionFieldIds.push(fieldId);
      }
    } else if (!pageIds.has(action.pageId)) {
      missingActionPageIds.push(action.pageId);
    }
  }

  return {
    missingTermFieldIds,
    staleOptionValues,
    missingActionFieldIds,
    missingActionPageIds,
    hasBrokenReferences:
      missingTermFieldIds.length > 0 ||
      staleOptionValues.length > 0 ||
      missingActionFieldIds.length > 0 ||
      missingActionPageIds.length > 0,
  };
};

export interface BackwardReferenceCheck {
  hasBackwardReference: boolean;
  triggerPageIndex: number | null;
  earliestTargetPageIndex: number | null;
}

/**
 * Flags a rule whose action targets an earlier page than its own trigger
 * fields — e.g. Page 1's visibility depends on a Page 3 answer the user
 * hasn't given yet. The evaluator scans the whole response map regardless of
 * page order, so this "works" mechanically; this check only surfaces the UX
 * concern as a builder warning (locked decision: warn, don't block — unlike
 * skipToPage, which the evaluator already enforces forward-only and treats a
 * backward target as inert, so skipToPage actions are excluded here).
 */
export const checkBackwardReference = (
  rule: ConditionalRule,
  pages: FormPage[]
): BackwardReferenceCheck => {
  const pageIndexByFieldId = new Map<string, number>();
  const pageIndexByPageId = new Map<string, number>();
  pages.forEach((page, index) => {
    pageIndexByPageId.set(page.id, index);
    page.fields.forEach((field) => pageIndexByFieldId.set(field.id, index));
  });

  const triggerPageIndexes = rule.terms
    .map((term) => pageIndexByFieldId.get(term.fieldId))
    .filter((index): index is number => index !== undefined);
  if (triggerPageIndexes.length === 0) {
    return { hasBackwardReference: false, triggerPageIndex: null, earliestTargetPageIndex: null };
  }
  // The rule can only be meaningfully evaluated once its LATEST-page trigger has been
  // answered, so that is the page whose answer effectively gates the action.
  const triggerPageIndex = Math.max(...triggerPageIndexes);

  const targetPageIndexes: number[] = [];
  for (const action of rule.actions) {
    if (action.type === 'skipToPage' || action.type === 'skipToField') continue;
    if ('fieldIds' in action) {
      action.fieldIds.forEach((fieldId) => {
        const index = pageIndexByFieldId.get(fieldId);
        if (index !== undefined) targetPageIndexes.push(index);
      });
    } else {
      const index = pageIndexByPageId.get(action.pageId);
      if (index !== undefined) targetPageIndexes.push(index);
    }
  }
  if (targetPageIndexes.length === 0) {
    return { hasBackwardReference: false, triggerPageIndex, earliestTargetPageIndex: null };
  }
  const earliestTargetPageIndex = Math.min(...targetPageIndexes);

  return {
    hasBackwardReference: earliestTargetPageIndex < triggerPageIndex,
    triggerPageIndex,
    earliestTargetPageIndex,
  };
};

/**
 * The answer the simulator hands the evaluator for a field. A single-pick image choice holds at
 * most one answer (the first selected), like the respondent's form; multi-pick keeps all.
 */
export const simulatedAnswer = (field: { type: string; multiple?: boolean }, answer: unknown): unknown =>
  field.type === FieldType.IMAGE_CHOICE_FIELD && field.multiple !== true && Array.isArray(answer)
    ? answer.slice(0, 1)
    : answer;
