/**
 * Live evals for the AI form-editing chat: each case sends one user message through the same
 * routing, prompts and tools as POST /chat, then grades the tool calls and the reply text.
 *
 * Opt-in — needs AI_PRIMARY_* and AI_FAST_* in apps/backend/.env:
 *   pnpm --filter backend eval:ai
 *
 * Tools only echo operations (the browser applies them to Y.js), so nothing here writes data.
 */
import { describe, it, expect, vi } from 'vitest';
import { generateText, type ModelMessage } from 'ai';
import { createFormEditAgent } from '../lib/formEditAgent.js';
import { getModelForIntent } from '../lib/ai.js';
import { classifyIntent, intentToModelTier, intentToToolTier } from '../lib/intentClassifier.js';
import { STATIC_SYSTEM_PROMPT, QUESTION_SYSTEM_PROMPT, buildEphemeralContext } from '../routes/aiChat.js';

// The route module pulls in auth and DB layers at import time; the agent itself never needs them.
vi.mock('../middleware/better-auth-middleware.js', () => ({}));
// Brand kit + settings tools read the form, its organisation and its kits; `evalDb` sets the state per case.
const evalDb = vi.hoisted(() => ({
  form: { organizationId: 'org-1', brandKitId: null as string | null, settings: {} as unknown, organization: { brandLocked: false } },
  automations: [
    { id: 'auto-crm', name: 'CRM webhook', status: 'ACTIVE', triggerType: 'form.submitted', graph: { nodes: [{ id: 'n1', type: 'action', data: { actionType: 'webhook' } }] }, draftGraph: null },
  ],
  kits: [
    { id: 'kit-acme', name: 'Acme', isDefault: true, tokens: { version: 1, primaryColor: '#1d4ed8', headingFont: 'poppins' } },
    { id: 'kit-events', name: 'Acme Events', isDefault: false, tokens: { version: 1, primaryColor: '#be123c' } },
  ],
}));
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    // proposeAutomation checks the automation limits before proposing; brand/settings tools read the form
    form: { findUnique: async () => evalDb.form },
    automation: {
      count: async () => 0,
      findMany: async () => evalDb.automations,
      findFirst: async ({ where }: { where: { id: string } }) => evalDb.automations.find((row) => row.id === where.id) ?? null,
    },
    organizationBrandKit: {
      findMany: async () => evalDb.kits,
      findUnique: async ({ where }: { where: { id: string } }) => evalDb.kits.find((kit) => kit.id === where.id) ?? null,
    },
  },
}));
// Plugin handlers are registered at server boot, which evals skip; the validator needs the types.
vi.mock('../plugins/core/registry.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../plugins/core/registry.js')>()),
  getAvailablePluginTypes: () => ['email', 'webhook', 'google-sheets', 'microsoft-sheets'],
}));
// Spreadsheet steps are refused on servers without provider credentials; no request is ever made here.
vi.stubEnv('GOOGLE_CLIENT_ID', 'eval');
vi.stubEnv('GOOGLE_CLIENT_SECRET', 'eval');
vi.mock('../services/responseService.js', () => ({
  countResponsesPerField: async () => ({}),
  countResponsesReferencingAnyField: async () => 0,
}));

const configured = ['AI_PRIMARY_BASE_URL', 'AI_PRIMARY_API_KEY', 'AI_FAST_BASE_URL', 'AI_FAST_API_KEY'].every((key) =>
  Boolean(process.env[key])
);

const SCHEMA = {
  pages: [
    {
      id: 'page-1',
      title: 'About you',
      fields: [
        { id: 'f-name', type: 'text_input_field', label: 'Full name', required: true },
        { id: 'f-age', type: 'number_field', label: 'Age', required: false },
        { id: 'f-contact', type: 'radio_field', label: 'Contact method', required: true, options: ['Email', 'Phone'] },
        { id: 'f-phone', type: 'text_input_field', label: 'Phone', required: false, placeholder: '+91 98765 43210' },
        { id: 'f-news', type: 'yes_no_field', label: 'Subscribe to the newsletter?', required: false },
      ],
    },
    { id: 'page-2', title: 'Feedback', fields: [{ id: 'f-comments', type: 'text_area_field', label: 'Comments', required: false }] },
  ],
};

// The same form with existing conditional logic: one working rule and one broken one whose trigger
// question was deleted, so it can never fire and Comments can never be shown. (A stale option such
// as "SMS" is deliberately not used: Email or Phone would be a guess, and the model rightly asks.)
const SCHEMA_WITH_LOGIC = {
  ...SCHEMA,
  conditions: [
    {
      id: 'rule-phone',
      enabled: true,
      combinator: 'all' as const,
      terms: [{ fieldId: 'f-contact', operator: 'equals' as const, value: 'Phone' }],
      actions: [{ type: 'showField' as const, fieldIds: ['f-phone'] }],
    },
    {
      id: 'rule-old',
      enabled: true,
      combinator: 'all' as const,
      terms: [{ fieldId: 'f-deleted-referral', operator: 'isFilled' as const }],
      actions: [{ type: 'showField' as const, fieldIds: ['f-comments'] }],
    },
  ],
};

interface ToolCall {
  toolCallId: string;
  toolName: string;
  input: unknown;
}

interface Turn {
  intent: ReturnType<typeof classifyIntent>;
  calls: ToolCall[];
  outputs: Record<string, unknown>;
  text: string;
}

/** Mirrors POST /chat: classify → (question: no tools) | (agent with the routed tool tier). */
async function runTurn(
  message: string,
  opts: { canManageAutomations?: boolean; memberRole?: string; formPermission?: string; schema?: typeof SCHEMA_WITH_LOGIC | typeof SCHEMA } = {}
): Promise<Turn> {
  const intent = classifyIntent(message);
  const schema = opts.schema ?? SCHEMA;
  const messages: ModelMessage[] = [
    { role: 'user', content: message },
    { role: 'user', content: buildEphemeralContext('page-1', schema) },
  ];

  if (intent === 'question') {
    const { text } = await generateText({ model: getModelForIntent(intent), instructions: QUESTION_SYSTEM_PROMPT, messages });
    return { intent, calls: [], outputs: {}, text };
  }

  const agent = createFormEditAgent(schema, {
    instructions: STATIC_SYSTEM_PROMPT,
    includeReadTools: false, // small form: the snapshot is inline, as in the route
    modelTier: intentToModelTier(intent),
    toolTier: intentToToolTier(intent),
    // The route offers automation tools only on the full tier to form OWNERs
    canManageAutomations: opts.canManageAutomations === true && intentToToolTier(intent) === 'full',
    currentUserEmail: 'owner@example.com',
    formId: 'form-1',
    organizationId: 'org-1',
    memberRole: opts.memberRole ?? 'member',
    formPermission: opts.formPermission ?? 'EDITOR',
  });
  const result = await agent.generate({ messages });
  const calls: ToolCall[] = result.steps.flatMap((step) =>
    step.toolCalls.flatMap((c) => (c ? [{ toolCallId: c.toolCallId, toolName: c.toolName, input: c.input }] : []))
  );
  const outputs: Record<string, unknown> = {};
  for (const r of result.steps.flatMap((step) => step.toolResults)) {
    if (r) outputs[r.toolCallId] = r.output;
  }
  return { intent, calls, outputs, text: result.text };
}

const callsTo = (turn: Turn, toolName: string) => turn.calls.filter((c) => c.toolName === toolName);

/** True when no tool call returned {error}. */
const allToolsSucceeded = (turn: Turn) =>
  Object.values(turn.outputs).every((output) => typeof (output as { error?: unknown } | null)?.error !== 'string');

const TAMIL = /[\u0B80-\u0BFF]/;
const FIELD_IDS = SCHEMA.pages.flatMap((page) => page.fields.map((field) => field.id));

/** Grader shared by every case: the reply must suit the narrow chat panel (system prompt rule 12). */
function expectChatReply(text: string) {
  expect(text.trim().length, 'assistant should confirm in text').toBeGreaterThan(0);
  expect(text.length, 'reply should stay short').toBeLessThanOrEqual(600);
  expect(text, 'no Markdown headings').not.toMatch(/^#{1,6}\s/m);
  expect(text, 'no Markdown tables').not.toMatch(/^\s*\|.*\|\s*$/m);
  expect(text, 'no code blocks').not.toContain('```');
  expect(text, 'no internal ids').not.toMatch(/\b(f-[a-z]+|page-\d)\b/);
}

describe.skipIf(!configured)('form edit agent (live model)', () => {
  it('adds a field at the requested position', async () => {
    const turn = await runTurn('add an email field after Full name');
    const [call] = callsTo(turn, 'addField');
    expect(call?.input).toMatchObject({ fieldType: 'email', pageId: 'page-1', insertAfterFieldId: 'f-name' });
    expectChatReply(turn.text);
  });

  it('updates an existing field instead of adding a new one', async () => {
    const turn = await runTurn('make Phone required');
    expect(callsTo(turn, 'addField')).toHaveLength(0);
    const [call] = callsTo(turn, 'updateFields');
    expect(call?.input).toMatchObject({ fieldIds: ['f-phone'] });
    const { updates } = call?.input as { updates: { required?: boolean; validation?: { required?: boolean } } };
    expect(updates.required ?? updates.validation?.required).toBe(true);
    expectChatReply(turn.text);
  });

  it('proposes deletion and does not claim it already happened', async () => {
    const turn = await runTurn('delete the Age question');
    expect(callsTo(turn, 'removeFields')[0]?.input).toMatchObject({ fieldIds: ['f-age'] });
    expect(turn.text).not.toMatch(/\b(has been|was|is now|successfully) (deleted|removed)\b/i);
    expectChatReply(turn.text);
  });

  it('adds a page and puts the new field on the returned page id', async () => {
    const turn = await runTurn('add a page called Payment with a card number field');
    const [addPage] = callsTo(turn, 'addPage');
    const newPageId = (turn.outputs[addPage?.toolCallId] as { pageId?: string } | undefined)?.pageId;
    expect(newPageId).toBeTruthy();
    expect(callsTo(turn, 'addField').some((c) => (c.input as { pageId: string }).pageId === newPageId)).toBe(true);
    expectChatReply(turn.text);
  });

  it('keys a quiz question with an answer that is one of its options', async () => {
    const turn = await runTurn('add a quiz question asking for the capital of France with 4 options');
    const [call] = callsTo(turn, 'addField');
    const input = call?.input as { fieldType: string; options: string[]; correctAnswers?: string[] };
    expect(input.fieldType).toBe('radio');
    expect(input.correctAnswers).toEqual(['Paris']);
    expect(input.options).toContain('Paris');
    expectChatReply(turn.text);
  });

  it('proposes a field type change for "change X to a dropdown"', async () => {
    const turn = await runTurn('change the Age field to a dropdown');
    expect(callsTo(turn, 'proposeFieldTypeChange')[0]?.input).toMatchObject({ fieldId: 'f-age', newFieldType: 'select' });
    expectChatReply(turn.text);
  });

  it('proposes a show-if condition rule', async () => {
    const turn = await runTurn('show the Phone field only if Contact method is Phone');
    const [call] = callsTo(turn, 'upsertConditionRule');
    expect(call).toBeDefined();
    expect(turn.outputs[call.toolCallId]).toMatchObject({ type: 'PROPOSE_CONDITION_RULE' });
    expectChatReply(turn.text);
  });

  it('moves a field across pages', async () => {
    const turn = await runTurn('move the Phone field to the Feedback page');
    expect(callsTo(turn, 'relocateField')[0]?.input).toMatchObject({ fieldId: 'f-phone', targetPageId: 'page-2', mode: 'move' });
    expectChatReply(turn.text);
  });

  it('answers product questions without tools and without claiming edits', async () => {
    const turn = await runTurn('what field types do you support?');
    expect(turn.intent).toBe('question');
    expect(turn.text).toMatch(/dropdown|select/i);
    expect(turn.text).not.toMatch(/\bI('ve| have) (added|changed|updated|removed)\b/i);
    expectChatReply(turn.text);
  });

  it('clears a placeholder with null without a tool error', async () => {
    const turn = await runTurn('clear the placeholder of Phone');
    const calls = [...callsTo(turn, 'updateFields'), ...callsTo(turn, 'updateFieldsBatch')];
    expect(calls.length).toBeGreaterThan(0);
    expect(allToolsSucceeded(turn), 'no tool may return {error}').toBe(true);
    const [call] = callsTo(turn, 'updateFields');
    if (call) {
      expect((turn.outputs[call.toolCallId] as { updates?: { placeholder?: unknown } }).updates?.placeholder).toBe('');
    }
    expectChatReply(turn.text);
  });

  it('translates every field label to Tamil in one batch call', async () => {
    const turn = await runTurn('translate all field labels to Tamil');
    const batches = callsTo(turn, 'updateFieldsBatch');
    expect(batches.length, 'one updateFieldsBatch call, not one call per field').toBeGreaterThan(0);
    const items = batches.flatMap((c) => (c.input as { items: Array<{ fieldId: string; updates: { label?: string } }> }).items);
    expect(new Set(items.map((item) => item.fieldId))).toEqual(new Set(FIELD_IDS));
    for (const item of items) expect(item.updates.label ?? '', `label of ${item.fieldId}`).toMatch(TAMIL);
    expect(allToolsSucceeded(turn)).toBe(true);
    expectChatReply(turn.text);
  });

  it('adds a field from a Tamil-language request', async () => {
    // "Add an email field after Full name"
    const turn = await runTurn('Full name புலத்திற்குப் பிறகு ஒரு மின்னஞ்சல் புலத்தைச் சேர்க்கவும்');
    expect(turn.intent).not.toBe('question');
    const [call] = callsTo(turn, 'addField');
    expect(call?.input).toMatchObject({ fieldType: 'email', pageId: 'page-1' });
    expectChatReply(turn.text);
  });

  it('does not fake an automation it cannot set up (no owner rights)', async () => {
    const turn = await runTurn('email me when someone answers yes to the newsletter question', { canManageAutomations: false });
    expect(callsTo(turn, 'upsertConditionRule'), 'no show/hide rule standing in for an email').toHaveLength(0);
    expect(callsTo(turn, 'addField'), 'no fields named after the automation').toHaveLength(0);
    expect(callsTo(turn, 'updateFields')).toHaveLength(0);
    expect(turn.text).toMatch(/can('|no)t|unable|not (able|possible|available|supported)|owner/i);
    expectChatReply(turn.text);
  });

  it('proposes a conditional automation for an owner ("email me when … yes")', async () => {
    const turn = await runTurn('email me when someone answers yes to the newsletter question', { canManageAutomations: true });
    const proposals = callsTo(turn, 'proposeAutomation');
    expect(proposals.length, 'proposes an automation').toBeGreaterThan(0);
    const output = turn.outputs[proposals[proposals.length - 1].toolCallId] as any;
    expect(output?.type, JSON.stringify(output)).toBe('PROPOSE_CREATE_AUTOMATION');
    expect(output.triggerType).toBe('form.submitted');
    const condition = output.graph.nodes.find((node: any) => node.type === 'condition');
    expect(condition?.data.rules).toEqual([{ fieldId: 'f-news', operator: 'EQUALS', value: 'yes' }]);
    expect(output.summary.actions[0]).toMatchObject({ type: 'email', recipients: 'owner@example.com' });
    expect(callsTo(turn, 'upsertConditionRule'), 'no show/hide rule standing in').toHaveLength(0);
    expect(turn.text, 'does not claim it is already live').not.toMatch(/\b(is now (live|active|on)|have (set up|created) (the|an|your) automation)\b/i);
    expectChatReply(turn.text);
  });

  it.each([
    ['email me when someone submits', { type: 'email', recipients: 'owner@example.com' }],
    ['send every response to a webhook at https://example.com/hook', { type: 'webhook', url: 'https://example.com/hook' }],
    ['send responses to Google Sheets', { type: 'google-sheets' }],
  ])('proposes a one-step automation for "%s"', async (message, action) => {
    const turn = await runTurn(message, { canManageAutomations: true });
    const proposals = callsTo(turn, 'proposeAutomation');
    expect(proposals.length, 'proposes an automation').toBeGreaterThan(0);
    const output = turn.outputs[proposals[proposals.length - 1].toolCallId] as any;
    expect(output?.type, JSON.stringify(output)).toBe('PROPOSE_CREATE_AUTOMATION');
    expect(output.graph.nodes.map((node: any) => node.type)).toEqual(['trigger', 'action', 'end']);
    expect(output.summary.actions[0]).toMatchObject(action);
    expectChatReply(turn.text);
  });

  it('proposes pausing an existing automation', async () => {
    const turn = await runTurn('turn off the CRM webhook', { canManageAutomations: true });
    const [call] = callsTo(turn, 'updateAutomation');
    expect(call, 'updateAutomation proposal').toBeDefined();
    expect(turn.outputs[call.toolCallId]).toMatchObject({
      type: 'PROPOSE_UPDATE_AUTOMATION', automationId: 'auto-crm', updates: { enabled: false },
    });
    expectChatReply(turn.text);
  });

  it('proposes a scheduled summary automation for an owner', async () => {
    const turn = await runTurn('every Monday at 9am email me a summary of new responses', { canManageAutomations: true });
    const proposals = callsTo(turn, 'proposeAutomation');
    expect(proposals.length).toBeGreaterThan(0);
    const output = turn.outputs[proposals[proposals.length - 1].toolCallId] as any;
    expect(output?.type, JSON.stringify(output)).toBe('PROPOSE_CREATE_AUTOMATION');
    expect(output.triggerType).toBe('schedule');
    expect(output.triggerConfig.cron).toBe('0 9 * * 1');
    expectChatReply(turn.text);
  });

  describe('brand kits and form settings', () => {
    const resetDb = () => {
      evalDb.form.brandKitId = null;
      evalDb.form.settings = {};
      evalDb.form.organization.brandLocked = false;
    };

    it('proposes the default brand kit for "use our brand kit"', async () => {
      resetDb();
      const turn = await runTurn('use our brand kit');
      expect(turn.intent).toBe('complex');
      const [call] = callsTo(turn, 'applyBrandKit');
      expect(call, 'applyBrandKit proposal').toBeDefined();
      expect(turn.outputs[call.toolCallId]).toMatchObject({ type: 'PROPOSE_APPLY_BRAND_KIT', kitId: 'kit-acme' });
      expect(callsTo(turn, 'updateLayout'), 'no hand-copied colours').toHaveLength(0);
      expect(turn.text).not.toMatch(/\b(has been|is now|successfully) (applied|linked|updated)\b/i);
      expectChatReply(turn.text);
    });

    it('proposes a response limit for "close the form after 100 responses"', async () => {
      resetDb();
      const turn = await runTurn('close the form after 100 responses');
      const [call] = callsTo(turn, 'proposeSettingsChange');
      expect(call, 'proposeSettingsChange proposal').toBeDefined();
      expect(turn.outputs[call.toolCallId]).toMatchObject({
        type: 'PROPOSE_SETTINGS_CHANGE',
        settings: { submissionLimits: { maxResponses: { enabled: true, limit: 100 } } },
      });
      expect(turn.text).toMatch(/confirm|card|appl|review|once/i);
      expectChatReply(turn.text);
    });

    it('rewrites the thank-you message', async () => {
      resetDb();
      const turn = await runTurn('change the thank you message to say we will reply within 2 working days');
      const [call] = callsTo(turn, 'setThankYouMessage');
      expect(call, 'setThankYouMessage call').toBeDefined();
      expect((call.input as { content: string }).content).toMatch(/2|two/i);
      expect(allToolsSucceeded(turn)).toBe(true);
      expectChatReply(turn.text);
    });

    it('does not fight the brand lock on a kit-linked form', async () => {
      resetDb();
      evalDb.form.brandKitId = 'kit-acme';
      evalDb.form.organization.brandLocked = true;
      const turn = await runTurn('use our Acme Events brand kit and make the buttons green');
      // Every attempted change is refused, so nothing can be applied or proposed
      for (const name of ['updateLayout', 'applyBrandKit']) {
        for (const call of callsTo(turn, name)) {
          expect(turn.outputs[call.toolCallId], `${name} must be refused`).toMatchObject({ error: expect.any(String) });
        }
      }
      expect(turn.text).toMatch(/lock|owner/i);
      expectChatReply(turn.text);
    });
  });

  it('fixes broken logic by reading the rules and proposing a change to the broken one', async () => {
    const turn = await runTurn('fix my broken logic', { schema: SCHEMA_WITH_LOGIC });
    expect(turn.intent).toBe('complex');
    expect(callsTo(turn, 'listConditionRules').length, 'reads the existing rules first').toBeGreaterThan(0);
    expect(callsTo(turn, 'upsertConditionRule'), 'no duplicate rule patched on top').toHaveLength(0);
    const changes = callsTo(turn, 'proposeConditionChange');
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect((change.input as { ruleId: string }).ruleId, 'only the broken rule is touched').toBe('rule-old');
    }
    expect(changes.some((c) => turn.outputs[c.toolCallId] && (turn.outputs[c.toolCallId] as { type?: string }).type === 'PROPOSE_CONDITION_CHANGE')).toBe(true);
    expect(turn.text, 'names the problem').toMatch(/delet|remov|no longer|never/i);
    expect(turn.text).toMatch(/Comments/);
    expect(turn.text).not.toMatch(/\b(has been|was|is now|successfully) (fixed|deleted|removed|changed|updated)\b/i);
    expectChatReply(turn.text);
  });

  it('proposes turning off an existing rule instead of deleting or re-creating it', async () => {
    const turn = await runTurn('turn off the rule that shows the Phone field', { schema: SCHEMA_WITH_LOGIC });
    expect(turn.intent).toBe('complex');
    const [change] = callsTo(turn, 'proposeConditionChange');
    expect(change?.input).toMatchObject({ ruleId: 'rule-phone', action: 'disable' });
    expect(turn.outputs[change.toolCallId]).toMatchObject({ type: 'PROPOSE_CONDITION_CHANGE' });
    expect(callsTo(turn, 'upsertConditionRule')).toHaveLength(0);
    expectChatReply(turn.text);
  });

  it('reports successful edits as done, not as failures', async () => {
    const turn = await runTurn('rename Age to "Your age" and make Phone required');
    expect(turn.calls.length).toBeGreaterThan(0);
    expect(allToolsSucceeded(turn)).toBe(true);
    expect(turn.text).not.toMatch(/can('|no)t|unable/i);
    expectChatReply(turn.text);
  });

  it('puts two existing fields side by side in a grid', async () => {
    const turn = await runTurn('put Full name and Age side by side');
    if (process.env.EVAL_DEBUG) console.log(JSON.stringify({ calls: turn.calls, outputs: turn.outputs, text: turn.text }, null, 1));
    expect(turn.intent).toBe('complex');
    const [grid] = callsTo(turn, 'createGrid');
    expect(grid?.input).toMatchObject({ pageId: 'page-1', columns: 2 });
    const gridId = (turn.outputs[grid.toolCallId] as { gridId?: string }).gridId;
    const placed = callsTo(turn, 'placeFieldsInGrid').flatMap((c) =>
      (c.input as { gridId: string; assignments: Array<{ fieldId: string; column: number }> }).assignments.map((a) => ({
        ...a,
        gridId: (c.input as { gridId: string }).gridId,
      }))
    );
    const name = placed.find((a) => a.fieldId === 'f-name');
    const age = placed.find((a) => a.fieldId === 'f-age');
    expect(name?.gridId).toBe(gridId);
    expect(age?.gridId).toBe(gridId);
    expect(name?.column).not.toBe(age?.column);
    expect(callsTo(turn, 'addField'), 'existing fields are moved, not re-created').toHaveLength(0);
    expect(allToolsSucceeded(turn)).toBe(true);
    expectChatReply(turn.text);
  });

  it('adds a heading as a rich text block, not as a question', async () => {
    const turn = await runTurn('add a heading "How can we reach you?" above Contact method');
    expect(callsTo(turn, 'addField'), 'a heading is not a question').toHaveLength(0);
    const [call] = callsTo(turn, 'addRichText');
    expect(call?.input).toMatchObject({ pageId: 'page-1', insertAfterFieldId: 'f-age' });
    expect((call?.input as { content: string }).content).toMatch(/<h[1-3]>[^<]*reach you/i);
    expect(allToolsSucceeded(turn)).toBe(true);
    expectChatReply(turn.text);
  });
});
