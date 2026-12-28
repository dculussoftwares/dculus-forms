import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { RecallLabelSource } from '@dculus/types';
import type { FilterableField } from '../../Filters/FilterFieldSelect';
import type { AutomationNodeData, AutomationNodeType } from '../builder/types';

export type Translate = (
  key: string,
  options?: { values?: Record<string, string | number>; defaultValue?: string }
) => string;

export type StepKind = 'start' | 'control' | 'action';

/** Outcome groups, in the order pickers and the gallery show them. */
export const STEP_GROUPS = ['message', 'save', 'connect', 'flow'] as const;
export type StepGroup = (typeof STEP_GROUPS)[number];

/** Everything a definition may need to describe a step in words. */
export interface StepContext {
  t: Translate;
  /** Translator for the `filterRow` namespace (operator labels). */
  tFilter: Translate;
  triggerConfig: Record<string, any> | null;
  formTitle: string;
  /** Everything a condition may check: form questions, quiz results, the digest count. */
  fields: FilterableField[];
  labelSource: RecallLabelSource | null;
  hasDigest: boolean;
}

export interface StepSettingsProps {
  nodeId: string;
  data: any;
  /** Form record for editors that need more than its fields (mentions, PDF templates). */
  form?: any;
  readOnly: boolean;
  /** Editors with their own Apply button call this once the node holds the new config. */
  onApplied: () => void;
  onCancel: () => void;
}

/**
 * One building block. This is the only place a step type is described: the pickers, both builder
 * views, run history, the list's sentences and client-side checks all read it from here.
 */
export interface StepDefinition {
  id: string;
  kind: StepKind;
  /** Node type in the saved graph. Two definitions may share one (`only-if` and `split`). */
  nodeType: AutomationNodeType;
  /** Absent on starts, which are not picked as a step. */
  group?: StepGroup;
  icon: LucideIcon;
  color: string;
  background: string;
  /** `steps.<i18nKey>` in automations.json holds the name and description. */
  i18nKey: string;
  /** Triggers this step can follow; omitted means any. */
  triggers?: readonly string[];
  /** May appear once, and only straight after the start. */
  onlyAfterStart?: boolean;
  /** Provider whose account the step needs. */
  connection?: 'google' | 'microsoft';
  /** Sends answers outside dculus, so only a form owner may turn it on (enforced by the server). */
  deliversOffPlatform?: boolean;
  /** Backend starter graph the gallery uses to begin with just this step. */
  startTemplate?: string;
  /** False when this instance has no credentials for it. */
  isAvailable?: () => boolean;
  defaultData: () => AutomationNodeData;
  /** Second line of the step card. */
  summary: (data: any, ctx: StepContext) => string;
  /** The step's part of the list sentence, or null to leave it out. */
  sentence: (data: any, ctx: StepContext) => string | null;
  /** Obviously incomplete. The server stays the authority on publishing. */
  needsSetup: (data: any, ctx: Pick<StepContext, 'triggerConfig'>) => boolean;
  /** The editor reports its unapplied edits itself, instead of any click or change counting as one. */
  tracksOwnEdits?: boolean;
  Settings: ComponentType<StepSettingsProps>;
}
