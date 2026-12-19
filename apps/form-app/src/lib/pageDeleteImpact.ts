import type { ConditionalRule, FormPage } from '@dculus/types';

export interface PageDeleteImpact {
  /** Live fields (grids included as the layout they are) that disappear with the page. */
  fieldCount: number;
  /** Logic rules that look at the page's fields or act on the page/its fields. */
  ruleCount: number;
}

/** What deleting a page takes with it, so the confirmation can say so instead of "are you sure?". */
export const getPageDeleteImpact = (
  page: FormPage,
  conditions: readonly ConditionalRule[]
): PageDeleteImpact => {
  const fieldIds = new Set(
    (page.fields ?? []).filter((field) => !field.deleted).map((field) => field.id)
  );
  const touchesPage = (rule: ConditionalRule) =>
    rule.terms.some((term) => fieldIds.has(term.fieldId)) ||
    rule.actions.some((action) => {
      if ('fieldIds' in action) return action.fieldIds.some((id) => fieldIds.has(id));
      if (action.type === 'skipToField') return fieldIds.has(action.fieldId);
      if (action.type === 'skipToEnd') return false;
      return action.pageId === page.id;
    });
  return { fieldCount: fieldIds.size, ruleCount: conditions.filter(touchesPage).length };
};

type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

/** Confirmation text: the plain question for an empty page, otherwise how much goes with it. */
export const pageDeleteMessage = (t: Translate, pageTitle: string, impact: PageDeleteImpact): string => {
  if (impact.fieldCount === 0 && impact.ruleCount === 0) {
    return t('deleteDialog.message', { values: { pageTitle } });
  }
  const base = t('deleteDialog.messageWithFields', {
    values: { pageTitle, fieldCount: impact.fieldCount },
  });
  return impact.ruleCount > 0
    ? `${base} ${t('deleteDialog.rulesNote', { values: { ruleCount: impact.ruleCount } })}`
    : base;
};
