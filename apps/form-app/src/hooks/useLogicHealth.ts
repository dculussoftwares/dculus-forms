import { useMemo } from 'react';
import { ConditionalRule, FormPage, computeLogicHealth, type LogicHealth } from '@dculus/types';

/**
 * Whole-form logic health for the Logic tab. The checks themselves live in
 * @dculus/types (logicHealth.ts) so the AI chat's listConditionRules tool reports
 * exactly the problems this hook surfaces.
 *
 * Before this existed, the builder surfaced problems only as per-card badges: you
 * had to scroll every rule to discover there was an issue at all, and the badge
 * named a category ("Broken reference") without naming which field broke it.
 */

export { cleanupRuleReferences } from '@dculus/types';
export type { LogicHealth, LogicIssue, LogicIssueKind, RuleCleanup } from '@dculus/types';

export const useLogicHealth = (
  conditions: ConditionalRule[],
  pages: FormPage[]
): LogicHealth => useMemo(() => computeLogicHealth(conditions, pages), [conditions, pages]);
