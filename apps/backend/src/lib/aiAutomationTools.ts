import { tool } from 'ai';
import { z } from 'zod';
import { getYesNoLabels } from '@dculus/types';
import { generateId, parseEmailList, plainTextToEmailHtml, validateEmailList } from '@dculus/utils';
import { prisma } from './prisma.js';
import { assertOutboundUrlAllowed, UnsafeUrlError } from './urlGuard.js';
import { getAvailablePluginTypes } from '../plugins/core/registry.js';
import {
  validateAutomationGraph,
  validateWebhookDestinations,
} from '../services/automation/graphValidator.js';
import {
  isCronTooFrequent,
  isValidCronExpression,
  isValidTimezone,
} from '../services/automation/cronValidator.js';
import { MAX_AUTOMATIONS_PER_FORM, MAX_AUTOMATIONS_PER_ORGANIZATION } from '../services/automation/limits.js';
import type {
  AutomationEdge,
  AutomationGraph,
  AutomationNode,
  ConditionRule,
  DelayUnit,
} from '../services/automation/types.js';

/**
 * AI chat tools for the graph-based Automations feature.
 *
 * The model never writes a graph. It fills a small, AI-describable input (trigger, optional answer
 * conditions, an optional wait, 1-3 email/webhook/spreadsheet actions) which is converted here into
 * the real automation graph and checked with the same validator that guards publishing. Secrets
 * (webhook signing secrets, headers) and spreadsheet accounts are never accepted through chat: a
 * spreadsheet step is created without an account and the user picks one in the editor.
 *
 * The proposal is applied by the client through the existing createAutomation, saveAutomationDraft
 * and publishAutomation mutations: the owner reads (and may edit) the email in the card, then turns
 * it on or keeps it as a draft. Nothing runs before that choice. Changes to existing automations (rename,
 * pause, turn on, delete) are proposals too, applied by the client through the existing mutations.
 */

export const MAX_AI_AUTOMATION_ACTIONS = 3;
export const MAX_AI_AUTOMATION_CONDITIONS = 5;

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
type Weekday = (typeof WEEKDAYS)[number];

const AI_CONDITION_OPERATORS = [
  'equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith',
  'isEmpty', 'isFilled', 'lessThan', 'greaterThan', 'before', 'after',
] as const;
type AIConditionOperator = (typeof AI_CONDITION_OPERATORS)[number];

type FieldKind = 'text' | 'number' | 'date' | 'choice' | 'multiChoice' | 'yesNo' | 'address' | 'presence';

// Field types an automation condition can check reliably, by how their answer is stored.
const FIELD_KIND_BY_TYPE: Record<string, FieldKind> = {
  text_input_field: 'text',
  text_area_field: 'text',
  email_field: 'text',
  phone_number_field: 'text',
  url_field: 'text',
  hidden_field: 'text',
  number_field: 'number',
  rating_field: 'number',
  slider_field: 'number',
  date_field: 'date',
  select_field: 'choice',
  radio_field: 'choice',
  checkbox_field: 'multiChoice',
  yes_no_field: 'yesNo',
  address_field: 'address',
  file_upload_field: 'presence',
  signature_field: 'presence',
};

const OPERATORS_BY_KIND: Record<FieldKind, readonly AIConditionOperator[]> = {
  text: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  number: ['equals', 'notEquals', 'lessThan', 'greaterThan', 'isEmpty', 'isFilled'],
  date: ['equals', 'before', 'after', 'isEmpty', 'isFilled'],
  choice: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  multiChoice: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  yesNo: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  address: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  presence: ['isEmpty', 'isFilled'],
};

// AI operator -> response-filter operator (the engine evaluates conditions with the Responses filter semantics).
const FILTER_OPERATOR: Record<AIConditionOperator, string> = {
  equals: 'EQUALS',
  notEquals: 'NOT_EQUALS',
  contains: 'CONTAINS',
  notContains: 'NOT_CONTAINS',
  startsWith: 'STARTS_WITH',
  endsWith: 'ENDS_WITH',
  isEmpty: 'IS_EMPTY',
  isFilled: 'IS_NOT_EMPTY',
  lessThan: 'LESS_THAN',
  greaterThan: 'GREATER_THAN',
  before: 'DATE_BEFORE',
  after: 'DATE_AFTER',
};

const normalizeFieldType = (type: unknown): string => String(type ?? '').toLowerCase();
const normalizeUnicodeLabel = (value: string): string =>
  value.normalize('NFC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

type ResolveField = (schema: { pages: any[] }, reference: string) => any | null;

const conditionSchema = z.object({
  field: z.string().min(1).describe('Label or id'),
  operator: z.enum(AI_CONDITION_OPERATORS),
  value: z.union([z.string(), z.number()]).nullable().optional().describe('Exact option text, yes/no, number or YYYY-MM-DD'),
});

const emailActionSchema = z.object({
  type: z.literal('email'),
  toMe: z.boolean().nullable().optional(),
  recipientEmail: z.string().nullable().optional().describe('Comma-separated; never invent one'),
  recipientField: z.string().nullable().optional().describe('Email field (label or id); submission only'),
  subject: z.string().min(1).max(200),
  message: z.string().min(1).max(4000).describe('Plain text'),
});

const webhookActionSchema = z.object({
  type: z.literal('webhook'),
  url: z.string().min(1).describe('https'),
});

const sheetActionSchema = z.object({
  type: z.enum(['google-sheets', 'microsoft-sheets']),
  fileName: z.string().max(100).nullable().optional(),
});
type SheetActionType = z.infer<typeof sheetActionSchema>['type'];

const SHEETS: Record<SheetActionType, { name: string; fileNameKey: string; credentials: [string, string] }> = {
  'google-sheets': { name: 'Google Sheets', fileNameKey: 'spreadsheetName', credentials: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  'microsoft-sheets': { name: 'Microsoft Excel', fileNameKey: 'workbookName', credentials: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'] },
};

export const proposeAutomationInputSchema = z.object({
  name: z.string().min(1).max(100),
  trigger: z.enum(['submission', 'schedule']),
  schedule: z.object({
    frequency: z.enum(['daily', 'weekly', 'monthly']),
    dayOfWeek: z.enum(WEEKDAYS).nullable().optional(),
    dayOfMonth: z.number().int().min(1).max(28).nullable().optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('HH:mm, default 09:00'),
    timezone: z.string().nullable().optional().describe('IANA name; only when the user gives one'),
  }).nullable().optional(),
  conditions: z.object({
    combinator: z.enum(['all', 'any']),
    terms: z.array(conditionSchema).min(1).max(MAX_AI_AUTOMATION_CONDITIONS),
  }).nullable().optional().describe('Only for responses whose answers match'),
  waitBefore: z.object({
    amount: z.number().int().positive(),
    unit: z.enum(['minutes', 'hours', 'days']),
  }).nullable().optional().describe('Submission only, max 30 days'),
  actions: z.array(z.discriminatedUnion('type', [emailActionSchema, webhookActionSchema, sheetActionSchema])).min(1).max(MAX_AI_AUTOMATION_ACTIONS),
});

export type ProposeAutomationInput = z.infer<typeof proposeAutomationInputSchema>;

export interface AutomationProposalSummary {
  trigger:
    | { kind: 'submission' }
    | { kind: 'schedule'; frequency: 'daily' | 'weekly' | 'monthly'; dayOfWeek: Weekday | null; dayOfMonth: number | null; time: string; timezone: string };
  combinator: 'all' | 'any';
  conditions: Array<{ fieldLabel: string; operator: AIConditionOperator; value: string | null }>;
  wait: { amount: number; unit: DelayUnit } | null;
  actions: Array<
    | { type: 'email'; recipients: string | null; recipientFieldLabel: string | null; subject: string; message: string }
    | { type: 'webhook'; url: string }
    | { type: SheetActionType; fileName: string | null }
  >;
}

export interface AutomationProposal {
  type: 'PROPOSE_CREATE_AUTOMATION';
  name: string;
  triggerType: 'form.submitted' | 'schedule';
  triggerConfig: { cron: string; timezone: string } | null;
  graph: AutomationGraph;
  summary: AutomationProposalSummary;
}

export interface AutomationUpdateProposal {
  type: 'PROPOSE_UPDATE_AUTOMATION';
  automationId: string;
  name: string;
  updates: { name?: string; enabled?: boolean };
}

export interface AutomationDeleteProposal {
  type: 'PROPOSE_DELETE_AUTOMATION';
  automationId: string;
  name: string;
}

type Built = { error: string } | AutomationProposal;

/** Five-field cron for the simple schedule shape the AI can describe. */
export function buildScheduleCron(schedule: {
  frequency: 'daily' | 'weekly' | 'monthly';
  dayOfWeek?: Weekday | null;
  dayOfMonth?: number | null;
  time?: string | null;
}): string {
  const [hour, minute] = (schedule.time ?? '09:00').split(':').map((part) => Number(part));
  if (schedule.frequency === 'daily') return `${minute} ${hour} * * *`;
  if (schedule.frequency === 'weekly') return `${minute} ${hour} * * ${WEEKDAYS.indexOf(schedule.dayOfWeek ?? 'monday')}`;
  return `${minute} ${hour} ${schedule.dayOfMonth ?? 1} * *`;
}

function matchOption(options: string[], wanted: string): string | undefined {
  const exact = options.find((option) => option === wanted);
  if (exact !== undefined) return exact;
  const normalized = normalizeUnicodeLabel(wanted);
  if (normalized === '') return undefined;
  const loose = options.filter((option) => normalizeUnicodeLabel(option) === normalized);
  return loose.length === 1 ? loose[0] : undefined;
}

/** One AI condition term -> an engine ConditionRule, using the answer format each field type stores. */
export function resolveAutomationRule(
  field: any,
  operator: AIConditionOperator,
  rawValue: string | number | null | undefined
): { rule: ConditionRule; displayValue: string | null } | { error: string } {
  const label = String(field.label ?? field.id);
  const kind = FIELD_KIND_BY_TYPE[normalizeFieldType(field.type)];
  if (!kind) {
    return { error: `"${label}" can't be checked by an automation created from chat. Leave out that condition, or set it up in the automation editor.` };
  }
  if (!OPERATORS_BY_KIND[kind].includes(operator)) {
    return { error: `"${operator}" can't be used with "${label}". Use one of: ${OPERATORS_BY_KIND[kind].join(', ')}.` };
  }
  if (operator === 'isEmpty' || operator === 'isFilled') {
    return { rule: { fieldId: field.id, operator: FILTER_OPERATOR[operator] }, displayValue: null };
  }
  const text = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
  if (text === '') return { error: `"${operator}" needs a value for "${label}".` };

  let filterOperator = FILTER_OPERATOR[operator];
  let value = text;
  let displayValue = text;

  if (kind === 'number') {
    const num = Number(text);
    if (!Number.isFinite(num)) return { error: `"${text}" is not a valid number for "${label}".` };
    value = String(num);
    displayValue = value;
  } else if (kind === 'date') {
    const iso = /^\d{4}-\d{2}-\d{2}/.exec(text);
    if (!iso) return { error: `"${text}" must be a date in YYYY-MM-DD format for "${label}".` };
    value = iso[0];
    displayValue = value;
    if (operator === 'equals') filterOperator = 'DATE_EQUALS';
  } else if (kind === 'choice' || kind === 'multiChoice') {
    const options = ((field.options ?? []) as unknown[]).map(String);
    const match = matchOption(options, text);
    if (match === undefined) return { error: `"${text}" is not one of the options for "${label}" (${options.join(', ')}).` };
    value = match;
    displayValue = match;
    // A multi-select dropdown stores a list, which equality can't match: check membership instead.
    if (kind === 'choice' && field.multiple === true) {
      filterOperator = operator === 'equals' ? 'CONTAINS' : 'NOT_CONTAINS';
    }
  } else if (kind === 'yesNo') {
    const wanted = normalizeUnicodeLabel(text);
    const labels = getYesNoLabels(field);
    const yesWords = ['yes', 'true', normalizeUnicodeLabel(labels.yes)];
    const noWords = ['no', 'false', normalizeUnicodeLabel(labels.no)];
    if (yesWords.includes(wanted) && !noWords.includes(wanted)) value = 'yes';
    else if (noWords.includes(wanted) && !yesWords.includes(wanted)) value = 'no';
    else return { error: `"${text}" must be yes or no for "${label}".` };
    displayValue = value === 'yes' ? labels.yes : labels.no;
  }

  return { rule: { fieldId: field.id, operator: filterOperator, value }, displayValue };
}

/**
 * Converts the AI input into a real automation graph and validates it with the publishing
 * validator. Pure except for the DNS check on webhook hosts.
 */
export async function buildAutomationProposal(
  input: ProposeAutomationInput,
  ctx: { schema: { pages: any[] }; resolveField: ResolveField; pluginTypes?: string[]; currentUserEmail?: string }
): Promise<Built> {
  const name = input.name.trim();
  if (!name) return { error: 'Give the automation a short name.' };
  const isSchedule = input.trigger === 'schedule';
  const triggerType = isSchedule ? 'schedule' : 'form.submitted';

  // ── Trigger config ──
  let triggerConfig: AutomationProposal['triggerConfig'] = null;
  let triggerSummary: AutomationProposalSummary['trigger'] = { kind: 'submission' };
  if (isSchedule) {
    if (!input.schedule) return { error: 'A scheduled automation needs schedule.frequency (daily, weekly or monthly).' };
    const timezone = input.schedule.timezone?.trim() || 'UTC';
    if (!isValidTimezone(timezone)) return { error: `"${timezone}" is not a valid timezone. Use an IANA name such as "Asia/Kolkata", or leave it out for UTC.` };
    const cron = buildScheduleCron(input.schedule);
    if (!isValidCronExpression(cron) || isCronTooFrequent(cron)) return { error: 'That schedule is not valid. Use a daily, weekly or monthly schedule.' };
    triggerConfig = { cron, timezone };
    triggerSummary = {
      kind: 'schedule',
      frequency: input.schedule.frequency,
      dayOfWeek: input.schedule.frequency === 'weekly' ? (input.schedule.dayOfWeek ?? 'monday') : null,
      dayOfMonth: input.schedule.frequency === 'monthly' ? (input.schedule.dayOfMonth ?? 1) : null,
      time: input.schedule.time ?? '09:00',
      timezone,
    };
    if (input.waitBefore) return { error: 'A wait step only applies to automations that run on each submission. Remove waitBefore for a scheduled summary.' };
  }

  // ── Conditions ──
  const combinator = input.conditions?.combinator ?? 'all';
  const rules: ConditionRule[] = [];
  const conditionSummary: AutomationProposalSummary['conditions'] = [];
  for (const term of input.conditions?.terms ?? []) {
    const field = ctx.resolveField(ctx.schema, term.field);
    if (!field) return { error: `I couldn't find a unique field matching "${term.field}". Use the exact field label.` };
    const resolved = resolveAutomationRule(field, term.operator, term.value);
    if ('error' in resolved) return resolved;
    rules.push(resolved.rule);
    conditionSummary.push({ fieldLabel: String(field.label ?? field.id), operator: term.operator, value: resolved.displayValue });
  }
  if (isSchedule && rules.length > 1 && combinator === 'any') {
    return { error: 'A scheduled summary can only narrow responses with "all" conditions. Use combinator "all" or a single condition.' };
  }

  // ── Actions ──
  const resolveMention = isSchedule
    ? null
    : (reference: string) => {
        const field = ctx.resolveField(ctx.schema, reference);
        return field ? { id: String(field.id), label: String(field.label ?? field.id) } : null;
      };
  const actionNodes: AutomationNode[] = [];
  const sheetNodeIds = new Set<string>();
  const actionSummary: AutomationProposalSummary['actions'] = [];
  for (const action of input.actions) {
    if (action.type === 'webhook') {
      let parsed: URL;
      try { parsed = new URL(action.url); } catch { return { error: `"${action.url}" is not a valid URL.` }; }
      if (parsed.protocol !== 'https:') return { error: 'Webhook URLs must use https.' };
      try {
        await assertOutboundUrlAllowed(action.url);
      } catch (error) {
        if (error instanceof UnsafeUrlError) return { error: `That webhook URL is not allowed: ${error.message}` };
        throw error;
      }
      actionNodes.push({
        id: generateId(),
        type: 'action',
        data: { actionType: 'webhook', name: 'Send to webhook', config: { type: 'webhook', url: action.url } } as any,
      });
      actionSummary.push({ type: 'webhook', url: action.url });
      continue;
    }

    if (action.type !== 'email') {
      const sheet = SHEETS[action.type];
      if (sheet.credentials.some((key) => !process.env[key])) {
        return { error: `${sheet.name} is not set up on this server, so it can't be used in an automation.` };
      }
      const fileName = action.fileName?.trim() || null;
      const node: AutomationNode = {
        id: generateId(),
        type: 'action',
        data: {
          actionType: action.type,
          name: sheet.name,
          config: { type: action.type, ...(fileName && { [sheet.fileNameKey]: fileName }) },
        } as any,
      };
      actionNodes.push(node);
      sheetNodeIds.add(node.id);
      actionSummary.push({ type: action.type, fileName });
      continue;
    }

    if (action.toMe && !ctx.currentUserEmail) {
      return { error: "I don't know your email address here. Ask the user which address should receive it and use recipientEmail." };
    }
    // "email me" resolves to the signed-in user's own address, alongside any fixed addresses.
    const recipientEmail = [action.toMe ? ctx.currentUserEmail : '', action.recipientEmail?.trim() ?? '']
      .filter(Boolean)
      .join(', ');
    const recipientFieldRef = action.recipientField?.trim() || '';
    if (!recipientEmail && !recipientFieldRef) {
      return { error: 'An email action needs a recipient: toMe for the user themselves, recipientEmail (ask the user who should receive it) or, on a submission trigger, a recipientField.' };
    }
    const config: Record<string, unknown> = { type: 'email', subject: action.subject.trim() };
    if (recipientEmail) {
      const { valid, invalid } = validateEmailList(recipientEmail);
      if (invalid.length > 0 || valid.length === 0) return { error: `"${recipientEmail}" is not a valid email address.` };
      config.recipientEmail = Array.from(new Set(parseEmailList(recipientEmail))).join(', ');
    }
    let recipientFieldLabel: string | null = null;
    if (recipientFieldRef) {
      if (isSchedule) return { error: 'A scheduled summary has no single respondent, so it can only email fixed addresses (recipientEmail).' };
      const field = ctx.resolveField(ctx.schema, recipientFieldRef);
      if (!field) return { error: `I couldn't find a unique field matching "${recipientFieldRef}". Use the exact field label.` };
      if (normalizeFieldType(field.type) !== 'email_field') {
        return { error: `"${field.label ?? recipientFieldRef}" is not an email field, so it cannot supply the recipient address.` };
      }
      config.recipientFieldId = field.id;
      config.recipientFieldLabel = field.label;
      recipientFieldLabel = String(field.label ?? field.id);
    }
    const body = plainTextToEmailHtml(action.message, resolveMention);
    if ('error' in body) {
      return {
        error: body.error === 'noResponse'
          ? 'A scheduled summary has no single response, so its message cannot insert answers with {{...}}. Remove the placeholders; the email already includes a table of the new responses.'
          : `I couldn't find a unique field matching "${body.reference}" for the {{...}} placeholder. Use the exact field label.`,
      };
    }
    config.message = body.html;
    if (isSchedule) config.includeDigestTable = true;
    actionNodes.push({
      id: generateId(),
      type: 'action',
      data: { actionType: 'email', name: action.subject.trim().slice(0, 80), config } as any,
    });
    actionSummary.push({
      type: 'email',
      recipients: (config.recipientEmail as string | undefined) ?? null,
      recipientFieldLabel,
      subject: action.subject.trim(),
      message: action.message.trim(),
    });
  }

  // ── Graph ──
  const nodes: AutomationNode[] = [];
  const edges: AutomationEdge[] = [];
  const link = (source: string, target: string, sourceHandle?: 'true' | 'false') =>
    edges.push({ id: generateId(), source, target, ...(sourceHandle ? { sourceHandle } : {}) });
  const trigger: AutomationNode = { id: generateId(), type: 'trigger', data: { triggerType } };
  const end: AutomationNode = { id: generateId(), type: 'end' };
  nodes.push(trigger);
  let previous = trigger.id;
  let pendingHandle: 'true' | undefined;

  if (isSchedule) {
    // Digest gathers responses since the last run; the count check means a quiet period sends nothing.
    const digest: AutomationNode = { id: generateId(), type: 'digest', data: rules.length > 0 ? { filters: rules } : {} };
    const hasResponses: AutomationNode = {
      id: generateId(),
      type: 'condition',
      data: { rules: [{ fieldId: '__digestCount', operator: 'GREATER_THAN', value: '0' }], combinator: 'AND' },
    };
    nodes.push(digest, hasResponses);
    link(previous, digest.id);
    link(digest.id, hasResponses.id);
    link(hasResponses.id, end.id, 'false');
    previous = hasResponses.id;
    pendingHandle = 'true';
  } else {
    if (rules.length > 0) {
      const condition: AutomationNode = {
        id: generateId(),
        type: 'condition',
        data: { rules, combinator: combinator === 'any' ? 'OR' : 'AND' },
      };
      nodes.push(condition);
      link(previous, condition.id);
      link(condition.id, end.id, 'false');
      previous = condition.id;
      pendingHandle = 'true';
    }
    if (input.waitBefore) {
      const delay: AutomationNode = { id: generateId(), type: 'delay', data: { amount: input.waitBefore.amount, unit: input.waitBefore.unit } };
      nodes.push(delay);
      link(previous, delay.id, pendingHandle);
      previous = delay.id;
      pendingHandle = undefined;
    }
  }

  for (const action of actionNodes) {
    nodes.push(action);
    link(previous, action.id, pendingHandle);
    previous = action.id;
    pendingHandle = undefined;
  }
  nodes.push(end);
  link(previous, end.id, pendingHandle);

  const graph: AutomationGraph = { nodes, edges };

  // The same checks publishing runs, so a confirmed proposal is publishable as-is. Spreadsheet steps
  // are the exception: they have no account until the user picks one, so their own issues are expected.
  const result = validateAutomationGraph(graph, { pluginTypes: ctx.pluginTypes ?? getAvailablePluginTypes(), triggerType });
  const issues = [...result.errors, ...(await validateWebhookDestinations(graph))].filter(
    (issue) => !issue.nodeId || !sheetNodeIds.has(issue.nodeId)
  );
  if (issues.length > 0) {
    return { error: `This automation would not be valid: ${issues.map((issue) => issue.message).join(' ')} Nothing was proposed.` };
  }

  return {
    type: 'PROPOSE_CREATE_AUTOMATION',
    name,
    triggerType,
    triggerConfig,
    graph,
    summary: {
      trigger: triggerSummary,
      combinator,
      conditions: conditionSummary,
      wait: input.waitBefore ? { amount: input.waitBefore.amount, unit: input.waitBefore.unit } : null,
      actions: actionSummary,
    },
  };
}

/** The same per-form and per-organization ceilings createAutomation enforces, checked before proposing. */
async function capacityProblem(formId: string): Promise<string | null> {
  const form = await prisma.form.findUnique({ where: { id: formId }, select: { organizationId: true } });
  if (!form) return 'Automations are unavailable for this form.';
  const [formCount, organizationCount] = await Promise.all([
    prisma.automation.count({ where: { formId } }),
    prisma.automation.count({ where: { organizationId: form.organizationId } }),
  ]);
  if (formCount >= MAX_AUTOMATIONS_PER_FORM) {
    return `This form already has the maximum of ${MAX_AUTOMATIONS_PER_FORM} automations. Delete one in Automations before adding another.`;
  }
  if (organizationCount >= MAX_AUTOMATIONS_PER_ORGANIZATION) {
    return `Your organization already has the maximum of ${MAX_AUTOMATIONS_PER_ORGANIZATION} automations.`;
  }
  return null;
}

export const PROPOSE_AUTOMATION_DESCRIPTION =
  'Create an automation: anything that happens after a response (trigger submission) or on a repeating schedule over new responses (trigger schedule). The user checks it in a card and turns it on there. ' +
  'Emails: recipientField for the respondent (thank-you, confirmation), toMe for "email me", recipientEmail for an address the user gave. ' +
  'Write a complete, friendly message; {{Field label}} inserts an answer. Spreadsheets also need an account, which the user picks in the editor. Never ask for secrets or API keys.';

export const NON_OWNER_AUTOMATION_REFUSAL =
  'Only the form owner can set up or change automations from this chat. Nothing was created or changed. Tell the user the form owner can do it under Automations; do not propose any other change instead.';

/** Automation names are written by any editor, so they reach the model as one quoted, tag-free line. */
const quoteName = (name: string): string => JSON.stringify(name.replace(/[<>\s]+/g, ' ').trim().slice(0, 100));

/** Step types only: configs hold recipients, URLs and credentials the model does not need. */
function actionTypesOf(graph: unknown): string {
  const nodes = (graph as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return '';
  const types = nodes.filter((node) => node?.type === 'action').map((node) => String(node?.data?.actionType ?? ''));
  return Array.from(new Set(types.filter(Boolean))).join(',');
}

/**
 * Tools offered to callers who may manage automations (OWNER — see createFormEditTools). Every
 * action the AI can describe delivers data off-platform, which only an OWNER may publish.
 */
export function createAutomationTools(
  schema: { pages: any[] },
  opts: { formId?: string; resolveField: ResolveField; currentUserEmail?: string }
) {
  const { formId, resolveField, currentUserEmail } = opts;
  const findAutomation = (automationId: string) =>
    prisma.automation.findFirst({ where: { id: automationId, formId }, select: { id: true, name: true, status: true } });
  const unavailable = { error: 'Automations are unavailable for this form.' };
  const notFound = (automationId: string) => ({
    error: `Automation ${automationId} not found. Call listAutomations for valid ids.`,
  });

  return {
    listAutomations: tool({
      description:
        'List this form\'s automations. Call before updateAutomation or removeAutomation.',
      inputSchema: z.object({}),
      execute: async () => {
        if (!formId) return { summary: '0 automations', automations: [] };
        const rows = await prisma.automation.findMany({
          where: { formId },
          select: { id: true, name: true, status: true, triggerType: true, graph: true, draftGraph: true },
          orderBy: { createdAt: 'asc' },
        });
        return {
          summary: `${rows.length} automation${rows.length !== 1 ? 's' : ''}`,
          automations: rows.map((row) => {
            // A never-published automation keeps its real steps in the draft
            const graph = row.status === 'DRAFT' ? (row.draftGraph ?? row.graph) : row.graph;
            return `${row.id}|${quoteName(row.name)}|${row.status.toLowerCase()}|${row.triggerType}|${actionTypesOf(graph)}`;
          }),
        };
      },
    }),

    proposeAutomation: tool({
      description: PROPOSE_AUTOMATION_DESCRIPTION,
      inputSchema: proposeAutomationInputSchema,
      execute: async (input) => {
        if (!formId) return unavailable;
        const capacity = await capacityProblem(formId);
        if (capacity) return { error: capacity };
        return buildAutomationProposal(input, { schema, resolveField, currentUserEmail });
      },
    }),

    updateAutomation: tool({
      description:
        'Rename, pause (enabled false) or turn on an existing automation. The user confirms. Its steps are changed in the automation editor.',
      inputSchema: z.object({
        automationId: z.string().min(1),
        name: z.string().min(1).max(100).nullable().optional(),
        enabled: z.boolean().nullable().optional(),
            }),
      execute: async ({ automationId, name, enabled }) => {
        const newName = name?.trim();
        if (!newName && enabled == null) return { error: 'Nothing to change. Provide name and/or enabled.' };
        if (!formId) return unavailable;
        const automation = await findAutomation(automationId);
        if (!automation) return notFound(automationId);
        if (enabled && automation.status === 'DRAFT') {
          return { error: 'This automation is still a draft. The user must review it and turn it on in the automation editor.' };
        }
        const isOn = automation.status === 'ACTIVE';
        const updates = {
          ...(newName && newName !== automation.name && { name: newName }),
          ...(enabled != null && enabled !== isOn && { enabled }),
        };
        if (Object.keys(updates).length === 0) {
          const state = enabled != null ? (isOn ? 'on' : 'off') : `named "${newName}"`;
          return { error: `This automation is already ${state}. Nothing was proposed.` };
        }
        return {
          type: 'PROPOSE_UPDATE_AUTOMATION',
          automationId,
          name: automation.name,
          updates,
        } satisfies AutomationUpdateProposal;
      },
    }),

    removeAutomation: tool({
      description:
        'Delete an existing automation. The user confirms first.',
      inputSchema: z.object({
        automationId: z.string().min(1),
            }),
      execute: async ({ automationId }) => {
        if (!formId) return unavailable;
        const automation = await findAutomation(automationId);
        if (!automation) return notFound(automationId);
        return {
          type: 'PROPOSE_DELETE_AUTOMATION',
          automationId,
          name: automation.name,
        } satisfies AutomationDeleteProposal;
      },
    }),
  };
}

/** For callers without OWNER access: same schema, always refuses, so the model reports it truthfully. */
export function createRefusingAutomationTool() {
  return tool({
    description: PROPOSE_AUTOMATION_DESCRIPTION,
    inputSchema: proposeAutomationInputSchema,
    execute: async () => ({ error: NON_OWNER_AUTOMATION_REFUSAL }),
  });
}
