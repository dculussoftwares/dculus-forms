/**
 * AI chat tools for conditional logic (show/hide/require/skip rules).
 *
 * Rules are part of the form document, so new and changed rules apply at once and can be undone
 * like any other edit; only deleting a rule asks the user first. Field and page references are
 * resolved by label/title or id, and every rule passes `conditionalRuleSchema` and
 * `sanitizeConditions` before it leaves this module.
 */
import { tool } from 'ai';
import { z } from 'zod';
import {
  cleanupRuleReferences,
  computeLogicHealth,
  conditionalRuleSchema,
  encodeMatrixPair,
  getYesNoLabels,
  isLayoutField,
  normalizeMatrixConfig,
  normalizeTimeValue,
  sanitizeConditions,
  type ConditionOperator,
  type ConditionalRule,
  type FormPage,
} from '@dculus/types';
import { findFieldByReference, normalizeUnicodeLabel } from '@dculus/utils';

const CONDITION_OPERATORS_BY_TYPE: Record<string, readonly ConditionOperator[]> = {
  text_input_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  text_area_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  email_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  phone_number_field: ['equals', 'notEquals', 'startsWith', 'isEmpty', 'isFilled'],
  number_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  rating_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  date_field: ['equals', 'notEquals', 'before', 'after', 'between', 'isEmpty', 'isFilled'],
  select_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  radio_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  checkbox_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  file_upload_field: ['isEmpty', 'isFilled'],
  hidden_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  url_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  time_field: ['equals', 'notEquals', 'before', 'after', 'isEmpty', 'isFilled'],
  yes_no_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  slider_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  image_choice_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  signature_field: ['isEmpty', 'isFilled'],
  // "row X is Y": the value names a row and a column (see upsertConditionRule)
  matrix_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  // Address: text rules on the whole address as one line; ranking: choice rules on the top-ranked option
  address_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  ranking_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
};

/** Normalise a stored field type string to lowercase for map lookups (e.g. 'TEXT_INPUT_FIELD' → 'text_input_field'). */
const normalizeFieldType = (type: unknown): string => String(type ?? '').toLowerCase();
/** Normalise a label or title to lowercase alphanumeric words for fuzzy comparison. */
const normalizeLabel = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type MatrixItem = { id: string; label: string };

/** The one item whose label equals `text`: exact (case-insensitive) first, then Unicode-normalised; null when none or ambiguous. */
const findUniqueMatrixItem = (items: MatrixItem[], text: string): MatrixItem | null => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const exact = items.filter((item) => item.label.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase());
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const wanted = normalizeUnicodeLabel(trimmed);
  if (wanted === '') return null;
  const loose = items.filter((item) => normalizeUnicodeLabel(item.label) === wanted);
  return loose.length === 1 ? loose[0] : null;
};

/**
 * Parses "<row label>: <column label>". Row labels may themselves contain ':', so each row is
 * tried as a `label + ':'` prefix, longest first.
 */
export const resolveMatrixConditionLabels = (
  config: { rows: MatrixItem[]; columns: MatrixItem[] },
  text: string
): { row: MatrixItem | null; column: MatrixItem | null } => {
  const candidates = [...config.rows].sort((a, b) => b.label.length - a.label.length);
  for (const row of candidates) {
    const prefix = `${row.label.trim()}:`;
    if (!text.trim().toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase())) continue;
    const column = findUniqueMatrixItem(config.columns, text.trim().slice(prefix.length));
    const unique = findUniqueMatrixItem(config.rows, row.label);
    if (column && unique?.id === row.id) return { row, column };
  }
  // Fallback for loosely-written rows (case, punctuation, other scripts): split at each ':'.
  const trimmed = text;
  for (let at = trimmed.indexOf(':'); at >= 0; at = trimmed.indexOf(':', at + 1)) {
    const row = findUniqueMatrixItem(config.rows, trimmed.slice(0, at));
    const column = findUniqueMatrixItem(config.columns, trimmed.slice(at + 1));
    if (row && column) return { row, column };
  }
  return { row: null, column: null };
};

/** Resolve an AI-supplied field label (or id) without ever guessing a weak match. */
export function resolveField(schema: { pages: any[] }, reference: string): any | null {
  // Layout fields have no label; `wanted.includes('')` would otherwise match any reference
  const fields = (schema.pages ?? [])
    .flatMap((page: any) => page.fields ?? [])
    .filter((field: any) => !isLayoutField(field));
  return findFieldByReference(fields, reference);
}

/** What a condition rule is made of, as the AI writes it: labels or ids, resolved by resolveConditionRule. */
const conditionRuleInputSchema = z.object({
  combinator: z.enum(['any', 'all']),
  terms: z.array(z.object({
    field: z.string().min(1).describe('Label or id'),
    operator: z.enum(['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled', 'lessThan', 'greaterThan', 'lessThanOrEqual', 'greaterThanOrEqual', 'before', 'after', 'between']),
    value: z.union([z.string(), z.number(), z.array(z.string())]).optional().describe('One value, never a list: exact option text, YYYY-MM-DD, HH:mm, yes/no, or "<row>: <column>" for a matrix'),
    valueTo: z.union([z.string(), z.number()]).optional().describe('between: inclusive upper bound'),
  })).min(1),
  actions: z.array(z.union([
    z.object({
      type: z.literal('setFieldVisibility'),
      fields: z.array(z.string().min(1)).min(1),
      defaultState: z.enum(['hidden', 'visible']),
    }),
    z.object({ type: z.enum(['requireField', 'unrequireField']), fields: z.array(z.string().min(1)).min(1) }),
    z.object({
      type: z.literal('setPageVisibility'),
      page: z.string().min(1).describe('Title or id'),
      defaultState: z.enum(['hidden', 'visible']),
    }),
    z.object({ type: z.literal('skipToPage'), page: z.string().min(1) }),
    z.object({ type: z.literal('skipToField'), field: z.string().min(1) }),
    z.object({ type: z.literal('skipToEnd') }),
  ])).min(1),
});

type ConditionRuleInput = z.infer<typeof conditionRuleInputSchema>;

/**
 * Resolves an AI-written condition (labels or ids) into one validated, sanitised ConditionalRule.
 * Shared by upsertConditionRule (new rule) and changeConditionRule 'replace' (keeps the id),
 * so both validate operators, option values, dates, times and skip targets the same way.
 */
export function resolveConditionRule(
  workingSchema: { pages: any[] },
  { combinator, terms, actions }: ConditionRuleInput,
  options: { id?: string; enabled?: boolean } = {}
): { rule: ConditionalRule } | { error: string } {
  const resolvedTerms = [] as ConditionalRule['terms'];
  for (const term of terms) {
    const field = resolveField(workingSchema, term.field);
    if (!field) return { error: `I couldn't find a unique field matching "${term.field}". Please use the exact field label.` };
    const allowed = CONDITION_OPERATORS_BY_TYPE[normalizeFieldType(field.type)];
    if (!allowed) return { error: `"${field.label ?? term.field}" is a display-only or unsupported field and cannot trigger a condition.` };
    if (!allowed.includes(term.operator)) return { error: `"${term.operator}" is not valid for the ${field.label ?? term.field} field. Choose an operator supported by its field type.` };

    // The evaluator (conditions.ts) never reads array values for ANY field type — every
    // operator (equals/contains/lessThan/etc.) coerces a term value that isn't a plain
    // string/number to null and the term silently never matches. A rule built from an
    // array value would look configured but never fire, so reject it outright rather
    // than accepting a value shape nothing can evaluate.
    if (Array.isArray(term.value)) {
      return { error: `A condition value must be a single value, not a list. Choose one option for "${field.label ?? term.field}".` };
    }

    let resolvedValue = term.value;
    const fieldTypeToken = normalizeFieldType(field.type);
    // A time comparison with no value never matches (conditions.ts), so it would be a dead rule
    if (fieldTypeToken === 'time_field' && term.operator !== 'isEmpty' && term.operator !== 'isFilled'
      && (resolvedValue === undefined || String(resolvedValue).trim() === '')) {
      return { error: `"${term.operator}" needs a 24-hour time like 14:30 for "${field.label ?? term.field}".` };
    }
    if (resolvedValue !== undefined && ['select_field', 'radio_field', 'checkbox_field', 'image_choice_field', 'ranking_field'].includes(fieldTypeToken)) {
      const options = ((field.options ?? []) as unknown[]).map(String);
      const wantedText = String(resolvedValue);
      const uniqueMatch = (normalize: (value: string) => string) => {
        const wanted = normalize(wantedText);
        if (wanted === '') return undefined;
        const found = options.filter((option) => normalize(option) === wanted);
        return found.length === 1 ? found[0] : undefined;
      };
      // Exact first, then forgiving; the Unicode pass keeps non-Latin labels distinct
      const match =
        options.find((option) => option === wantedText) ??
        uniqueMatch(normalizeLabel) ??
        uniqueMatch(normalizeUnicodeLabel);
      if (!match) return { error: `"${String(resolvedValue)}" is not one of the options for "${field.label ?? term.field}" (${options.join(', ')}).` };
      resolvedValue = match;
    } else if (resolvedValue !== undefined && (fieldTypeToken === 'number_field' || fieldTypeToken === 'rating_field' || fieldTypeToken === 'slider_field')) {
      // evaluateNumberTerm silently treats a non-finite value as "never matches" —
      // catch a non-numeric string here instead of creating a dead rule.
      const num = typeof resolvedValue === 'number' ? resolvedValue : Number(resolvedValue);
      if (!Number.isFinite(num)) return { error: `"${String(resolvedValue)}" is not a valid number for "${field.label ?? term.field}".` };
      resolvedValue = num;
    } else if (resolvedValue !== undefined && fieldTypeToken === 'time_field') {
      // Stored times are zero-padded 24-hour "HH:mm" strings compared as text (conditions.ts)
      const time = normalizeTimeValue(String(resolvedValue));
      if (!time) return { error: `"${String(resolvedValue)}" must be a 24-hour time like 14:30 for "${field.label ?? term.field}".` };
      resolvedValue = time;
    } else if (resolvedValue !== undefined && fieldTypeToken === 'yes_no_field') {
      // The stored answer is 'yes' or 'no', never the button label or a boolean
      const wanted = normalizeUnicodeLabel(String(resolvedValue));
      const labels = getYesNoLabels(field);
      const yesWords = ['yes', 'true', normalizeUnicodeLabel(labels.yes)];
      const noWords = ['no', 'false', normalizeUnicodeLabel(labels.no)];
      if (wanted === '') return { error: `"${String(resolvedValue)}" must be yes or no for "${field.label ?? term.field}".` };
      if (yesWords.includes(wanted) && !noWords.includes(wanted)) resolvedValue = 'yes';
      else if (noWords.includes(wanted) && !yesWords.includes(wanted)) resolvedValue = 'no';
      else return { error: `"${String(resolvedValue)}" must be yes or no for "${field.label ?? term.field}".` };
    } else if (resolvedValue !== undefined && fieldTypeToken === 'matrix_field') {
      // "row X is Y": the model writes "<row label>: <column label>"; the stored rule is `rowId:columnId`
      const config = normalizeMatrixConfig(field);
      const { row, column } = resolveMatrixConditionLabels(config, String(resolvedValue));
      if (!row || !column) {
        return { error: `Use "<row>: <column>" for "${field.label ?? term.field}". Rows: ${config.rows.map((r) => r.label).join(', ')}. Columns: ${config.columns.map((c) => c.label).join(', ')}.` };
      }
      resolvedValue = encodeMatrixPair(row.id, column.id);
    } else if (resolvedValue !== undefined && fieldTypeToken === 'date_field') {
      // Stored dates are plain 'YYYY-MM-DD' strings compared lexicographically
      // (conditions.ts evaluateDateTerm) — any other format never matches.
      const isoMatch = /^\d{4}-\d{2}-\d{2}/.exec(String(resolvedValue));
      if (!isoMatch) return { error: `"${String(resolvedValue)}" must be a date in YYYY-MM-DD format for "${field.label ?? term.field}".` };
      resolvedValue = isoMatch[0];
    }

    // "between" needs both bounds, in the same shape the evaluator reads (finite numbers / YYYY-MM-DD)
    let resolvedValueTo: string | number | undefined;
    if (term.operator === 'between') {
      const label = field.label ?? term.field;
      if (resolvedValue === undefined || String(resolvedValue).trim() === '' || term.valueTo === undefined || String(term.valueTo).trim() === '') {
        return { error: `"between" needs both a lower bound (value) and an upper bound (valueTo) for "${label}".` };
      }
      if (fieldTypeToken === 'date_field') {
        const isoTo = /^\d{4}-\d{2}-\d{2}/.exec(String(term.valueTo));
        if (!isoTo) return { error: `"${String(term.valueTo)}" must be a date in YYYY-MM-DD format for "${label}".` };
        resolvedValueTo = isoTo[0];
      } else {
        const numTo = typeof term.valueTo === 'number' ? term.valueTo : Number(term.valueTo);
        if (!Number.isFinite(numTo)) return { error: `"${String(term.valueTo)}" is not a valid number for "${label}".` };
        resolvedValueTo = numTo;
      }
    }

    resolvedTerms.push({
      fieldId: field.id,
      operator: term.operator,
      ...(resolvedValue !== undefined && { value: resolvedValue }),
      ...(resolvedValueTo !== undefined && { valueTo: resolvedValueTo }),
    });
  }

  const resolvedActions: ConditionalRule['actions'] = [];
  for (const action of actions) {
    if (action.type === 'setFieldVisibility') {
      const fieldIds: string[] = [];
      for (const reference of action.fields) {
        const field = resolveField(workingSchema, reference);
        if (!field) return { error: `I couldn't find a unique target field matching "${reference}". Please use the exact field label.` };
        fieldIds.push(field.id);
      }
      // defaultState 'hidden' means the target is hidden until a showField rule matches;
      // 'visible' means it's shown until a hideField rule matches — see conditions.ts
      // evaluateConditions doc comment. The model states the outcome it wants (defaultState);
      // this is the single place that maps it to the actual stored action type, removing the
      // show/hide-verb judgement call that was previously left to the model and was the
      // dominant source of backwards ("hide unless") rules.
      resolvedActions.push({ type: action.defaultState === 'hidden' ? 'showField' : 'hideField', fieldIds });
    } else if (action.type === 'skipToEnd') {
      resolvedActions.push({ type: 'skipToEnd' });
    } else if (action.type === 'skipToField') {
      const field = resolveField(workingSchema, action.field);
      if (!field) return { error: `I couldn't find a unique target field matching "${action.field}". Please use the exact field label.` };
      // The evaluator ignores a target that is not after the trigger (the latest term field),
      // so refuse it here instead of proposing a rule that silently does nothing
      const order = (workingSchema.pages ?? [])
        .flatMap((page: any) => page.fields ?? [])
        .filter((candidate: any) => !candidate.deleted)
        .map((candidate: any) => candidate.id as string);
      const triggerPos = Math.max(...resolvedTerms.map((term) => order.indexOf(term.fieldId)));
      if (order.indexOf(field.id) <= triggerPos) {
        return { error: `"${action.field}" must come after the question the rule checks. Pick a later question to skip to.` };
      }
      resolvedActions.push({ type: 'skipToField', fieldId: field.id });
    } else if ('fields' in action) {
      const fieldIds: string[] = [];
      for (const reference of action.fields) {
        const field = resolveField(workingSchema, reference);
        if (!field) return { error: `I couldn't find a unique target field matching "${reference}". Please use the exact field label.` };
        fieldIds.push(field.id);
      }
      resolvedActions.push({ type: action.type, fieldIds });
    } else {
      const allPages: any[] = workingSchema.pages ?? [];
      let matchingPages = allPages.filter((candidate: any) => candidate.id === action.page || normalizeLabel(String(candidate.title ?? '')) === normalizeLabel(action.page));
      // "Last Page" / "Page 3" name a position, not a title: resolve them against the pages that exist
      // (never by creating a page, which would change the form instead of proposing a rule)
      if (matchingPages.length === 0) {
        const positional = /^(?:the\s+)?(last|final|first)(?:\s+page)?$/i.exec(action.page.trim()) ?? /^page\s+(\d+)$/i.exec(action.page.trim());
        if (positional) {
          const word = positional[1].toLowerCase();
          const target = word === 'first' ? allPages[0] : word === 'last' || word === 'final' ? allPages[allPages.length - 1] : allPages[Number(word) - 1];
          matchingPages = target ? [target] : [];
        }
      }
      if (matchingPages.length === 0) return { error: `I couldn't find a page matching "${action.page}". Use the exact title of an EXISTING page, or "last page". Do not add a page to satisfy a rule.` };
      if (matchingPages.length > 1) return { error: `"${action.page}" matches multiple pages. Please use the exact page title to disambiguate.` };
      const page = matchingPages[0];
      if (action.type === 'setPageVisibility') {
        resolvedActions.push({ type: action.defaultState === 'hidden' ? 'showPage' : 'hidePage', pageId: page.id });
      } else {
        // The evaluator only skips forward; an earlier or same page would be accepted and then ignored
        const pageIndex = allPages.indexOf(page);
        const triggerPage = Math.max(...resolvedTerms.map((term) => allPages.findIndex((candidate: any) => (candidate.fields ?? []).some((f: any) => f.id === term.fieldId))));
        if (pageIndex <= triggerPage) {
          return { error: `"${action.page}" is not after the page of the question the rule checks, and skips only go forward. Pick a later page, or tell the user no skip is possible. Do not add a page.` };
        }
        resolvedActions.push({ type: 'skipToPage', pageId: page.id });
      }
    }
  }

  const rule = {
    id: options.id ?? `condition-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    enabled: options.enabled ?? true,
    combinator,
    terms: resolvedTerms,
    actions: resolvedActions,
  };
  // conditionalRuleSchema gives a clear final shape check; sanitizeConditions is the
  // non-negotiable trust boundary used by persisted conditional logic too.
  if (!conditionalRuleSchema.safeParse(rule).success) return { error: 'The proposed condition is invalid and was not created.' };
  const sanitized = sanitizeConditions([rule]);
  if (!sanitized?.[0]) return { error: 'The proposed condition did not pass validation and was not created.' };
  return { rule: sanitized[0] };
}

// ── Existing conditional logic, described for the model ─────────────────────
// Rules store ids; the model and the user think in labels, so every rule is summarised with
// field labels and page titles, and the Logic tab's own health checks name its problems.

export type LogicSchema = { pages: any[]; conditions?: ConditionalRule[] };

const OPERATOR_WORDS: Record<ConditionOperator, string> = {
  equals: 'is', notEquals: 'is not', contains: 'contains', notContains: 'does not contain',
  startsWith: 'starts with', endsWith: 'ends with', isEmpty: 'is empty', isFilled: 'is filled',
  lessThan: 'is less than', greaterThan: 'is greater than',
  lessThanOrEqual: 'is at most', greaterThanOrEqual: 'is at least', before: 'is before', after: 'is after',
  between: 'is between',
};

// The verb, plus the target's resting state for show/hide (the model needs it to write a replace
// with the right defaultState).
const ACTION_WORDS: Record<ConditionalRule['actions'][number]['type'], string> = {
  showField: 'show {t} (hidden until this matches)',
  hideField: 'hide {t} (shown until this matches)',
  showPage: 'show page {t} (hidden until this matches)',
  hidePage: 'hide page {t} (shown until this matches)',
  skipToPage: 'skip to page {t}',
  skipToField: 'skip to {t}',
  skipToEnd: 'skip to the end of the form (hides every later question and page)',
  requireField: 'make {t} required',
  unrequireField: 'make {t} optional',
};

/** Form text is user data: one line, quoted, bounded. */
const quoteLabel = (value: unknown): string =>
  JSON.stringify(String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80));

/** The pages as logic health sees them: AI-visible fields plus grid groups a rule may target. */
const logicPagesOf = (schema: LogicSchema): FormPage[] =>
  (schema.pages ?? []).map((page: any) => ({
    ...page,
    // Grids are in `fields` too (layout blocks are AI-visible); list each id once
    fields: [
      ...(page.fields ?? []).filter((field: any) => !(page.layoutFields ?? []).some((layout: any) => layout.id === field?.id)),
      ...(page.layoutFields ?? []),
    ],
  })) as unknown as FormPage[];

function logicNames(schema: LogicSchema) {
  const fields = new Map<string, any>();
  const layoutIds = new Set<string>();
  const pages = new Map<string, string>();
  (schema.pages ?? []).forEach((page: any, index: number) => {
    pages.set(page.id, page.title ? quoteLabel(page.title) : `"Page ${index + 1}"`);
    for (const field of page.fields ?? []) fields.set(field.id, field);
    for (const layout of page.layoutFields ?? []) layoutIds.add(layout.id);
  });
  const field = (id: string): string => {
    if (layoutIds.has(id)) return 'a group of questions';
    const found = fields.get(id);
    if (!found || found.deleted) return '[deleted question]';
    return found.label ? quoteLabel(found.label) : '[untitled question]';
  };
  const page = (id: string): string => pages.get(id) ?? '[deleted page]';
  return { fields, field, page };
}

/** "If "Contact method" is "Phone" then show "Phone" (hidden until this matches)". */
export function describeConditionRule(rule: ConditionalRule, schema: LogicSchema): string {
  const names = logicNames(schema);
  const terms = rule.terms.map((term) => {
    const operator = OPERATOR_WORDS[term.operator] ?? term.operator;
    if (term.value === undefined || term.value === '') return `${names.field(term.fieldId)} ${operator}`;
    const value = Array.isArray(term.value) ? term.value.join(', ') : String(term.value);
    if (term.operator === 'between') {
      return `${names.field(term.fieldId)} ${operator} ${quoteLabel(value)} and ${quoteLabel(term.valueTo ?? '')} (inclusive)`;
    }
    return `${names.field(term.fieldId)} ${operator} ${quoteLabel(value)}`;
  });
  const actions = rule.actions.map((action) => {
    const targets = 'fieldIds' in action
      ? action.fieldIds.map(names.field).join(', ')
      : action.type === 'skipToField'
      ? names.field(action.fieldId)
      : action.type === 'skipToEnd'
      ? ''
      : names.page(action.pageId);
    return (ACTION_WORDS[action.type] ?? action.type).replace('{t}', targets);
  });
  return `If ${terms.join(rule.combinator === 'all' ? ' and ' : ' or ')} then ${actions.join('; ')}`;
}

/** Each rule's problems in plain words, from the same health checks the Logic tab shows. */
export function describeConditionProblems(schema: LogicSchema): Map<string, string[]> {
  const conditions = schema.conditions ?? [];
  const names = logicNames(schema);
  const health = computeLogicHealth(conditions, logicPagesOf(schema));
  const problems = new Map<string, string[]>();
  const add = (ruleId: string, text: string) => problems.set(ruleId, [...(problems.get(ruleId) ?? []), text]);
  for (const issue of health.issues) {
    if (issue.kind === 'brokenReference') {
      const ruleId = issue.ruleIds[0];
      if ((issue.detail.missingFieldIds ?? []).length > 0) add(ruleId, 'uses a question that was deleted');
      if ((issue.detail.missingPageIds ?? []).length > 0) add(ruleId, 'uses a page that was deleted');
      for (const stale of issue.detail.staleOptionValues ?? []) {
        add(ruleId, `checks for ${quoteLabel(stale.value)}, which is no longer an option of ${names.field(stale.fieldId)}`);
      }
    } else if (issue.kind === 'circular') {
      for (const ruleId of issue.ruleIds) {
        const others = issue.ruleIds.filter((id) => id !== ruleId);
        add(ruleId, others.length > 0
          ? `forms a loop with rule ${others.join(', ')}: they change the questions each other checks`
          : 'changes the same question it checks, so it loops');
      }
    } else if (issue.kind === 'backwardReference') {
      add(issue.ruleIds[0], 'changes a question or page that comes before the question it checks, so respondents may already be past it');
    } else if (issue.kind === 'backwardSkip') {
      add(issue.ruleIds[0], 'skips to its own page or an earlier one, so the skip never happens (skips only go forward)');
    } else if (issue.kind === 'duplicateRule') {
      for (const ruleId of issue.ruleIds) {
        add(ruleId, `is identical to ${issue.ruleIds.filter((id) => id !== ruleId).join(', ')}: the same trigger and the same effect`);
      }
    } else if (issue.kind === 'unreachableField' && issue.detail.fieldId) {
      for (const ruleId of issue.ruleIds) {
        add(ruleId, `${names.field(issue.detail.fieldId)} can never be shown: it is hidden until a rule shows it, and no rule that shows it can ever match`);
      }
    }
  }
  return problems;
}

export type ConditionOperation =
  | { type: 'ADD_CONDITION_RULE'; rule: ConditionalRule; summary: string }
  | { type: 'CHANGE_CONDITION_RULE'; ruleId: string; rule: ConditionalRule; summary: string }
  | { type: 'PROPOSE_DELETE_CONDITION_RULE'; ruleId: string; ruleSummary: string };

export function createConditionTools(workingSchema: LogicSchema) {
  return {
    upsertConditionRule: tool({
      description:
        'Add ONE show/hide/require/skip rule; it applies at once. One call per independent condition: never merge separate conditions into one rule. ' +
        'Write terms exactly as the user states them, never inverted. defaultState is the target\'s state while the terms do NOT match: ' +
        '"show X when/if/only if P" and "hide X unless P" → hidden; "hide X when/if/only if P" and "show X unless P" → visible. ' +
        'Skips only go forward, to a page or question that already exists; skipToEnd finishes the form. ' +
        'Not for emails or other automations.',
      inputSchema: conditionRuleInputSchema,
      execute: async (input) => {
        const resolved = resolveConditionRule(workingSchema, input);
        if ('error' in resolved) return resolved;
        const same = JSON.stringify({ ...resolved.rule, id: '' });
        if ((workingSchema.conditions ?? []).some((rule) => JSON.stringify({ ...rule, id: '' }) === same)) {
          return { error: 'The form already has exactly this rule. Nothing was added.' };
        }
        workingSchema.conditions = [...(workingSchema.conditions ?? []), resolved.rule];
        return {
          type: 'ADD_CONDITION_RULE' as const,
          rule: resolved.rule,
          summary: describeConditionRule(resolved.rule, workingSchema),
        };
      },
    }),

    listConditionRules: tool({
      description:
        'List existing logic rules with their problems. Call before explaining, fixing or changing existing logic.',
      inputSchema: z.object({}),
      execute: async () => {
        const conditions = workingSchema.conditions ?? [];
        const problems = describeConditionProblems(workingSchema);
        const pages = logicPagesOf(workingSchema);
        const disabled = conditions.filter((rule) => !rule.enabled).length;
        const withProblems = conditions.filter((rule) => problems.has(rule.id)).length;
        return {
          summary: `${conditions.length} rule${conditions.length !== 1 ? 's' : ''} (${disabled} off, ${withProblems} with problems)`,
          rules: conditions.map((rule) => {
            const ruleProblems = problems.get(rule.id) ?? [];
            const cleanup = ruleProblems.length > 0 ? cleanupRuleReferences(rule, pages) : null;
            const brokenOnly = cleanup && JSON.stringify(cleanup.rule) !== JSON.stringify(rule);
            return {
              id: rule.id,
              enabled: rule.enabled,
              rule: describeConditionRule(rule, workingSchema),
              problems: ruleProblems,
              ...(brokenOnly && {
                suggestedFix: cleanup.wouldBeEmpty
                  ? 'delete: nothing usable is left once the deleted parts are removed'
                  : 'replace without the deleted parts',
              }),
            };
          }),
        };
      },
    }),

    changeConditionRule: tool({
      description:
        'Change ONE existing rule (id from listConditionRules): disable, enable, replace (send the complete corrected rule) or delete (the user confirms first). ' +
        'Use it to fix a rule instead of adding a second one; delete only when nothing usable is left.',
      inputSchema: z.object({
        ruleId: z.string().min(1),
        action: z.enum(['disable', 'enable', 'delete', 'replace']),
        rule: conditionRuleInputSchema.nullable().optional().describe('replace only'),
      }),
      execute: async ({ ruleId, action, rule }) => {
        const existing = (workingSchema.conditions ?? []).find((candidate) => candidate.id === ruleId);
        if (!existing) return { error: `Rule ${ruleId} not found. Call listConditionRules for valid rule ids.` };
        if (action === 'delete') {
          return { type: 'PROPOSE_DELETE_CONDITION_RULE' as const, ruleId, ruleSummary: describeConditionRule(existing, workingSchema) };
        }
        let next: ConditionalRule;
        if (action === 'replace') {
          if (!rule) return { error: 'action "replace" needs the complete corrected rule in "rule".' };
          const resolved = resolveConditionRule(workingSchema, rule, { id: existing.id, enabled: existing.enabled });
          if ('error' in resolved) return resolved;
          if (JSON.stringify(resolved.rule) === JSON.stringify(existing)) {
            return { error: 'The replacement is identical to the current rule. Nothing to change.' };
          }
          next = resolved.rule;
        } else {
          const enabled = action === 'enable';
          if (existing.enabled === enabled) return { error: `That rule is already ${enabled ? 'on' : 'off'}. Nothing to change.` };
          next = { ...existing, enabled };
        }
        workingSchema.conditions = (workingSchema.conditions ?? []).map((candidate) => (candidate.id === ruleId ? next : candidate));
        return { type: 'CHANGE_CONDITION_RULE' as const, ruleId, rule: next, summary: describeConditionRule(next, workingSchema) };
      },
    }),
  };
}
