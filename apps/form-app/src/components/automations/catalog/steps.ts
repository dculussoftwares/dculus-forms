import { lazy } from 'react';
import {
  CalendarClock,
  Clock,
  Filter,
  GitBranch,
  ListFilter,
  Mail,
  Pencil,
  TableProperties,
  Webhook,
  Zap,
} from 'lucide-react';
import { isIntegrationAvailable } from '../../../lib/edition';
import { describeCron } from '../builder/cronDescription';
import { isValidCronExpression } from '../builder/scheduleCronValidation';
import { describeField, summarizeConditionRules } from '../builder/conditionSummary';
import type {
  AutomationActionNodeData,
  AutomationConditionNodeData,
  AutomationDelayNodeData,
  AutomationDigestNodeData,
  ConditionRule,
} from '../builder/types';
import { createActionSettings } from './settings/ActionSettings';
import { createTextSettings } from './settings/TextSettings';
import type { StepContext, StepDefinition } from './types';

// Editors load on demand: the email one brings the whole rich-text editor with it.
const actionConfig = (data: AutomationActionNodeData): Record<string, any> => data.config ?? {};

const describeDelay = ({ amount, unit }: AutomationDelayNodeData, { t }: StepContext, key: string): string => {
  const safeAmount = amount ?? 1;
  const safeUnit = unit ?? 'hours';
  const unitKey = safeAmount === 1 ? safeUnit.slice(0, -1) : safeUnit;
  return t(key, { values: { amount: safeAmount, unit: t(`builder.nodes.delay.units.${unitKey}`) } });
};

const describeRules = (data: AutomationConditionNodeData, ctx: StepContext): string =>
  summarizeConditionRules(data.rules ?? [], data.combinator ?? 'AND', ctx.fields, ctx.t, ctx.tFilter, ctx.labelSource);

const isRuleIncomplete = (rule: ConditionRule) => !rule.fieldId || !rule.operator;

/** "New responses count is greater than 0", the check every scheduled summary uses. */
const checksForNewResponses = (rules: ConditionRule[]) =>
  rules.length === 1 &&
  rules[0].fieldId === '__digestCount' &&
  rules[0].operator === 'GREATER_THAN' &&
  Number(rules[0].value) === 0;

const conditionBase = {
  kind: 'control',
  nodeType: 'condition',
  group: 'flow',
  color: '#5c2e6b',
  background: '#ddd6fa',
  defaultData: () => ({ rules: [], combinator: 'AND' as const }),
  summary: describeRules,
  needsSetup: (data: AutomationConditionNodeData) => !data.rules?.length || data.rules.some(isRuleIncomplete),
  Settings: lazy(() => import('./settings/ConditionSettings').then((m) => ({ default: m.ConditionSettings }))),
} satisfies Partial<StepDefinition>;

const describeRecipient = (data: AutomationActionNodeData, ctx: StepContext): string | null => {
  const { recipientFieldId, recipientEmail } = actionConfig(data);
  if (recipientFieldId) {
    const field = describeField(recipientFieldId, ctx.fields, ctx.t, ctx.tFilter, ctx.labelSource);
    return ctx.t('steps.email.fieldRecipient', { values: { field } });
  }
  const [first, ...rest] = String(recipientEmail ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!first) return null;
  return rest.length > 0 ? `${first} (+${rest.length})` : first;
};

const sheetStep = (
  id: string,
  connection: 'google' | 'microsoft',
  tokenKey: string,
  nameKey: string,
  look: Pick<StepDefinition, 'i18nKey' | 'color' | 'background'>,
  loadForm: Parameters<typeof createActionSettings>[1]
): StepDefinition => ({
  id,
  kind: 'action',
  nodeType: 'action',
  group: 'save',
  icon: TableProperties,
  ...look,
  connection,
  deliversOffPlatform: true,
  startTemplate: id,
  isAvailable: () => isIntegrationAvailable(id),
  defaultData: () => ({ actionType: id, config: {} }),
  summary: (data, { t }) => {
    const config = actionConfig(data);
    if (!config[tokenKey] && !config.connectionId) return t('steps.sheets.notConnected');
    return config[nameKey]
      ? t('steps.sheets.summaryNamed', { values: { file: config[nameKey] } })
      : t('steps.sheets.summary');
  },
  sentence: (_data, { t }) => t('steps.sheets.sentence', { values: { app: t(`steps.${look.i18nKey}.name`) } }),
  needsSetup: (data) => {
    const config = actionConfig(data);
    return !config[tokenKey] && !config.connectionId;
  },
  Settings: createActionSettings(look.i18nKey, loadForm),
});

export const STEP_DEFINITIONS: readonly StepDefinition[] = [
  // ── Starts ────────────────────────────────────────────────────────────────
  {
    id: 'form.submitted',
    kind: 'start',
    nodeType: 'trigger',
    icon: Zap,
    color: '#3949ab',
    background: '#e8eaf6',
    i18nKey: 'formSubmitted',
    defaultData: () => ({ triggerType: 'form.submitted' }),
    summary: (_data, { t, formTitle }) =>
      t('steps.formSubmitted.summary', { values: { form: formTitle || t('builder.nodes.trigger.thisForm') } }),
    sentence: (_data, { t }) => t('steps.formSubmitted.sentence'),
    needsSetup: () => false,
    Settings: createTextSettings('builder.panel.trigger.description'),
  },
  {
    id: 'response.edited',
    kind: 'start',
    nodeType: 'trigger',
    icon: Pencil,
    color: '#725511',
    background: '#fbe19d',
    i18nKey: 'responseEdited',
    defaultData: () => ({ triggerType: 'response.edited' }),
    summary: (_data, { t, formTitle }) =>
      t('steps.responseEdited.summary', { values: { form: formTitle || t('builder.nodes.trigger.thisForm') } }),
    sentence: (_data, { t }) => t('steps.responseEdited.sentence'),
    needsSetup: () => false,
    Settings: createTextSettings('builder.panel.trigger.descriptionResponseEdited'),
  },
  {
    id: 'schedule',
    kind: 'start',
    nodeType: 'trigger',
    icon: CalendarClock,
    color: '#0f766e',
    background: '#ccfbf1',
    i18nKey: 'schedule',
    defaultData: () => ({ triggerType: 'schedule' }),
    summary: (_data, { t, triggerConfig }) =>
      isValidCronExpression(triggerConfig?.cron)
        ? describeCron(triggerConfig?.cron, t)
        : t('builder.nodes.trigger.cron.notConfigured'),
    sentence: (_data, { t, triggerConfig }) =>
      isValidCronExpression(triggerConfig?.cron) ? describeCron(triggerConfig?.cron, t) : t('steps.schedule.sentence'),
    needsSetup: (_data, { triggerConfig }) => !isValidCronExpression(triggerConfig?.cron),
    Settings: lazy(() => import('./settings/ScheduleSettings').then((m) => ({ default: m.ScheduleSettings }))),
  },

  // ── Actions ───────────────────────────────────────────────────────────────
  {
    id: 'email',
    kind: 'action',
    nodeType: 'action',
    group: 'message',
    icon: Mail,
    color: '#3c323e',
    background: '#f8cdd8',
    i18nKey: 'email',
    deliversOffPlatform: true,
    startTemplate: 'confirmation-email',
    defaultData: () => ({ actionType: 'email', config: {} }),
    summary: (data, ctx) => {
      const recipient = describeRecipient(data, ctx);
      return recipient ? ctx.t('steps.email.summary', { values: { recipient } }) : ctx.t('steps.email.noRecipient');
    },
    sentence: (data, ctx) => {
      if (ctx.hasDigest && actionConfig(data).includeDigestTable) return ctx.t('steps.email.sentenceDigest');
      const recipient = describeRecipient(data, ctx);
      return recipient ? ctx.t('steps.email.sentenceTo', { values: { recipient } }) : ctx.t('steps.email.sentence');
    },
    needsSetup: (data) => {
      const config = actionConfig(data);
      return !(
        (config.recipientEmail?.trim?.() || config.recipientFieldId) &&
        config.subject?.trim?.() &&
        config.message?.trim?.()
      );
    },
    Settings: createActionSettings('email', () =>
      import('../../../plugins/email/ConfigForm').then((m) => ({ default: m.EmailConfigForm }))
    ),
  },
  sheetStep(
    'google-sheets',
    'google',
    'googleToken',
    'spreadsheetName',
    { i18nKey: 'googleSheets', color: '#1a7340', background: '#c8e6c9' },
    () => import('../../../plugins/google-sheets/ConfigForm').then((m) => ({ default: m.GoogleSheetsConfigForm }))
  ),
  sheetStep(
    'microsoft-sheets',
    'microsoft',
    'microsoftToken',
    'workbookName',
    { i18nKey: 'microsoftSheets', color: '#217346', background: '#d6f0e0' },
    () => import('../../../plugins/microsoft-sheets/ConfigForm').then((m) => ({ default: m.MicrosoftSheetsConfigForm }))
  ),
  {
    id: 'webhook',
    kind: 'action',
    nodeType: 'action',
    group: 'connect',
    icon: Webhook,
    color: '#725511',
    background: '#fbe19d',
    i18nKey: 'webhook',
    deliversOffPlatform: true,
    startTemplate: 'notify-webhook',
    defaultData: () => ({ actionType: 'webhook', config: {} }),
    summary: (data, { t }) => actionConfig(data).url || t('steps.webhook.noUrl'),
    sentence: (_data, { t }) => t('steps.webhook.sentence'),
    needsSetup: (data) => !/^https:\/\/.+/.test(actionConfig(data).url ?? ''),
    Settings: createActionSettings('webhook', () =>
      import('../../../plugins/webhook/ConfigForm').then((m) => ({ default: m.WebhookConfigForm }))
    ),
  },

  // ── Controls ──────────────────────────────────────────────────────────────
  {
    id: 'digest',
    kind: 'control',
    nodeType: 'digest',
    group: 'flow',
    icon: Filter,
    color: '#0e7490',
    background: '#cffafe',
    i18nKey: 'digest',
    triggers: ['schedule'],
    onlyAfterStart: true,
    defaultData: () => ({}),
    summary: ({ filters }: AutomationDigestNodeData, { t }) =>
      filters?.length
        ? t('steps.digest.summaryFiltered', { values: { count: filters.length } })
        : t('steps.digest.summary'),
    sentence: () => null,
    needsSetup: () => false,
    Settings: lazy(() => import('./settings/DigestSettings').then((m) => ({ default: m.DigestSettings }))),
  },
  {
    id: 'delay',
    kind: 'control',
    nodeType: 'delay',
    group: 'flow',
    icon: Clock,
    color: '#177767',
    background: '#c9ece3',
    i18nKey: 'delay',
    defaultData: () => ({ amount: 1, unit: 'hours' }),
    summary: (data, ctx) => describeDelay(data, ctx, 'steps.delay.summary'),
    sentence: (data, ctx) => describeDelay(data, ctx, 'steps.delay.sentence'),
    needsSetup: () => false,
    Settings: lazy(() => import('./settings/DelaySettings').then((m) => ({ default: m.DelaySettings }))),
  },
  {
    ...conditionBase,
    id: 'only-if',
    icon: ListFilter,
    i18nKey: 'onlyIf',
    sentence: (data: AutomationConditionNodeData, ctx: StepContext) => {
      const rules = data.rules ?? [];
      if (rules.length === 0) return ctx.t('steps.onlyIf.sentenceUnset');
      if (checksForNewResponses(rules)) return ctx.t('steps.onlyIf.sentenceNewResponses');
      return ctx.t('steps.onlyIf.sentence', { values: { rule: describeRules(data, ctx) } });
    },
  },
  {
    ...conditionBase,
    id: 'split',
    icon: GitBranch,
    i18nKey: 'split',
    sentence: (_data, { t }) => t('steps.split.sentence'),
  },
];
