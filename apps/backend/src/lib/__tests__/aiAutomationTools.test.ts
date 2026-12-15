import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildAutomationProposal,
  buildScheduleCron,
  plainTextToEmailHtml,
  resolveAutomationRule,
  NON_OWNER_AUTOMATION_REFUSAL,
  type ProposeAutomationInput,
} from '../aiAutomationTools.js';
import { createFormEditTools } from '../aiFormEditTools.js';
import { validateAutomationGraph } from '../../services/automation/graphValidator.js';
import { evaluateCondition } from '../../services/automation/conditionEvaluator.js';
import { prisma } from '../prisma.js';
import { assertOutboundUrlAllowed, UnsafeUrlError } from '../urlGuard.js';

vi.mock('../prisma.js', () => ({
  prisma: {
    form: { findUnique: vi.fn() },
    automation: { count: vi.fn(), findMany: vi.fn() },
    formPlugin: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

vi.mock('../urlGuard.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../urlGuard.js')>();
  return { ...actual, assertOutboundUrlAllowed: vi.fn().mockResolvedValue(undefined) };
});

vi.mock('../../plugins/core/registry.js', () => ({
  getAvailablePluginTypes: () => ['email', 'webhook'],
}));

const schema = {
  pages: [
    {
      id: 'page-1',
      fields: [
        { id: 'f-name', type: 'TEXT_INPUT_FIELD', label: 'Full name' },
        { id: 'f-email', type: 'EMAIL_FIELD', label: 'Email' },
        { id: 'f-news', type: 'YES_NO_FIELD', label: 'Subscribe to our newsletter?' },
        { id: 'f-plan', type: 'RADIO_FIELD', label: 'Plan', options: ['Basic', 'Pro'] },
        { id: 'f-topics', type: 'CHECKBOX_FIELD', label: 'Topics', options: ['Sales', 'Support'] },
        { id: 'f-budget', type: 'NUMBER_FIELD', label: 'Budget' },
        { id: 'f-matrix', type: 'MATRIX_FIELD', label: 'Satisfaction grid' },
      ],
    },
  ],
};

// Exact id or exact label; the real resolver is covered by aiFormEditTools tests.
const resolveField = (s: { pages: any[] }, reference: string) =>
  s.pages.flatMap((p) => p.fields).find((f: any) => f.id === reference || f.label.toLowerCase() === reference.toLowerCase()) ?? null;

const ctx = { schema, resolveField, pluginTypes: ['email', 'webhook'] };

const base = (overrides: Partial<ProposeAutomationInput> = {}): ProposeAutomationInput => ({
  name: 'Newsletter alert',
  trigger: 'submission',
  actions: [{ type: 'email', recipientEmail: 'me@example.com', subject: 'New subscriber', message: 'Someone subscribed.' }],
  rationale: 'Requested by the user',
  ...overrides,
});

describe('buildAutomationProposal (submission trigger)', () => {
  it('builds trigger → condition → email → end that passes the publishing validator', async () => {
    const result = await buildAutomationProposal(
      base({ conditions: { combinator: 'all', terms: [{ field: 'Subscribe to our newsletter?', operator: 'equals', value: 'Yes' }] } }),
      ctx
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.type).toBe('PROPOSE_CREATE_AUTOMATION');
    expect(result.triggerType).toBe('form.submitted');
    expect(result.triggerConfig).toBeNull();
    expect(result.graph.nodes.map((n) => n.type)).toEqual(['trigger', 'condition', 'action', 'end']);
    const condition = result.graph.nodes.find((n) => n.type === 'condition') as any;
    expect(condition.data).toEqual({ rules: [{ fieldId: 'f-news', operator: 'EQUALS', value: 'yes' }], combinator: 'AND' });
    // false branch skips to end; true branch reaches the action
    const handles = result.graph.edges.filter((e) => e.source === condition.id).map((e) => e.sourceHandle).sort();
    expect(handles).toEqual(['false', 'true']);
    expect(validateAutomationGraph(result.graph, { pluginTypes: ['email', 'webhook'], triggerType: 'form.submitted' }).valid).toBe(true);
    expect(result.summary.conditions).toEqual([{ fieldLabel: 'Subscribe to our newsletter?', operator: 'equals', value: 'Yes' }]);
    // The built rule matches a real "yes" answer and not a "no"
    expect(evaluateCondition(condition.data.rules, 'AND', { 'f-news': 'yes' })).toBe(true);
    expect(evaluateCondition(condition.data.rules, 'AND', { 'f-news': 'no' })).toBe(false);
  });

  it('chains a wait and several actions, with an email-field recipient and an answer mention', async () => {
    const result = await buildAutomationProposal(
      base({
        waitBefore: { amount: 3, unit: 'days' },
        actions: [
          { type: 'email', recipientField: 'Email', subject: 'Thanks', message: 'Hi {{Full name}},\n\nThanks!' },
          { type: 'webhook', url: 'https://hooks.example.com/x' },
        ],
      }),
      ctx
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.graph.nodes.map((n) => n.type)).toEqual(['trigger', 'delay', 'action', 'action', 'end']);
    const email = result.graph.nodes.find((n) => n.type === 'action' && (n as any).data.actionType === 'email') as any;
    expect(email.data.config.recipientFieldId).toBe('f-email');
    expect(email.data.config.message).toContain('data-lexical-beautiful-mention-value="f-name"');
    expect(email.data.config.message.startsWith('<p>Hi ')).toBe(true);
    const webhook = result.graph.nodes.find((n) => (n as any).data?.actionType === 'webhook') as any;
    expect(webhook.data.config).toEqual({ type: 'webhook', url: 'https://hooks.example.com/x' });
    expect(result.summary.wait).toEqual({ amount: 3, unit: 'days' });
  });

  it('maps "any" to OR and checkbox contains to element membership', async () => {
    const result = await buildAutomationProposal(
      base({
        conditions: {
          combinator: 'any',
          terms: [
            { field: 'Topics', operator: 'contains', value: 'sales' },
            { field: 'Budget', operator: 'greaterThan', value: '5000' },
          ],
        },
      }),
      ctx
    );
    if ('error' in result) throw new Error(result.error);
    const condition = result.graph.nodes.find((n) => n.type === 'condition') as any;
    expect(condition.data.combinator).toBe('OR');
    expect(condition.data.rules).toEqual([
      { fieldId: 'f-topics', operator: 'CONTAINS', value: 'Sales' },
      { fieldId: 'f-budget', operator: 'GREATER_THAN', value: '5000' },
    ]);
    expect(evaluateCondition(condition.data.rules, 'OR', { 'f-topics': ['Sales'] })).toBe(true);
    expect(evaluateCondition(condition.data.rules, 'OR', { 'f-topics': ['Support'], 'f-budget': 10 })).toBe(false);
  });

  it.each([
    [{ conditions: { combinator: 'all' as const, terms: [{ field: 'Nope', operator: 'equals' as const, value: 'x' }] } }, /couldn't find a unique field/],
    [{ conditions: { combinator: 'all' as const, terms: [{ field: 'Plan', operator: 'equals' as const, value: 'Gold' }] } }, /not one of the options/],
    [{ conditions: { combinator: 'all' as const, terms: [{ field: 'Plan', operator: 'greaterThan' as const, value: '1' }] } }, /can't be used with "Plan"/],
    [{ conditions: { combinator: 'all' as const, terms: [{ field: 'Satisfaction grid', operator: 'isFilled' as const }] } }, /automation editor/],
    [{ conditions: { combinator: 'all' as const, terms: [{ field: 'Subscribe to our newsletter?', operator: 'equals' as const, value: 'maybe' }] } }, /must be yes or no/],
    [{ actions: [{ type: 'email' as const, subject: 's', message: 'm' }] }, /needs a recipient/],
    [{ actions: [{ type: 'email' as const, recipientEmail: 'not-an-email', subject: 's', message: 'm' }] }, /not a valid email/],
    [{ actions: [{ type: 'email' as const, recipientField: 'Full name', subject: 's', message: 'm' }] }, /not an email field/],
    [{ actions: [{ type: 'email' as const, recipientEmail: 'a@b.co', subject: 's', message: 'Hi {{Unknown}}' }] }, /placeholder/],
    [{ actions: [{ type: 'webhook' as const, url: 'http://hooks.example.com' }] }, /https/],
    [{ waitBefore: { amount: 31, unit: 'days' as const } }, /would not be valid/],
  ])('returns a helpful error for invalid input %#', async (overrides, message) => {
    const result = await buildAutomationProposal(base(overrides as Partial<ProposeAutomationInput>), ctx);
    expect('error' in result && result.error).toMatch(message);
  });

  it('resolves toMe to the signed-in user and refuses it when the address is unknown', async () => {
    const input = base({ actions: [{ type: 'email', toMe: true, recipientEmail: 'boss@example.com', subject: 's', message: 'm' }] });
    const result = await buildAutomationProposal(input, { ...ctx, currentUserEmail: 'owner@example.com' });
    if ('error' in result) throw new Error(result.error);
    expect(result.summary.actions[0]).toMatchObject({ type: 'email', recipients: 'owner@example.com, boss@example.com' });
    const missing = await buildAutomationProposal(input, ctx);
    expect('error' in missing && missing.error).toMatch(/don't know your email/);
  });

  it('rejects a webhook host the outbound URL guard blocks', async () => {
    vi.mocked(assertOutboundUrlAllowed).mockRejectedValueOnce(new UnsafeUrlError('private address'));
    const result = await buildAutomationProposal(base({ actions: [{ type: 'webhook', url: 'https://internal.example' }] }), ctx);
    expect('error' in result && result.error).toMatch(/not allowed: private address/);
  });
});

describe('buildAutomationProposal (schedule trigger)', () => {
  it('builds trigger → digest → count check → email with a cron trigger config', async () => {
    const result = await buildAutomationProposal(
      base({
        trigger: 'schedule',
        schedule: { frequency: 'weekly', dayOfWeek: 'monday', time: '08:30', timezone: 'Asia/Kolkata' },
        conditions: { combinator: 'all', terms: [{ field: 'Plan', operator: 'equals', value: 'pro' }] },
      }),
      ctx
    );
    if ('error' in result) throw new Error(result.error);
    expect(result.triggerType).toBe('schedule');
    expect(result.triggerConfig).toEqual({ cron: '30 8 * * 1', timezone: 'Asia/Kolkata' });
    expect(result.graph.nodes.map((n) => n.type)).toEqual(['trigger', 'digest', 'condition', 'action', 'end']);
    const digest = result.graph.nodes.find((n) => n.type === 'digest') as any;
    expect(digest.data.filters).toEqual([{ fieldId: 'f-plan', operator: 'EQUALS', value: 'Pro' }]);
    const email = result.graph.nodes.find((n) => n.type === 'action') as any;
    expect(email.data.config.includeDigestTable).toBe(true);
    expect(validateAutomationGraph(result.graph, { pluginTypes: ['email', 'webhook'], triggerType: 'schedule' }).valid).toBe(true);
  });

  it.each([
    [{ schedule: null }, /needs schedule.frequency/],
    [{ schedule: { frequency: 'daily' as const, timezone: 'Mars/Base' } }, /not a valid timezone/],
    [{ schedule: { frequency: 'daily' as const }, actions: [{ type: 'email' as const, recipientField: 'Email', subject: 's', message: 'm' }] }, /fixed addresses/],
    [{ schedule: { frequency: 'daily' as const }, actions: [{ type: 'email' as const, recipientEmail: 'a@b.co', subject: 's', message: '{{Full name}}' }] }, /no single response/],
    [{ schedule: { frequency: 'daily' as const }, waitBefore: { amount: 1, unit: 'days' as const } }, /wait step/],
  ])('returns a helpful error for invalid schedule input %#', async (overrides, message) => {
    const result = await buildAutomationProposal(base({ trigger: 'schedule', ...(overrides as Partial<ProposeAutomationInput>) }), ctx);
    expect('error' in result && result.error).toMatch(message);
  });
});

describe('helpers', () => {
  it('builds daily, weekly and monthly crons', () => {
    expect(buildScheduleCron({ frequency: 'daily' })).toBe('0 9 * * *');
    expect(buildScheduleCron({ frequency: 'weekly', dayOfWeek: 'friday', time: '17:05' })).toBe('5 17 * * 5');
    expect(buildScheduleCron({ frequency: 'monthly', dayOfMonth: 15 })).toBe('0 9 15 * *');
  });

  it('escapes plain-text email bodies', () => {
    expect(plainTextToEmailHtml('a <b>\nc\n\nd', null)).toEqual({ html: '<p>a &lt;b&gt;<br>c</p><p>d</p>' });
  });

  it('resolves a multi-select dropdown equals to membership', () => {
    const result = resolveAutomationRule({ id: 'x', type: 'SELECT_FIELD', label: 'X', options: ['A', 'B'], multiple: true }, 'equals', 'a');
    expect(result).toEqual({ rule: { fieldId: 'x', operator: 'CONTAINS', value: 'A' }, displayValue: 'A' });
  });
});

describe('automation tool gating in createFormEditTools', () => {
  beforeEach(() => {
    vi.mocked(prisma.form.findUnique).mockResolvedValue({ organizationId: 'org-1' } as any);
    vi.mocked(prisma.automation.count).mockResolvedValue(0 as any);
  });

  it('gives owners proposeAutomation and listAutomations on the full tier', () => {
    const keys = Object.keys(createFormEditTools(schema, { toolTier: 'full', canManagePlugins: true, formId: 'form-1' }));
    expect(keys).toEqual(expect.arrayContaining(['proposeAutomation', 'listAutomations']));
  });

  it('never offers automation tools on core or minimal tiers', () => {
    for (const toolTier of ['core', 'minimal'] as const) {
      const keys = Object.keys(createFormEditTools(schema, { toolTier, canManagePlugins: true }));
      expect(keys).not.toContain('proposeAutomation');
      expect(keys).not.toContain('listAutomations');
    }
  });

  it('gives non-owners only a proposeAutomation that refuses', async () => {
    const tools = createFormEditTools(schema, { toolTier: 'full', canManagePlugins: false, formId: 'form-1' }) as any;
    expect(Object.keys(tools)).not.toContain('listAutomations');
    const result = await tools.proposeAutomation.execute(base(), { toolCallId: 't', messages: [] });
    expect(result).toEqual({ error: NON_OWNER_AUTOMATION_REFUSAL });
    expect(prisma.automation.count).not.toHaveBeenCalled();
  });

  it('refuses when the form is at its automation limit', async () => {
    vi.mocked(prisma.automation.count).mockResolvedValueOnce(50 as any).mockResolvedValueOnce(50 as any);
    const tools = createFormEditTools(schema, { toolTier: 'full', canManagePlugins: true, formId: 'form-1' }) as any;
    const result = await tools.proposeAutomation.execute(base(), { toolCallId: 't', messages: [] });
    expect(result.error).toMatch(/maximum of 50 automations/);
  });

  it('proposes for owners using the real field resolver', async () => {
    const tools = createFormEditTools(schema, { toolTier: 'full', canManagePlugins: true, formId: 'form-1' }) as any;
    const result = await tools.proposeAutomation.execute(
      base({ conditions: { combinator: 'all', terms: [{ field: 'newsletter', operator: 'equals', value: 'yes' }] } }),
      { toolCallId: 't', messages: [] }
    );
    expect(result.type).toBe('PROPOSE_CREATE_AUTOMATION');
    expect(result.summary.conditions[0].fieldLabel).toBe('Subscribe to our newsletter?');
  });

  it('lists automations compactly', async () => {
    vi.mocked(prisma.automation.findMany).mockResolvedValue([
      { id: 'a1', name: 'Alert', status: 'DRAFT', triggerType: 'form.submitted' },
    ] as any);
    const tools = createFormEditTools(schema, { toolTier: 'full', canManagePlugins: true, formId: 'form-1' }) as any;
    const result = await tools.listAutomations.execute({}, { toolCallId: 't', messages: [] });
    expect(result).toEqual({ summary: '1 automation', automations: ['a1|"Alert"|draft|form.submitted'] });
  });
});
