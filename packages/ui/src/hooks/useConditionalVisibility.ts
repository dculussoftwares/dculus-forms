import { useCallback, useEffect, useMemo, useRef } from 'react';
import { evaluateConditions, FieldType, type FormSchema } from '@dculus/types';
import { useFormResponseStore } from '../stores/useFormResponseStore';

export interface ConditionalVisibility {
  hiddenFieldIds: ReadonlySet<string>;
  hiddenPageIds: ReadonlySet<string>;
  /**
   * Stable getter returning the latest hidden-field set. Validation paths
   * (dynamic RHF resolver, validatePageData) call this at validation time so
   * they can never capture a stale set in a closure.
   */
  getHiddenFieldIds: () => ReadonlySet<string>;
  /** Conditional required/unrequired overrides (v2). true = required, false = unrequired. */
  requiredOverrides: ReadonlyMap<string, boolean>;
  /** Stable getter returning the latest required-overrides map. */
  getRequiredOverrides: () => ReadonlyMap<string, boolean>;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_MAP: ReadonlyMap<string, boolean> = new Map();

/**
 * Evaluates the form's conditional rules against the live response store and
 * shares one visibility result for the whole renderer tree (strategy doc §3.1).
 * Re-runs on every response change; forms without conditions bail out to
 * stable empty sets so they pay nothing.
 */
export const useConditionalVisibility = (
  formSchema?: FormSchema
): ConditionalVisibility => {
  // Store updates are immutable, so subscribing to the responses object
  // re-renders exactly when any answer on any page changes
  const responses = useFormResponseStore((state) => state.responses);

  const hasConditions = (formSchema?.conditions?.length ?? 0) > 0;

  const { hiddenFieldIds, hiddenPageIds, requiredOverrides } = useMemo(() => {
    if (!formSchema || !hasConditions) {
      return { hiddenFieldIds: EMPTY_SET, hiddenPageIds: EMPTY_SET, requiredOverrides: EMPTY_MAP };
    }
    return evaluateConditions(formSchema.conditions, responses, formSchema);
  }, [formSchema, hasConditions, responses]);

  // A field hidden by logic forgets its answer, so showing it again starts empty and nothing that
  // depends on it keeps reacting to a value the respondent can no longer see. (The server strips
  // hidden answers on submit anyway; this keeps the live form consistent with that.)
  useEffect(() => {
    if (!formSchema || (hiddenFieldIds.size === 0 && hiddenPageIds.size === 0)) return;
    const { responses: current, setPageResponses } = useFormResponseStore.getState();
    // An answer that a rule reads is never forgotten: a rule such as "hide this page when Toggle is X"
    // would otherwise erase its own trigger, reappear, and flap.
    const ruleText = JSON.stringify(formSchema.conditions ?? []);
    const isRuleInput = (fieldId: string) => ruleText.includes(`"${fieldId}"`);
    for (const page of formSchema.pages ?? []) {
      const answers = current[page.id];
      if (!answers) continue;
      const pageHidden = hiddenPageIds.has(page.id);
      const stale = page.fields.filter(
        (field) =>
          field.id in answers &&
          // A hidden field (link parameter) is set from the URL, not typed by the respondent
          field.type !== FieldType.HIDDEN_FIELD &&
          !isRuleInput(field.id) &&
          (pageHidden || hiddenFieldIds.has(field.id))
      );
      if (stale.length === 0) continue;
      const kept = { ...answers };
      for (const field of stale) delete kept[field.id];
      setPageResponses(page.id, kept);
    }
  }, [formSchema, hiddenFieldIds, hiddenPageIds, responses]);

  const latestHiddenFieldIds = useRef(hiddenFieldIds);
  latestHiddenFieldIds.current = hiddenFieldIds;
  const getHiddenFieldIds = useCallback(() => latestHiddenFieldIds.current, []);

  const latestRequiredOverrides = useRef(requiredOverrides);
  latestRequiredOverrides.current = requiredOverrides;
  const getRequiredOverrides = useCallback(() => latestRequiredOverrides.current, []);

  return { hiddenFieldIds, hiddenPageIds, getHiddenFieldIds, requiredOverrides, getRequiredOverrides };
};
