import { Flag, Webhook } from 'lucide-react';
import type { AutomationActionNodeData } from '../builder/types';
import type { GraphEdge, GraphNode } from '../builder/graphPath';
import { createTextSettings } from './settings/TextSettings';
import { STEP_DEFINITIONS } from './steps';
import { STEP_GROUPS, type StepDefinition, type StepGroup, type Translate } from './types';

export { STEP_DEFINITIONS } from './steps';
export { STEP_GROUPS } from './types';
export type { StepContext, StepDefinition, StepGroup, StepSettingsProps, Translate } from './types';

const byId = new Map(STEP_DEFINITIONS.map((definition) => [definition.id, definition]));

export const getStepDefinition = (id: string): StepDefinition | undefined => byId.get(id);

export const START_DEFINITIONS = STEP_DEFINITIONS.filter((d) => d.kind === 'start');

const END_DEFINITION: StepDefinition = {
  id: 'end',
  kind: 'control',
  nodeType: 'end',
  icon: Flag,
  color: 'var(--tf-muted)',
  background: 'var(--tf-icon-gray)',
  i18nKey: 'end',
  defaultData: () => ({}),
  summary: () => '',
  sentence: () => null,
  needsSetup: () => false,
  Settings: createTextSettings('builder.panel.end.description'),
};

/** A step this version of the app has no definition for: shown and removable, never configurable. */
const UNKNOWN_DEFINITION: StepDefinition = {
  id: 'unknown',
  kind: 'action',
  nodeType: 'action',
  icon: Webhook,
  color: 'var(--tf-dark)',
  background: 'var(--tf-icon-gray)',
  i18nKey: 'unknown',
  defaultData: () => ({}),
  summary: (_data, { t }) => t('builder.panel.action.noConfigForm'),
  sentence: () => null,
  needsSetup: () => true,
  Settings: createTextSettings('builder.panel.action.noConfigForm'),
};

/** The definition behind a saved node. `triggerType` lives on the automation, not the node. */
export function definitionForNode(node: GraphNode, triggerType: string, isSplit = false): StepDefinition {
  switch (node.type) {
    case 'trigger':
      return byId.get(triggerType) ?? START_DEFINITIONS[0];
    case 'condition':
      return byId.get(isSplit ? 'split' : 'only-if')!;
    case 'action':
      return byId.get((node.data as AutomationActionNodeData | undefined)?.actionType ?? '') ?? UNKNOWN_DEFINITION;
    case 'end':
      return END_DEFINITION;
    default:
      return byId.get(node.type ?? '') ?? UNKNOWN_DEFINITION;
  }
}

export const stepName = (definition: StepDefinition, t: Translate): string => t(`steps.${definition.i18nKey}.name`);

/** What a step is called: the name its author gave it, else the block's own name. */
export function nodeTitle(node: GraphNode, definition: StepDefinition, t: Translate): string {
  const custom = (node.data as { name?: string } | undefined)?.name;
  if (custom) return custom;
  if (definition === UNKNOWN_DEFINITION && node.data?.actionType) return String(node.data.actionType);
  return stepName(definition, t);
}

/** Steps that would be valid on this edge. */
export function stepsForEdge(edge: GraphEdge, nodes: readonly GraphNode[], triggerType: string): StepDefinition[] {
  const isAfterStart = nodes.find((n) => n.id === edge.source)?.type === 'trigger';
  return STEP_DEFINITIONS.filter((d) => {
    if (d.kind === 'start') return false;
    if (d.triggers && !d.triggers.includes(triggerType)) return false;
    if (d.isAvailable && !d.isAvailable()) return false;
    return !d.onlyAfterStart || (isAfterStart && !nodes.some((n) => n.type === d.nodeType));
  });
}

export function groupSteps(definitions: readonly StepDefinition[]): { group: StepGroup; items: StepDefinition[] }[] {
  return STEP_GROUPS.map((group) => ({ group, items: definitions.filter((d) => d.group === group) })).filter(
    ({ items }) => items.length > 0
  );
}

export function searchSteps(definitions: readonly StepDefinition[], query: string, t: Translate): StepDefinition[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...definitions];
  return definitions.filter((d) => {
    const text = [stepName(d, t), t(`steps.${d.i18nKey}.description`), d.group ? t(`steps.groups.${d.group}`) : '']
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Mirrors the server's owner-only rule for turning on anything that sends answers elsewhere. */
export const graphDeliversOffPlatform = (graph: { nodes?: GraphNode[] } | null | undefined): boolean =>
  (graph?.nodes ?? []).some((n) => n.type === 'action' && !!byId.get(n.data?.actionType)?.deliversOffPlatform);
