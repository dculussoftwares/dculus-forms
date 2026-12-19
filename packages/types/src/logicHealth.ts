/**
 * Whole-form conditional-logic health: dangling references, loops, backward
 * references and fields no rule can ever show.
 *
 * Pure and shared: the builder's Logic tab (form-app `useLogicHealth`) and the
 * AI chat's `listConditionRules` tool (backend) read the same problems from the
 * same code, so the assistant explains exactly what the Logic tab badges.
 *
 * Pages may be class instances (builder) or plain JSON (backend Y.js snapshot);
 * only `id`, `type`, `options` and `deleted` are read.
 */

import type { FormPage } from './index.js';
import { detectConditionCycles, getActionFieldIds, type ConditionOperator, type ConditionalRule } from './conditions.js';

// Choice fields whose condition value must be one of the field's options.
const OPTION_VALUE_TYPES = new Set([
  'select_field',
  'radio_field',
  'checkbox_field',
  'image_choice_field',
  'ranking_field',
]);

/** True when a term on this field type compares against one of the field's options. */
export const isOptionValueTerm = (fieldType: unknown, operator: ConditionOperator): boolean =>
  operator !== 'isEmpty' &&
  operator !== 'isFilled' &&
  OPTION_VALUE_TYPES.has(String(fieldType ?? '').toLowerCase());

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
 * Detects dangling references (deleted fields/pages, renamed options). The
 * evaluator already treats these as inert; this only surfaces them.
 */
export const checkRuleReferences = (
  rule: ConditionalRule,
  pages: readonly FormPage[]
): RuleReferenceCheck => {
  const fieldsById = new Map<string, FormPage['fields'][number]>();
  const pageIds = new Set<string>();
  pages.forEach((page) => {
    pageIds.add(page.id);
    (page.fields ?? []).forEach((field) => fieldsById.set(field.id, field));
  });

  const missingTermFieldIds: string[] = [];
  const staleOptionValues: Array<{ fieldId: string; value: string }> = [];
  for (const term of rule.terms) {
    const field = fieldsById.get(term.fieldId);
    if (!field) {
      missingTermFieldIds.push(term.fieldId);
      continue;
    }
    if (typeof term.value === 'string' && isOptionValueTerm(field.type, term.operator)) {
      const options = (field as { options?: unknown }).options;
      const list = Array.isArray(options) ? options.map(String) : [];
      if (!list.includes(term.value)) {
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
    } else if (action.type !== 'skipToEnd' && !pageIds.has(action.pageId)) {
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
 * fields (e.g. Page 1 depends on a Page 3 answer). Warn-only; skip actions are
 * excluded because the evaluator already enforces them forward-only.
 */
export const checkBackwardReference = (
  rule: ConditionalRule,
  pages: readonly FormPage[]
): BackwardReferenceCheck => {
  const pageIndexByFieldId = new Map<string, number>();
  const pageIndexByPageId = new Map<string, number>();
  pages.forEach((page, index) => {
    pageIndexByPageId.set(page.id, index);
    (page.fields ?? []).forEach((field) => pageIndexByFieldId.set(field.id, index));
  });

  const triggerPageIndexes = rule.terms
    .map((term) => pageIndexByFieldId.get(term.fieldId))
    .filter((index): index is number => index !== undefined);
  if (triggerPageIndexes.length === 0) {
    return { hasBackwardReference: false, triggerPageIndex: null, earliestTargetPageIndex: null };
  }
  // The rule only takes effect once its LATEST-page trigger is answered.
  const triggerPageIndex = Math.max(...triggerPageIndexes);

  const targetPageIndexes: number[] = [];
  for (const action of rule.actions) {
    if (action.type === 'skipToPage' || action.type === 'skipToField' || action.type === 'skipToEnd') continue;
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

export type LogicIssueKind =
  | 'brokenReference'
  | 'circular'
  | 'backwardReference'
  | 'backwardSkip'
  | 'unreachableField'
  | 'duplicateRule';

/**
 * Flags a skip action that does not jump forward (to its own page or an earlier one).
 * The evaluator ignores such skips, so the rule silently does nothing.
 */
export const checkBackwardSkip = (
  rule: ConditionalRule,
  pages: readonly FormPage[]
): boolean => {
  const pageIndexByPageId = new Map<string, number>();
  // Flat question order, so a skipToField inside one page compares by position
  const positionByFieldId = new Map<string, number>();
  let position = 0;
  pages.forEach((page, index) => {
    pageIndexByPageId.set(page.id, index);
    (page.fields ?? []).forEach((field) => positionByFieldId.set(field.id, position++));
  });

  const triggerPageIndexes: number[] = [];
  const triggerPositions: number[] = [];
  pages.forEach((page, index) =>
    (page.fields ?? []).forEach((field) => {
      if (!rule.terms.some((term) => term.fieldId === field.id)) return;
      triggerPageIndexes.push(index);
      triggerPositions.push(positionByFieldId.get(field.id) ?? 0);
    })
  );
  if (triggerPageIndexes.length === 0) return false;
  const triggerPage = Math.max(...triggerPageIndexes);
  const triggerPosition = Math.max(...triggerPositions);

  return rule.actions.some((action) => {
    if (action.type === 'skipToPage') {
      const target = pageIndexByPageId.get(action.pageId);
      return target !== undefined && target <= triggerPage;
    }
    if (action.type === 'skipToField') {
      const target = positionByFieldId.get(action.fieldId);
      return target !== undefined && target <= triggerPosition;
    }
    return false;
  });
};

/** Canonical text of a rule's meaning, ignoring its id, enabled flag and the order of terms/actions. */
const ruleSignature = (rule: ConditionalRule): string => {
  const term = (t: ConditionalRule['terms'][number]) =>
    JSON.stringify([
      t.fieldId,
      t.operator,
      Array.isArray(t.value) ? [...t.value].sort() : (t.value ?? null),
      t.valueTo ?? null,
    ]);
  const action = (a: ConditionalRule['actions'][number]) =>
    JSON.stringify(
      'fieldIds' in a
        ? [a.type, [...a.fieldIds].sort()]
        : a.type === 'skipToField'
          ? [a.type, a.fieldId]
          : [a.type, (a as { pageId?: string }).pageId ?? null]
    );
  return JSON.stringify([
    rule.combinator,
    rule.terms.map(term).sort(),
    rule.actions.map(action).sort(),
  ]);
};

export interface LogicIssue {
  kind: LogicIssueKind;
  /** Rules implicated — clicking an issue selects the first of these. */
  ruleIds: string[];
  /** Specifics resolved by the caller into a message. */
  detail: {
    missingFieldIds?: string[];
    missingPageIds?: string[];
    staleOptionValues?: Array<{ fieldId: string; value: string }>;
    fieldId?: string;
  };
}

export interface LogicHealth {
  issues: LogicIssue[];
  /** Rule ids with at least one issue. */
  ruleIdsWithIssues: Set<string>;
  circularRuleIds: Set<string>;
  disabledCount: number;
  enabledCount: number;
}

const collectLiveFieldIds = (pages: readonly FormPage[]): Set<string> => {
  const live = new Set<string>();
  pages.forEach((page) =>
    (page.fields ?? []).forEach((field) => {
      // `deleted` fields are skipped by the evaluator, so they are not live.
      if (!field.deleted) live.add(field.id);
    })
  );
  return live;
};

/**
 * Whether a rule can never match, mirroring the evaluator's combinator handling:
 * an `all` rule is dead as soon as ONE term is dangling, an `any` rule only
 * when every term is.
 */
const ruleCanNeverMatch = (rule: ConditionalRule, liveFieldIds: Set<string>): boolean => {
  if (rule.terms.length === 0) return false;
  const dangling = (term: { fieldId: string }) => !liveFieldIds.has(term.fieldId);
  return rule.combinator === 'all' ? rule.terms.some(dangling) : rule.terms.every(dangling);
};

export interface RuleCleanup {
  /** The rule with every dangling term and action target stripped out. */
  rule: ConditionalRule;
  /** True when stripping leaves nothing evaluable, so deleting is the only sensible repair. */
  wouldBeEmpty: boolean;
}

/**
 * Removes references to fields and pages that no longer exist. Deleting a field
 * deliberately does not cascade to rules (collab-unsafe), so this computes the
 * repair the author can apply in one action.
 */
export const cleanupRuleReferences = (
  rule: ConditionalRule,
  pages: readonly FormPage[]
): RuleCleanup => {
  const liveFieldIds = collectLiveFieldIds(pages);
  const livePageIds = new Set(pages.map((page) => page.id));

  const terms = rule.terms.filter((term) => liveFieldIds.has(term.fieldId));
  const actions = rule.actions
    .map((action) =>
      'fieldIds' in action
        ? { ...action, fieldIds: action.fieldIds.filter((id) => liveFieldIds.has(id)) }
        : action
    )
    .filter((action) => {
      if (action.type === 'skipToField') return liveFieldIds.has(action.fieldId);
      if ('fieldIds' in action) return action.fieldIds.length > 0;
      // Action shapes from newer clients carry no pageId and are kept untouched.
      const pageId = (action as { pageId?: unknown }).pageId;
      return typeof pageId === 'string' ? livePageIds.has(pageId) : true;
    });

  return {
    rule: { ...rule, terms, actions },
    wouldBeEmpty: terms.length === 0 || actions.length === 0,
  };
};

/** Every logic problem in the form, composed from the evaluator's own primitives. */
export const computeLogicHealth = (
  conditions: readonly ConditionalRule[],
  pages: readonly FormPage[]
): LogicHealth => {
  const liveFieldIds = collectLiveFieldIds(pages);
  const issues: LogicIssue[] = [];

  // 1. Dangling references, per rule.
  for (const rule of conditions) {
    const references = checkRuleReferences(rule, pages);
    if (references.hasBrokenReferences) {
      issues.push({
        kind: 'brokenReference',
        ruleIds: [rule.id],
        detail: {
          missingFieldIds: [...references.missingTermFieldIds, ...references.missingActionFieldIds],
          missingPageIds: references.missingActionPageIds,
          staleOptionValues: references.staleOptionValues,
        },
      });
    }
  }

  // 2. Cycles, once per strongly-connected component.
  const cycles = detectConditionCycles([...conditions], { pages: [...pages] });
  const circularRuleIds = new Set(cycles.flatMap((cycle) => cycle.ruleIds));
  for (const cycle of cycles) {
    issues.push({ kind: 'circular', ruleIds: cycle.ruleIds, detail: {} });
  }

  // 3. Action targets an earlier page than the answer it depends on.
  for (const rule of conditions) {
    if (checkBackwardReference(rule, pages).hasBackwardReference) {
      issues.push({ kind: 'backwardReference', ruleIds: [rule.id], detail: {} });
    }
  }

  // 3b. Skip actions that do not jump forward are ignored by the evaluator
  for (const rule of conditions) {
    if (checkBackwardSkip(rule, pages)) {
      issues.push({ kind: 'backwardSkip', ruleIds: [rule.id], detail: {} });
    }
  }

  // 3c. Identical rules (same trigger and effect) are redundant and usually a copy-paste slip
  const idsBySignature = new Map<string, string[]>();
  for (const rule of conditions) {
    if (rule.terms.length === 0 || rule.actions.length === 0) continue;
    const signature = ruleSignature(rule);
    idsBySignature.set(signature, [...(idsBySignature.get(signature) ?? []), rule.id]);
  }
  for (const ruleIds of idsBySignature.values()) {
    if (ruleIds.length > 1) issues.push({ kind: 'duplicateRule', ruleIds, detail: {} });
  }

  // 4. Permanently invisible fields: a `showField` target is hidden by default,
  //    so if every enabled rule that would show it can never match, nobody sees it.
  const enabledRules = conditions.filter((rule) => rule.enabled);
  const defaultHidden = new Map<string, string[]>();
  for (const rule of enabledRules) {
    for (const action of rule.actions) {
      if (action.type !== 'showField') continue;
      for (const fieldId of action.fieldIds) {
        defaultHidden.set(fieldId, [...(defaultHidden.get(fieldId) ?? []), rule.id]);
      }
    }
  }
  const satisfiableRuleIds = new Set(
    enabledRules.filter((rule) => !ruleCanNeverMatch(rule, liveFieldIds)).map((rule) => rule.id)
  );
  for (const [fieldId, ruleIds] of defaultHidden) {
    if (!liveFieldIds.has(fieldId)) continue; // already covered by brokenReference
    if (ruleIds.some((ruleId) => satisfiableRuleIds.has(ruleId))) continue;
    issues.push({ kind: 'unreachableField', ruleIds, detail: { fieldId } });
  }

  const ruleIdsWithIssues = new Set(issues.flatMap((issue) => issue.ruleIds));
  const disabledCount = conditions.filter((rule) => !rule.enabled).length;

  return {
    issues,
    ruleIdsWithIssues,
    circularRuleIds,
    disabledCount,
    enabledCount: conditions.length - disabledCount,
  };
};
