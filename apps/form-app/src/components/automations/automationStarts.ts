import type { LucideIcon } from 'lucide-react';
import { getStepDefinition, groupSteps, START_DEFINITIONS, STEP_DEFINITIONS, stepName, type StepGroup, type Translate } from './catalog';

export interface AutomationStart {
  id: string;
  /** Backend starter graph (apps/backend/src/services/automation/templates.ts); none = empty. */
  template?: string;
  triggerType: string;
  name: string;
  description: string;
  /** First name offered for the new automation; it can be changed in the builder. */
  defaultName: string;
  look: { icon: LucideIcon; color: string; background: string };
}

/** Flows with more than one step. Starts with a single step come from the catalog itself. */
const READY_MADE_FLOWS = [
  { template: 'follow-up-email', triggerType: 'form.submitted', lookOf: 'delay' },
  { template: 'weekly-digest', triggerType: 'schedule', lookOf: 'schedule' },
] as const;

export function getAutomationStarts(t: Translate): {
  byOutcome: { group: StepGroup; items: AutomationStart[] }[];
  flows: AutomationStart[];
  empty: AutomationStart[];
} {
  const startable = STEP_DEFINITIONS.filter((d) => d.startTemplate && (!d.isAvailable || d.isAvailable()));

  return {
    byOutcome: groupSteps(startable).map(({ group, items }) => ({
      group,
      items: items.map((d) => ({
        id: d.id,
        template: d.startTemplate,
        triggerType: 'form.submitted',
        name: stepName(d, t),
        description: t(`steps.${d.i18nKey}.description`),
        defaultName: stepName(d, t),
        look: d,
      })),
    })),
    flows: READY_MADE_FLOWS.map(({ template, triggerType, lookOf }) => ({
      id: template,
      template,
      triggerType,
      name: t(`gallery.flows.${template}.name`),
      description: t(`gallery.flows.${template}.description`),
      defaultName: t(`gallery.flows.${template}.name`),
      look: getStepDefinition(lookOf)!,
    })),
    // What starts an automation can't be changed later, so an empty one asks for it here.
    empty: START_DEFINITIONS.map((d) => ({
      id: `empty-${d.i18nKey}`,
      triggerType: d.id,
      name: stepName(d, t),
      description: t(`steps.${d.i18nKey}.description`),
      defaultName: t('gallery.empty.name'),
      look: d,
    })),
  };
}

/** "Google Sheets", then "Google Sheets 2", so new automations can be told apart. */
export function uniqueName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  let n = 2;
  while (used.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}
