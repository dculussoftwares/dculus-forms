import { getOperatorOptions } from '../../Filters/FilterRow';
import { isMetaFilterField, type FilterableField } from '../../Filters/FilterFieldSelect';
import { fieldLabelSource, getMetaFieldLabel } from '../../Filters/FilterFieldSelect';
import { resolveLabelForDisplay } from '@dculus/types';
import type { RecallLabelSource } from '@dculus/types';
import type { ConditionCombinator, ConditionRule } from './types';

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

const NO_VALUE_OPERATORS = new Set(['IS_EMPTY', 'IS_NOT_EMPTY', 'DATE_TODAY']);

function formatRuleValue(rule: ConditionRule, field: FilterableField | undefined, tFilter: Translate): string {
  if (!rule.operator || NO_VALUE_OPERATORS.has(rule.operator)) return '';

  if (rule.operator === 'BETWEEN' || rule.operator === 'DATE_BETWEEN') {
    const range = rule.operator === 'BETWEEN' ? rule.numberRange : rule.dateRange;
    const from = rule.operator === 'BETWEEN' ? rule.numberRange?.min : rule.dateRange?.from;
    const to = rule.operator === 'BETWEEN' ? rule.numberRange?.max : rule.dateRange?.to;
    if (!range || (from === undefined && to === undefined)) return '';
    return `${from ?? '…'} - ${to ?? '…'}`;
  }

  // A boolean meta field (e.g. quizPassed) stores its raw "true"/"false" value — resolve
  // it to the same translated label the editor's dropdown shows, rather than the literal.
  if (field && isMetaFilterField(field) && field.kind === 'boolean' && rule.value !== undefined) {
    const option = field.booleanOptions?.find((o) => o.value === rule.value);
    if (option) return tFilter(option.labelKey);
  }

  if (rule.values && rule.values.length > 0) {
    const [first, ...rest] = rule.values;
    return rest.length > 0 ? `${first} (+${rest.length})` : first;
  }

  return rule.value ?? '';
}

/** Display name of the question (or response property) a rule or recipient points at. */
export function describeField(
  fieldId: string,
  fields: FilterableField[],
  t: Translate,
  tFilter: Translate,
  labelSource?: RecallLabelSource | null
): string {
  const field = fields.find((f) => f.id === fieldId);
  if (!field) return t('builder.nodes.condition.unknownField');
  if (isMetaFilterField(field)) return getMetaFieldLabel(field, tFilter);
  return (
    resolveLabelForDisplay(
      field.label,
      labelSource ?? fieldLabelSource(fields),
      t('builder.nodes.condition.untitledField')
    ) || t('builder.nodes.condition.untitledField')
  );
}

/**
 * Describes a condition's rules, e.g. "Email contains @acme.com — AND 1 more". Falls back to
 * placeholder copy when a rule's field was deleted or when there are no rules yet.
 *
 * The rule and the "N more" suffix are each one interpolated translation key rather than joined
 * fragments, so each locale controls its own word order.
 */
export function summarizeConditionRules(
  rules: ConditionRule[],
  combinator: ConditionCombinator,
  fields: FilterableField[],
  t: Translate,
  tFilter: Translate,
  labelSource?: RecallLabelSource | null
): string {
  if (!rules || rules.length === 0) return t('builder.nodes.condition.noRulesConfigured');

  const [first, ...rest] = rules;
  const field = fields.find((f) => f.id === first.fieldId);
  const operatorLabel = field && first.operator
    ? (getOperatorOptions(field, tFilter).find((o) => o.value === first.operator)?.label ?? '')
    : '';

  const primary = t('builder.nodes.condition.ruleText', {
    values: {
      field: describeField(first.fieldId, fields, t, tFilter, labelSource),
      // Dropdown labels are capitalised; mid-sentence they should not be.
      operator: operatorLabel.charAt(0).toLowerCase() + operatorLabel.slice(1),
      value: formatRuleValue(first, field, tFilter),
    },
  }).replace(/\s+/g, ' ').trim();

  if (rest.length === 0) return primary;

  const combinatorLabel = combinator === 'OR' ? t('builder.panel.condition.or') : t('builder.panel.condition.and');
  const more = t('builder.nodes.condition.summaryMore', {
    values: { combinator: combinatorLabel, count: rest.length },
  });
  return `${primary} ${more}`;
}
