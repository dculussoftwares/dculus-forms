/**
 * Conditional logic (field & page conditions) — v1 data model.
 *
 * Rules are a flat, form-level list stored on `FormSchema.conditions` as plain
 * JSON (no classes), so they serialize through `serializeFormSchema` /
 * `deserializeFormSchema` and Y.js untouched. Design and locked decisions:
 * docs/conditional-logic-research.md §3 and docs/conditional-logic-v1-strategy.md.
 */

import { z } from 'zod';
import { FieldType, type FormPage } from './index.js';
import { getGridChildren, isLayoutField } from './grid.js';
import { parseMatrixPair } from './matrixConstants.js';
import { formatAddressValue } from './addressConstants.js';
import { getRankedFirst } from './rankingConstants.js';

export type ConditionOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'startsWith'
  | 'endsWith'
  | 'isEmpty'
  | 'isFilled'
  | 'lessThan'
  | 'greaterThan' // number
  | 'lessThanOrEqual' // number ("at most")
  | 'greaterThanOrEqual' // number ("at least")
  | 'before'
  | 'after' // date
  | 'between'; // number & date: inclusive range, value = lower bound, valueTo = upper bound

export interface ConditionTerm {
  fieldId: string;
  operator: ConditionOperator;
  value?: string | number | string[]; // omitted for isEmpty/isFilled
  /** Upper bound of a `between` term (`value` is the lower bound); unused by every other operator. */
  valueTo?: string | number;
}

export type ConditionAction =
  | { type: 'showField' | 'hideField'; fieldIds: string[] }
  | { type: 'showPage' | 'hidePage'; pageId: string }
  | { type: 'skipToPage'; pageId: string } // v1.5 forward-only page skip
  | { type: 'skipToField'; fieldId: string } // forward-only question skip (hides everything between)
  | { type: 'skipToEnd' } // jump straight to the end of the form: hides every question and page after the trigger
  | { type: 'requireField' | 'unrequireField'; fieldIds: string[] }; // v2 conditional required

export interface ConditionalRule {
  id: string;
  enabled: boolean;
  combinator: 'any' | 'all';
  terms: ConditionTerm[];
  actions: ConditionAction[];
}

// Runtime (Zod) schemas for the persisted rule shape. Used to sanitize
// conditions at trust boundaries — Y.js deserialization and
// deserializeFormSchema — so downstream code only ever sees valid rules.
export const conditionTermSchema = z.object({
  fieldId: z.string().min(1),
  operator: z.enum([
    'equals',
    'notEquals',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'isEmpty',
    'isFilled',
    'lessThan',
    'greaterThan',
    'lessThanOrEqual',
    'greaterThanOrEqual',
    'before',
    'after',
    'between',
  ]),
  value: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
  valueTo: z.union([z.string(), z.number()]).optional(),
});

export const conditionActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['showField', 'hideField']),
    fieldIds: z.array(z.string().min(1)),
  }),
  z.object({
    type: z.enum(['showPage', 'hidePage', 'skipToPage']),
    pageId: z.string().min(1),
  }),
  z.object({
    type: z.literal('skipToField'),
    fieldId: z.string().min(1),
  }),
  z.object({
    type: z.literal('skipToEnd'),
  }),
  z.object({
    type: z.enum(['requireField', 'unrequireField']),
    fieldIds: z.array(z.string().min(1)),
  }),
]);

export const conditionalRuleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean(),
  combinator: z.enum(['any', 'all']),
  terms: z.array(conditionTermSchema),
  actions: z.array(conditionActionSchema),
});

/**
 * Validates untrusted persisted data into a clean ConditionalRule[].
 * Invalid rules are dropped (not thrown) — collab races and hand-edited JSON
 * must never take the whole schema down. Returns undefined when the input is
 * not an array or nothing survives, preserving "absent = no conditions".
 */
export const sanitizeConditions = (
  input: unknown
): ConditionalRule[] | undefined => {
  if (!Array.isArray(input)) return undefined;
  const valid: ConditionalRule[] = [];
  for (const candidate of input) {
    const parsed = conditionalRuleSchema.safeParse(candidate);
    if (parsed.success) valid.push(parsed.data as ConditionalRule);
  }
  return valid.length > 0 ? valid : undefined;
};

/**
 * Every question id an action points at: the `fieldIds` of field actions and
 * the single target of `skipToField`. Page actions return [].
 */
export const getActionFieldIds = (action: ConditionAction): string[] => {
  if ('fieldIds' in action) return action.fieldIds;
  if (action.type === 'skipToField') return [action.fieldId];
  return [];
};

/** Answer state as held by useFormResponseStore: pageId → fieldId → value. */
export type FormResponsesByPage = Record<string, Record<string, unknown>>;

export interface ConditionEvaluationResult {
  hiddenFieldIds: Set<string>;
  hiddenPageIds: Set<string>;
  /** Fields that should be required/unrequired by conditional logic.
   *  true = required, false = not required (unrequired).
   *  Last matched rule wins per field. Hidden fields NEVER end up required. */
  requiredOverrides: Map<string, boolean>;
}

const isWellFormedAction = (action: unknown): action is ConditionAction => {
  if (!action || typeof action !== 'object') return false;
  const candidate = action as {
    type?: unknown;
    fieldIds?: unknown;
    pageId?: unknown;
    fieldId?: unknown;
  };
  switch (candidate.type) {
    case 'showField':
    case 'hideField':
    case 'requireField':
    case 'unrequireField':
      return (
        Array.isArray(candidate.fieldIds) &&
        candidate.fieldIds.every((id) => typeof id === 'string')
      );
    case 'showPage':
    case 'hidePage':
    case 'skipToPage':
      return typeof candidate.pageId === 'string';
    case 'skipToField':
      return typeof candidate.fieldId === 'string';
    case 'skipToEnd':
      return true;
    default:
      return false;
  }
};

/**
 * Flat question order across pages (page order, then field order), skipping
 * deleted fields. Shared by the evaluator and the cycle detector so
 * `skipToField` ranges are computed identically.
 */
const buildFieldOrder = (
  pages: readonly FormPage[]
): {
  position: Map<string, number>;
  ordered: { id: string; skippable: boolean }[];
  /** Index of the page holding the question at each flat position. */
  pageIndexAt: number[];
} => {
  const position = new Map<string, number>();
  const ordered: { id: string; skippable: boolean }[] = [];
  const pageIndexAt: number[] = [];
  for (const [pageIndex, page] of pages.entries()) {
    for (const field of page.fields ?? []) {
      if (field.deleted) continue;
      position.set(field.id, ordered.length);
      pageIndexAt.push(pageIndex);
      // A skip hides questions only: layout containers have no answer, and hidden fields carry
      // URL-parameter values the respondent never sees, so they must survive the skip
      ordered.push({
        id: field.id,
        skippable: !isLayoutField(field) && field.type !== FieldType.HIDDEN_FIELD,
      });
    }
  }
  return { position, ordered, pageIndexAt };
};

/**
 * Pages hidden by an "end of form" skip fired from `triggerPos`: every later page
 * except one that holds only URL-parameter/layout fields (nothing to skip, and its
 * hidden-field values must still be submitted).
 */
const pagesSkippedToEnd = (
  pages: readonly FormPage[],
  fieldOrder: ReturnType<typeof buildFieldOrder>,
  triggerPos: number
): FormPage[] => {
  const triggerPageIdx = fieldOrder.pageIndexAt[triggerPos];
  const result: FormPage[] = [];
  for (let k = triggerPageIdx + 1; k < pages.length; k++) {
    const entries = fieldOrder.ordered.filter((_, pos) => fieldOrder.pageIndexAt[pos] === k);
    if (entries.length === 0 || entries.some((entry) => entry.skippable)) result.push(pages[k]);
  }
  return result;
};

/** Latest-positioned field referenced by the rule's terms, or undefined. */
const latestTriggerPosition = (
  terms: readonly ConditionTerm[],
  position: ReadonlyMap<string, number>
): number | undefined => {
  let latest: number | undefined;
  for (const term of terms) {
    if (!term || typeof term.fieldId !== 'string') continue;
    const pos = position.get(term.fieldId);
    if (pos !== undefined) latest = latest === undefined ? pos : Math.max(latest, pos);
  }
  return latest;
};

/**
 * gridId → live child field ids. A show/hide action aimed at a grid applies to
 * every question inside it (grid targeting, strategy §11 v1.1): children are the
 * unit the evaluator, validation and `stripHiddenResponses` already understand.
 */
const collectGridChildIds = (pages: readonly FormPage[]): Map<string, string[]> => {
  const byGrid = new Map<string, string[]>();
  for (const page of pages) {
    const fields = page.fields ?? [];
    for (const field of fields) {
      if (field.deleted || !isLayoutField(field)) continue;
      const children = getGridChildren(fields, field.id).map((child) => child.id);
      if (children.length > 0) byGrid.set(field.id, children);
    }
  }
  return byGrid;
};

const expandGridTargets = (
  fieldIds: readonly string[],
  gridChildIds: ReadonlyMap<string, string[]>
): string[] => fieldIds.flatMap((id) => gridChildIds.get(id) ?? [id]);

// Rule-side value coercion. A term whose value is missing or of the wrong
// shape for its operator evaluates to false (misconfigured rules never match,
// regardless of operator polarity — a broken notEquals must not fire).
// Text fields coerce numbers to strings; phone/date fields take strings only.
const textTermString = (value: ConditionTerm['value']): string | null => {
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};

const strictTermString = (value: ConditionTerm['value']): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const termNumber = (value: ConditionTerm['value']): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

// Trimmed + lowercased (locked decision §9.1: text compares are
// trim + case-insensitive); non-string response values read as empty.
const textValue = (raw: unknown): string =>
  typeof raw === 'string'
    ? raw.trim().toLowerCase()
    : typeof raw === 'number' && Number.isFinite(raw)
      ? String(raw)
      : '';

const evaluateTextTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown
): boolean => {
  const s = textValue(raw);
  if (operator === 'isEmpty') return s === '';
  if (operator === 'isFilled') return s !== '';
  const rv = textTermString(value);
  if (rv === null) return false;
  const r = rv.trim().toLowerCase();
  switch (operator) {
    case 'equals':
      return s === r;
    case 'notEquals':
      return s !== r;
    case 'contains':
      return s.includes(r);
    case 'notContains':
      return !s.includes(r);
    case 'startsWith':
      return s.startsWith(r);
    case 'endsWith':
      return s.endsWith(r);
    default:
      return false;
  }
};

// Raw E.164 comparison — exact digits, no trim/case games (strategy §3.1).
const evaluatePhoneTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown
): boolean => {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (operator === 'isEmpty') return s === '';
  if (operator === 'isFilled') return s !== '';
  const rv = strictTermString(value);
  if (rv === null) return false;
  const r = rv.trim();
  switch (operator) {
    case 'equals':
      return s === r;
    case 'notEquals':
      return s !== r;
    case 'startsWith':
      return s !== '' && s.startsWith(r);
    default:
      return false;
  }
};

const evaluateNumberTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown,
  valueTo?: ConditionTerm['valueTo']
): boolean => {
  // Store shape is number | '' | undefined; 0 is a filled value (§9.3)
  const n =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))
        ? Number(raw)
        : null;
  if (operator === 'isEmpty') return n === null;
  if (operator === 'isFilled') return n !== null;
  if (operator === 'between') {
    const a = termNumber(value);
    const b = termNumber(valueTo);
    if (a === null || b === null || n === null) return false;
    // Inclusive on both ends; reversed bounds are read as the same range
    return n >= Math.min(a, b) && n <= Math.max(a, b);
  }
  const rv = termNumber(value);
  if (rv === null) return false;
  switch (operator) {
    case 'equals':
      return n !== null && n === rv;
    case 'notEquals':
      return n === null || n !== rv;
    case 'lessThan':
      return n !== null && n < rv;
    case 'greaterThan':
      return n !== null && n > rv;
    case 'lessThanOrEqual':
      return n !== null && n <= rv;
    case 'greaterThanOrEqual':
      return n !== null && n >= rv;
    default:
      return false;
  }
};

// Both sides are 'YYYY-MM-DD', so lexicographic compare is chronological and
// timezone-proof (§9.2) — never construct Date objects here.
const evaluateDateTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown,
  valueTo?: ConditionTerm['valueTo']
): boolean => {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (operator === 'isEmpty') return s === '';
  if (operator === 'isFilled') return s !== '';
  if (operator === 'between') {
    const a = strictTermString(value);
    const b = strictTermString(valueTo);
    if (a === null || b === null || s === '') return false;
    const lo = a.trim() < b.trim() ? a.trim() : b.trim();
    const hi = a.trim() < b.trim() ? b.trim() : a.trim();
    return s >= lo && s <= hi;
  }
  const rv = strictTermString(value);
  if (rv === null) return false;
  const r = rv.trim();
  switch (operator) {
    case 'equals':
      return s !== '' && s === r;
    case 'notEquals':
      return s !== r;
    case 'before':
      return s !== '' && s < r;
    case 'after':
      return s !== '' && s > r;
    default:
      return false;
  }
};

// Select/Radio — exact match against canonical option strings.
const evaluateChoiceTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown
): boolean => {
  const s = typeof raw === 'string' ? raw : '';
  if (operator === 'isEmpty') return s === '';
  if (operator === 'isFilled') return s !== '';
  const rv = typeof value === 'string' && value !== '' ? value : null;
  if (rv === null) return false;
  switch (operator) {
    case 'equals':
      return s === rv;
    case 'notEquals':
      return s !== rv;
    default:
      return false;
  }
};

const evaluateCheckboxTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown
): boolean => {
  const arr = Array.isArray(raw) ? raw : [];
  if (operator === 'isEmpty') return arr.length === 0;
  if (operator === 'isFilled') return arr.length > 0;
  const rv = typeof value === 'string' && value !== '' ? value : null;
  if (rv === null) return false;
  switch (operator) {
    case 'contains':
      return arr.includes(rv);
    case 'notContains':
      return !arr.includes(rv); // includes the empty array (strategy §3.1)
    default:
      return false;
  }
};

// Works on both File[] (while filling) and uploaded R2 keys (at submit).
const evaluateFileTerm = (operator: ConditionOperator, raw: unknown): boolean => {
  const arr = Array.isArray(raw) ? raw : [];
  if (operator === 'isEmpty') return arr.length === 0;
  if (operator === 'isFilled') return arr.length > 0;
  return false;
};

// Matrix: "row X is Y". The rule value is `rowId:columnId`; the stored answer is `{ rowId: columnId }`.
// A row with no answer is "not Y", and a malformed rule value never matches.
const evaluateMatrixTerm = (
  operator: ConditionOperator,
  value: ConditionTerm['value'],
  raw: unknown
): boolean => {
  const answer =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const answered = Object.values(answer).some((v) => typeof v === 'string' && v !== '');
  if (operator === 'isEmpty') return !answered;
  if (operator === 'isFilled') return answered;
  const pair = parseMatrixPair(value);
  if (!pair) return false;
  const picked = answer[pair.rowId];
  switch (operator) {
    case 'equals':
      return picked === pair.columnId;
    case 'notEquals':
      return picked !== pair.columnId;
    default:
      return false;
  }
};

const evaluateTerm = (
  term: ConditionTerm,
  fieldType: FieldType,
  raw: unknown
): boolean => {
  switch (fieldType) {
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
    case FieldType.EMAIL_FIELD:
    case FieldType.URL_FIELD:
    case FieldType.HIDDEN_FIELD:
      return evaluateTextTerm(term.operator, term.value, raw);
    case FieldType.PHONE_NUMBER_FIELD:
      return evaluatePhoneTerm(term.operator, term.value, raw);
    case FieldType.NUMBER_FIELD:
    case FieldType.RATING_FIELD:
    case FieldType.SLIDER_FIELD:
      return evaluateNumberTerm(term.operator, term.value, raw, term.valueTo);
    case FieldType.DATE_FIELD:
      return evaluateDateTerm(term.operator, term.value, raw, term.valueTo);
    case FieldType.TIME_FIELD:
      // Zero-padded "HH:mm" sorts like the clock, so the same string compare as dates is right
      return evaluateDateTerm(term.operator, term.value, raw);
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
    case FieldType.YES_NO_FIELD:
      return evaluateChoiceTerm(term.operator, term.value, raw);
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
      return evaluateCheckboxTerm(term.operator, term.value, raw);
    case FieldType.ADDRESS_FIELD:
      // Text rules on the whole address as one line ("contains Chennai" matches any part)
      return evaluateTextTerm(term.operator, term.value, formatAddressValue(raw));
    case FieldType.RANKING_FIELD:
      // "Ranked first is X": the choice rules applied to the top-ranked option
      return evaluateChoiceTerm(term.operator, term.value, getRankedFirst(raw));
    case FieldType.FILE_UPLOAD_FIELD:
    case FieldType.SIGNATURE_FIELD:
      return evaluateFileTerm(term.operator, raw);
    case FieldType.MATRIX_FIELD:
      return evaluateMatrixTerm(term.operator, term.value, raw);
    default:
      // RichText and unknown types are never valid triggers
      return false;
  }
};

/**
 * Removes hidden fields' values — and every value on hidden pages — from a
 * page-keyed response map. This is the submit-time enforcement gate
 * (strategy doc §5): values are kept in the store while filling and stripped
 * exactly once here, before upload/validation/submission see them.
 * Returns a new map; the input is not mutated.
 */
export const stripHiddenResponses = (
  responses: FormResponsesByPage,
  visibility: ConditionEvaluationResult
): FormResponsesByPage => {
  const stripped: FormResponsesByPage = {};
  for (const [pageId, pageResponses] of Object.entries(responses ?? {})) {
    if (visibility.hiddenPageIds.has(pageId)) continue;
    const kept: Record<string, unknown> = {};
    for (const [fieldId, value] of Object.entries(pageResponses ?? {})) {
      if (!visibility.hiddenFieldIds.has(fieldId)) kept[fieldId] = value;
    }
    stripped[pageId] = kept;
  }
  return stripped;
};

/**
 * Pure, total evaluator for conditional rules (strategy doc §6).
 *
 * - A field/page targeted by any show* action of an active rule starts hidden
 *   until a matched rule shows it; everything else starts visible.
 * - Hidden fields (and every field on a hidden page) read as empty while
 *   evaluating terms, so hiding a trigger auto-deactivates dependent rules.
 * - Matched rules apply their actions in list order — later rules win on
 *   conflict. Fixed-point iteration stops when the visibility state stabilizes
 *   or a previously seen state repeats (an oscillating show/hide cycle). Cycle
 *   resolution is per-item-type:
 *     • Fields: intersection of cycle states → VISIBLE when oscillating.
 *       Contradictory field rules are usually a misconfiguration; visibility is
 *       the safer default.
 *     • Pages: union of cycle states → HIDDEN when oscillating. A self-hiding
 *       page rule (trigger field on the same page as the action) is intentional
 *       by design — the user wants the page gone. The PageRenderer clamp guard
 *       handles the resulting "current page hidden" state safely.
 * - show/hide actions aimed at a grid apply to every live child of that grid;
 *   require/unrequire never expand (a grid has no required state).
 * - A page is also hidden when it has ≥1 field and all of them are hidden
 *   (auto-skip, §9.8). Terms referencing unknown/deleted fields are false;
 *   disabled, term-less, or action-less rules are inactive (§9.9).
 */
export const evaluateConditions = (
  rules: ConditionalRule[] | null | undefined,
  responses: FormResponsesByPage,
  schema: { pages: FormPage[] }
): ConditionEvaluationResult => {
  const fieldInfo = new Map<string, { type: FieldType; pageId: string }>();
  const pageFieldIds = new Map<string, string[]>();
  const pageOrderMap = new Map<string, number>();
  const pages = schema.pages ?? [];
  const gridChildIds = collectGridChildIds(pages);
  const fieldOrder = buildFieldOrder(pages);
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    pageOrderMap.set(page.id, i);
    const ids: string[] = [];
    for (const field of page.fields ?? []) {
      if (field.deleted) continue;
      fieldInfo.set(field.id, { type: field.type, pageId: page.id });
      // A page whose real fields are all hidden must still auto-hide; a grid is not one of them
      if (!isLayoutField(field)) ids.push(field.id);
    }
    pageFieldIds.set(page.id, ids);
  }

  const activeRules = (Array.isArray(rules) ? rules : [])
    .filter(
      (rule) =>
        !!rule &&
        typeof rule === 'object' &&
        rule.enabled &&
        Array.isArray(rule.terms) &&
        rule.terms.length > 0 &&
        Array.isArray(rule.actions) &&
        rule.actions.some(isWellFormedAction)
    )
    .map((rule) => ({ ...rule, actions: rule.actions.filter(isWellFormedAction) }));

  const defaultHiddenFields = new Set<string>();
  const defaultHiddenPages = new Set<string>();
  for (const rule of activeRules) {
    for (const action of rule.actions) {
      if (action.type === 'showField') {
        for (const id of expandGridTargets(action.fieldIds, gridChildIds)) defaultHiddenFields.add(id);
      } else if (action.type === 'showPage') {
        defaultHiddenPages.add(action.pageId);
      }
    }
  }

  const termMatches = (
    term: ConditionTerm,
    hiddenFields: ReadonlySet<string>,
    hiddenPages: ReadonlySet<string>
  ): boolean => {
    if (!term || typeof term.fieldId !== 'string') return false;
    const info = fieldInfo.get(term.fieldId);
    if (!info) return false;
    const raw =
      hiddenFields.has(term.fieldId) || hiddenPages.has(info.pageId)
        ? undefined // hidden = empty (§9.4)
        : responses[info.pageId]?.[term.fieldId];
    return evaluateTerm(term, info.type, raw);
  };

  const evaluateOnce = (
    hiddenFields: ReadonlySet<string>,
    hiddenPages: ReadonlySet<string>
  ): { fields: Set<string>; pages: Set<string> } => {
    const nextFields = new Set(defaultHiddenFields);
    const nextPages = new Set(defaultHiddenPages);
    const maxSkipTargetByTriggerPage = new Map<number, number>();
    const maxFieldSkipTargetByTrigger = new Map<number, number>();
    const skipToEndTriggers: number[] = [];

    for (const rule of activeRules) {
      const matched =
        rule.combinator === 'any'
          ? rule.terms.some((term) => termMatches(term, hiddenFields, hiddenPages))
          : rule.terms.every((term) => termMatches(term, hiddenFields, hiddenPages));
      if (!matched) continue;
      for (const action of rule.actions) {
        switch (action.type) {
          case 'showField':
            for (const id of expandGridTargets(action.fieldIds, gridChildIds)) nextFields.delete(id);
            break;
          case 'hideField':
            for (const id of expandGridTargets(action.fieldIds, gridChildIds)) nextFields.add(id);
            break;
          case 'showPage':
            nextPages.delete(action.pageId);
            break;
          case 'hidePage':
            nextPages.add(action.pageId);
            break;
          case 'skipToPage': {
            const targetIdx = pageOrderMap.get(action.pageId);
            if (targetIdx === undefined) break;
            let triggerIdx: number | undefined = undefined;
            for (const term of rule.terms) {
              if (!term || typeof term.fieldId !== 'string') continue;
              const info = fieldInfo.get(term.fieldId);
              if (!info) continue;
              const pIdx = pageOrderMap.get(info.pageId);
              if (pIdx !== undefined) {
                triggerIdx = triggerIdx === undefined ? pIdx : Math.max(triggerIdx, pIdx);
              }
            }
            if (triggerIdx !== undefined && targetIdx > triggerIdx) {
              const currentMax = maxSkipTargetByTriggerPage.get(triggerIdx);
              maxSkipTargetByTriggerPage.set(
                triggerIdx,
                currentMax === undefined ? targetIdx : Math.max(currentMax, targetIdx)
              );
            }
            break;
          }
          case 'skipToField': {
            const targetPos = fieldOrder.position.get(action.fieldId);
            const triggerPos = latestTriggerPosition(rule.terms, fieldOrder.position);
            if (targetPos !== undefined && triggerPos !== undefined && targetPos > triggerPos) {
              const currentMax = maxFieldSkipTargetByTrigger.get(triggerPos);
              maxFieldSkipTargetByTrigger.set(
                triggerPos,
                currentMax === undefined ? targetPos : Math.max(currentMax, targetPos)
              );
            }
            break;
          }
          case 'skipToEnd': {
            const triggerPos = latestTriggerPosition(rule.terms, fieldOrder.position);
            if (triggerPos !== undefined) skipToEndTriggers.push(triggerPos);
            break;
          }
          default:
            break;
        }
      }
    }

    // "End of form" hides everything after the trigger, so it is a skip whose target is past the last question/page.
    for (const triggerPos of skipToEndTriggers) {
      for (let k = triggerPos + 1; k < fieldOrder.ordered.length; k++) {
        const entry = fieldOrder.ordered[k];
        if (entry?.skippable) nextFields.add(entry.id);
      }
      for (const page of pagesSkippedToEnd(pages, fieldOrder, triggerPos)) nextPages.add(page.id);
    }

    // Skipped questions are hidden after every show/hide action ran, so a skip
    // beats a showField aimed into the range (same as skipToPage over showPage).
    for (const [triggerPos, targetPos] of maxFieldSkipTargetByTrigger) {
      for (let k = triggerPos + 1; k < targetPos; k++) {
        const entry = fieldOrder.ordered[k];
        if (entry?.skippable) nextFields.add(entry.id);
      }
    }

    for (const [triggerIdx, targetIdx] of maxSkipTargetByTriggerPage) {
      for (let k = triggerIdx + 1; k < targetIdx; k++) {
        const page = pages[k];
        if (page) {
          nextPages.add(page.id);
        }
      }
    }

    for (const [pageId, ids] of pageFieldIds) {
      if (ids.length > 0 && ids.every((id) => nextFields.has(id))) {
        nextPages.add(pageId);
      }
    }

    return { fields: nextFields, pages: nextPages };
  };

  type VisibilityState = { fields: Set<string>; pages: Set<string> };

  const stateSignature = (state: VisibilityState): string =>
    `${[...state.fields].sort().join('\u0001')}\u0002${[...state.pages].sort().join('\u0001')}`;

  // Iterate to a fixed point. Visibility states are finite so the trajectory
  // must revisit a state: a repeat of the previous state is stability, any
  // earlier repeat closes an oscillating show/hide cycle. Cycle policy: an
  // item (field/page) that oscillates anywhere within the cycle resolves to
  // VISIBLE; only items hidden in every cycle state stay hidden (intersection
  // of the cycle states). Prefer-visibility is resolved per item, so
  // independent cycles - whatever their phase - can never influence each
  // other's outcome. The safety cap scales with form size: a legitimate
  // cascade chain needs one iteration per chained rule, so it can only be hit
  // by adversarial rule sets, in which case the last computed state returns.
  let current: VisibilityState = {
    fields: new Set(defaultHiddenFields),
    pages: new Set(defaultHiddenPages),
  };
  const seenIndex = new Map<string, number>([[stateSignature(current), 0]]);
  const history: VisibilityState[] = [current];
  const maxIterations = activeRules.length + fieldInfo.size + pageFieldIds.size + 2;
  for (let i = 0; i < maxIterations; i++) {
    const next = evaluateOnce(current.fields, current.pages);
    const signature = stateSignature(next);
    const firstSeenAt = seenIndex.get(signature);
    if (firstSeenAt !== undefined) {
      const cycle = history.slice(firstSeenAt);
      current = {
        // Fields: intersection → prefer VISIBLE (contradictory rules = misconfiguration)
        fields: new Set(
          [...next.fields].filter((id) => cycle.every((s) => s.fields.has(id)))
        ),
        // Pages: union → prefer HIDDEN (self-hiding page rule is intentional)
        pages: new Set(cycle.flatMap((s) => [...s.pages])),
      };
      break;
    }
    seenIndex.set(signature, history.length);
    history.push(next);
    current = next;
  }

  // Compute requiredOverrides: evaluate active rules' requireField/unrequireField
  // actions in list order. Last matched rule wins per field. Hidden fields NEVER
  // end up required (hidden-beats-required invariant).
  const requiredOverrides = new Map<string, boolean>();
  for (const rule of activeRules) {
    const matched =
      rule.combinator === 'any'
        ? rule.terms.some((term) => termMatches(term, current.fields, current.pages))
        : rule.terms.every((term) => termMatches(term, current.fields, current.pages));
    if (!matched) continue;
    for (const action of rule.actions) {
      if (action.type === 'requireField') {
        for (const id of action.fieldIds) {
          if (fieldInfo.has(id)) requiredOverrides.set(id, true);
        }
      } else if (action.type === 'unrequireField') {
        for (const id of action.fieldIds) {
          if (fieldInfo.has(id)) requiredOverrides.set(id, false);
        }
      }
    }
  }

  // Hidden-beats-required: strip any override for hidden fields
  for (const fieldId of current.fields) {
    requiredOverrides.delete(fieldId);
  }

  return { hiddenFieldIds: current.fields, hiddenPageIds: current.pages, requiredOverrides };
};

export interface ConditionCycle {
  ruleIds: string[];
}

/**
 * Detects circular dependencies (strongly-connected components with ≥1 edge)
 * among active conditional rules.
 *
 * Rule R depends on field F if F is in R.terms.
 * Rule R affects field G / page P via its actions (page actions affect all non-deleted fields on that page).
 * An edge R1 -> R2 exists when R1 affects a field R2 depends on.
 * Reports strongly-connected components with ≥1 edge (self-loops count: a rule whose action affects its own trigger).
 * Disabled rules (enabled === false) and invalid rules are excluded.
 */
export const detectConditionCycles = (
  rules: ConditionalRule[] | null | undefined,
  schema?: { pages?: FormPage[] }
): ConditionCycle[] => {
  if (!Array.isArray(rules) || rules.length === 0) return [];

  // 1. Build map of pageId -> set of non-deleted fieldIds, and fieldId -> pageId
  const pageFieldMap = new Map<string, string[]>();
  const fieldPageMap = new Map<string, string>();
  const pageOrderMap = new Map<string, number>();

  const pages = schema?.pages ?? [];
  const gridChildIds = collectGridChildIds(pages);
  const fieldOrder = buildFieldOrder(pages);
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    pageOrderMap.set(page.id, i);
    const fieldIds: string[] = [];
    for (const field of page.fields ?? []) {
      if (field.deleted) continue;
      if (!isLayoutField(field)) fieldIds.push(field.id);
      fieldPageMap.set(field.id, page.id);
    }
    pageFieldMap.set(page.id, fieldIds);
  }

  // 2. Filter active rules
  const activeRules = rules.filter(
    (rule): rule is ConditionalRule =>
      !!rule &&
      typeof rule === 'object' &&
      rule.enabled === true &&
      Array.isArray(rule.terms) &&
      rule.terms.length > 0 &&
      Array.isArray(rule.actions) &&
      rule.actions.some(isWellFormedAction)
  );

  if (activeRules.length === 0) return [];

  // 3. For each active rule, determine dependsOnFields & affectedFields
  const ruleDependsOn = activeRules.map((rule) => {
    const set = new Set<string>();
    for (const term of rule.terms) {
      if (term && typeof term.fieldId === 'string' && term.fieldId.length > 0) {
        set.add(term.fieldId);
      }
    }
    return set;
  });

  const ruleAffects = activeRules.map((rule) => {
    const set = new Set<string>();
    for (const action of rule.actions) {
      if (!isWellFormedAction(action)) continue;
      if (action.type === 'showField' || action.type === 'hideField' || action.type === 'requireField' || action.type === 'unrequireField') {
        const isVisibility = action.type === 'showField' || action.type === 'hideField';
        const targets = isVisibility ? expandGridTargets(action.fieldIds, gridChildIds) : action.fieldIds;
        for (const fid of targets) {
          if (typeof fid === 'string' && fid.length > 0) {
            set.add(fid);
          }
        }
      } else if (action.type === 'showPage' || action.type === 'hidePage') {
        const fieldsOnPage = pageFieldMap.get(action.pageId);
        if (fieldsOnPage) {
          for (const fid of fieldsOnPage) set.add(fid);
        }
      } else if (action.type === 'skipToField') {
        const targetPos = fieldOrder.position.get(action.fieldId);
        const triggerPos = latestTriggerPosition(rule.terms, fieldOrder.position);
        if (targetPos !== undefined && triggerPos !== undefined && targetPos > triggerPos) {
          for (let k = triggerPos + 1; k < targetPos; k++) {
            const entry = fieldOrder.ordered[k];
            if (entry?.skippable) set.add(entry.id);
          }
        }
      } else if (action.type === 'skipToEnd') {
        const triggerPos = latestTriggerPosition(rule.terms, fieldOrder.position);
        if (triggerPos !== undefined) {
          for (let k = triggerPos + 1; k < fieldOrder.ordered.length; k++) {
            const entry = fieldOrder.ordered[k];
            if (entry?.skippable) set.add(entry.id);
          }
          for (const page of pagesSkippedToEnd(pages, fieldOrder, triggerPos)) {
            for (const fid of pageFieldMap.get(page.id) ?? []) set.add(fid);
          }
        }
      } else if (action.type === 'skipToPage') {
        const targetIdx = pageOrderMap.get(action.pageId);
        let triggerIdx: number | undefined = undefined;
        for (const term of rule.terms) {
          if (!term || typeof term.fieldId !== 'string') continue;
          const pId = fieldPageMap.get(term.fieldId);
          if (pId !== undefined) {
            const pIdx = pageOrderMap.get(pId);
            if (pIdx !== undefined) {
              triggerIdx = triggerIdx === undefined ? pIdx : Math.max(triggerIdx, pIdx);
            }
          }
        }
        if (targetIdx !== undefined && triggerIdx !== undefined && targetIdx > triggerIdx) {
          for (let k = triggerIdx + 1; k < targetIdx; k++) {
            const intermediatePage = pages[k];
            if (intermediatePage) {
              const fieldsOnPage = pageFieldMap.get(intermediatePage.id);
              if (fieldsOnPage) {
                for (const fid of fieldsOnPage) set.add(fid);
              }
            }
          }
        } else if (action.pageId) {
          const fieldsOnPage = pageFieldMap.get(action.pageId);
          if (fieldsOnPage) {
            for (const fid of fieldsOnPage) set.add(fid);
          }
        }
      }
    }
    return set;
  });

  // 4. Build graph edges
  const n = activeRules.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const selfLoops = new Set<number>();

  for (let i = 0; i < n; i++) {
    const affects = ruleAffects[i];
    for (let j = 0; j < n; j++) {
      const depends = ruleDependsOn[j];
      let hasEdge = false;
      for (const fieldId of affects) {
        if (depends.has(fieldId)) {
          hasEdge = true;
          break;
        }
      }
      if (hasEdge) {
        adj[i].push(j);
        if (i === j) {
          selfLoops.add(i);
        }
      }
    }
  }

  // 5. Find SCCs using Tarjan's algorithm
  let index = 0;
  const indices = new Map<number, number>();
  const lowlink = new Map<number, number>();
  const onStack = new Map<number, boolean>();
  const stack: number[] = [];
  const rawSCCs: number[][] = [];

  function strongConnect(u: number) {
    indices.set(u, index);
    lowlink.set(u, index);
    index++;
    stack.push(u);
    onStack.set(u, true);

    for (const v of adj[u]) {
      if (!indices.has(v)) {
        strongConnect(v);
        lowlink.set(u, Math.min(lowlink.get(u)!, lowlink.get(v)!));
      } else if (onStack.get(v)) {
        lowlink.set(u, Math.min(lowlink.get(u)!, indices.get(v)!));
      }
    }

    if (lowlink.get(u) === indices.get(u)) {
      const scc: number[] = [];
      let popDone = false;
      while (!popDone) {
        const w = stack.pop()!;
        onStack.set(w, false);
        scc.push(w);
        if (w === u) popDone = true;
      }
      rawSCCs.push(scc);
    }
  }

  for (let i = 0; i < n; i++) {
    if (!indices.has(i)) {
      strongConnect(i);
    }
  }

  // 6. Filter SCCs with >= 1 edge: scc.length > 1 OR (scc.length === 1 && selfLoops.has(scc[0]))
  const cycles: ConditionCycle[] = [];
  for (const scc of rawSCCs) {
    if (scc.length > 1 || (scc.length === 1 && selfLoops.has(scc[0]))) {
      scc.sort((a, b) => a - b);
      const ruleIds = scc.map((idx) => activeRules[idx].id);
      cycles.push({ ruleIds });
    }
  }

  // Sort cycles by min rule index in original activeRules array
  cycles.sort((a, b) => {
    const minA = Math.min(...a.ruleIds.map((id) => activeRules.findIndex((r) => r.id === id)));
    const minB = Math.min(...b.ruleIds.map((id) => activeRules.findIndex((r) => r.id === id)));
    return minA - minB;
  });

  return cycles;
};
