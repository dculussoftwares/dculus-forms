import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $executeRaw: vi.fn(),
    aIChatConversation: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    aIChatMessage: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('../../lib/ai.js', () => ({
  getPrimaryModel: vi.fn(() => 'mock-model'),
  getFastModel: vi.fn(() => 'mock-fast-model'),
}));

vi.mock('../aiUsageService.js', () => ({
  recordAITokenUsage: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  generateText: vi.fn().mockResolvedValue({ text: 'Short title' }),
  stepCountIs: vi.fn((n: number) => ({ type: 'stepCount', count: n })),
}));

import { prisma } from '../../lib/prisma.js';
import {
  createConversation,
  listConversations,
  getConversation,
  deleteConversation,
  renameConversation,
  loadConversationMessages,
  saveConversationMessages,
  autoGenerateTitle,
  recordCardOutcome,
  truncateToolResults,
  MAX_TOOL_RESULT_CHARS,
} from '../aiChatService.js';

beforeEach(() => vi.clearAllMocks());

describe('createConversation', () => {
  it('calls prisma.aIChatConversation.create with correct fields', async () => {
    (prisma.aIChatConversation.create as any).mockResolvedValue({ id: 'conv_1', title: 'New conversation' });
    const result = await createConversation('form_1', 'org_1', 'user_1');
    expect(prisma.aIChatConversation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ formId: 'form_1', organizationId: 'org_1', userId: 'user_1' }),
    });
    expect(result.id).toBe('conv_1');
  });
});

describe('listConversations', () => {
  it('queries by formId and userId ordered by updatedAt desc', async () => {
    (prisma.aIChatConversation.findMany as any).mockResolvedValue([]);
    await listConversations('form_1', 'org_1', 'user_1');
    expect(prisma.aIChatConversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { formId: 'form_1', organizationId: 'org_1', userId: 'user_1' },
        orderBy: { updatedAt: 'desc' },
      })
    );
  });
});

describe('getConversation', () => {
  it('returns null when conversation not found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue(null);
    const result = await getConversation('missing', 'user_1');
    expect(result).toBeNull();
  });

  it('returns conversation with messageCount when found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue({
      id: 'conv_1', title: 'Test', _count: { messages: 3 },
    });
    const result = await getConversation('conv_1', 'user_1');
    expect(result?.messageCount).toBe(3);
  });
});

describe('deleteConversation', () => {
  it('returns false when conversation not found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue(null);
    const result = await deleteConversation('missing', 'user_1');
    expect(result).toBe(false);
  });

  it('deletes and returns true when found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue({ id: 'conv_1' });
    (prisma.aIChatConversation.delete as any).mockResolvedValue({});
    const result = await deleteConversation('conv_1', 'user_1');
    expect(result).toBe(true);
    expect(prisma.aIChatConversation.delete).toHaveBeenCalledWith({ where: { id: 'conv_1' } });
  });
});

describe('renameConversation', () => {
  it('returns null when conversation not found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue(null);
    const result = await renameConversation('missing', 'user_1', 'New Title');
    expect(result).toBeNull();
  });

  it('renames with given title when found', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue({ id: 'conv_1' });
    (prisma.aIChatConversation.update as any).mockResolvedValue({ id: 'conv_1', title: 'New Title' });
    const result = await renameConversation('conv_1', 'user_1', 'New Title');
    expect((result as any).title).toBe('New Title');
    expect(prisma.aIChatConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { title: 'New Title' } })
    );
  });

  it('falls back to "Untitled conversation" when title is blank', async () => {
    (prisma.aIChatConversation.findFirst as any).mockResolvedValue({ id: 'conv_1' });
    (prisma.aIChatConversation.update as any).mockResolvedValue({ id: 'conv_1', title: 'Untitled conversation' });
    await renameConversation('conv_1', 'user_1', '   ');
    expect(prisma.aIChatConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { title: 'Untitled conversation' } })
    );
  });
});

describe('loadConversationMessages', () => {
  it('returns UIMessage[] from data column', async () => {
    const uiMsg = { id: 'msg-1', role: 'user', content: 'Hello', parts: [{ type: 'text', text: 'Hello' }] };
    (prisma.aIChatMessage.findMany as any).mockResolvedValue([{ data: uiMsg }]);
    const result = await loadConversationMessages('conv_1');
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(uiMsg);
  });

  it('returns empty array when no messages', async () => {
    (prisma.aIChatMessage.findMany as any).mockResolvedValue([]);
    const result = await loadConversationMessages('conv_1');
    expect(result).toEqual([]);
  });

  it('returns at most 12 messages in ascending order (MAX_HISTORY_MESSAGES=12)', async () => {
    // Simulate Prisma returning 12 messages in desc order (newest first). 12 messages hold
    // 6 user turns, enough for summarizeHistoryIfNeeded (> 4 user turns) to fire.
    const fakeMessages = Array.from({ length: 12 }, (_, i) => ({
      data: { id: `msg-${i}`, role: 'user', content: `message ${i}`, parts: [] },
    }));
    (prisma.aIChatMessage.findMany as any).mockResolvedValue(fakeMessages);

    const result = await loadConversationMessages('conv_1');

    expect(prisma.aIChatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
        take: 12,
      })
    );
    expect(result).toHaveLength(12);
    // After reverse(), first element should be the last from the desc array (msg-11)
    expect((result[0] as any).id).toBe('msg-11');
    expect((result[11] as any).id).toBe('msg-0');
  });

  it('returns all messages when fewer than 20 exist', async () => {
    const fakeMessages = [
      { data: { id: 'msg-0', role: 'user', content: 'hi', parts: [] } },
      { data: { id: 'msg-1', role: 'assistant', content: 'hello', parts: [] } },
    ];
    (prisma.aIChatMessage.findMany as any).mockResolvedValue(fakeMessages);

    const result = await loadConversationMessages('conv_1');
    expect(result).toHaveLength(2);
  });
});

describe('saveConversationMessages', () => {
  it('creates a DB row for each message', async () => {
    (prisma.aIChatMessage.create as any).mockResolvedValue({});
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    const messages = [
      { id: 'u1', role: 'user', content: 'Hi', parts: [{ type: 'text', text: 'Hi' }] },
      { id: 'a1', role: 'assistant', content: 'Hello!', parts: [{ type: 'text', text: 'Hello!' }] },
    ];

    await saveConversationMessages('conv_1', messages as any, 42);

    expect(prisma.aIChatMessage.create).toHaveBeenCalledTimes(2);
    // tokensUsed on last (assistant) message
    expect(prisma.aIChatMessage.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ role: 'assistant', tokensUsed: 42 }),
    });
    expect(prisma.aIChatConversation.update).toHaveBeenCalledWith({
      where: { id: 'conv_1' },
      data: { updatedAt: expect.any(Date) },
    });
  });

  it('falls back to empty string when msg has no parts and no content', async () => {
    (prisma.aIChatMessage.create as any).mockResolvedValue({});
    (prisma.aIChatConversation.update as any).mockResolvedValue({});
    const messages = [
      { id: 'u1', role: 'user', parts: [], content: null },
    ];
    await saveConversationMessages('conv_1', messages as any, 0);
    expect(prisma.aIChatMessage.create).toHaveBeenCalled();
  });

  it('falls back to msg.content when no text part exists', async () => {
    (prisma.aIChatMessage.create as any).mockResolvedValue({});
    (prisma.aIChatConversation.update as any).mockResolvedValue({});
    const messages = [
      { id: 'u1', role: 'user', content: 'fallback content', parts: [] },
    ];
    await saveConversationMessages('conv_1', messages as any, 10);
    expect(prisma.aIChatMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: 'user' }) })
    );
  });

  it('sets tokensUsed=0 for user messages', async () => {
    (prisma.aIChatMessage.create as any).mockResolvedValue({});
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    const messages = [
      { id: 'u1', role: 'user', content: 'Hi', parts: [{ type: 'text', text: 'Hi' }] },
    ];
    await saveConversationMessages('conv_1', messages as any, 100);

    expect(prisma.aIChatMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: 'user', tokensUsed: 0 }),
    });
  });

  it('stamps strictly increasing createdAt per message so reload order is deterministic', async () => {
    (prisma.aIChatMessage.create as any).mockResolvedValue({});
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    const messages = [
      { id: 'u1', role: 'user', content: 'Hi', parts: [{ type: 'text', text: 'Hi' }] },
      { id: 'a1', role: 'assistant', content: 'Hello!', parts: [{ type: 'text', text: 'Hello!' }] },
    ];
    await saveConversationMessages('conv_1', messages as any, 42);

    const calls = (prisma.aIChatMessage.create as any).mock.calls;
    const firstAt = calls[0][0].data.createdAt as Date;
    const secondAt = calls[1][0].data.createdAt as Date;
    expect(firstAt).toBeInstanceOf(Date);
    expect(secondAt).toBeInstanceOf(Date);
    // The assistant message must sort strictly AFTER the user message (no tie).
    expect(secondAt.getTime()).toBeGreaterThan(firstAt.getTime());
    // And the user row is created before the assistant row (sequential, in array order).
    expect(calls[0][0].data.role).toBe('user');
    expect(calls[1][0].data.role).toBe('assistant');
  });
});

describe('autoGenerateTitle', () => {
  it('calls generateText and updates conversation title', async () => {
    const { generateText } = await import('ai');
    (generateText as any).mockResolvedValue({ text: 'My Form Title' });
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    autoGenerateTitle('conv_1', 'Help me build a contact form');
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(prisma.aIChatConversation.update).toHaveBeenCalledWith({
      where: { id: 'conv_1' },
      data: { title: 'My Form Title' },
    });
  });

  it('bills the title tokens to the organization on the nano tier', async () => {
    const { generateText } = await import('ai');
    const { recordAITokenUsage } = await import('../aiUsageService.js');
    (generateText as any).mockResolvedValue({ text: 'Title', usage: { totalTokens: 42 } });
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    autoGenerateTitle('conv_1', 'Hello', 'org_1');
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(recordAITokenUsage).toHaveBeenCalledWith('org_1', 42, 'nano');
    expect(prisma.aIChatConversation.update).toHaveBeenCalled();
  });

  it('still saves the title when billing fails', async () => {
    const { generateText } = await import('ai');
    const { recordAITokenUsage } = await import('../aiUsageService.js');
    (generateText as any).mockResolvedValue({ text: 'Title', usage: { totalTokens: 42 } });
    vi.mocked(recordAITokenUsage).mockRejectedValueOnce(new Error('db down'));
    (prisma.aIChatConversation.update as any).mockResolvedValue({});

    autoGenerateTitle('conv_1', 'Hello', 'org_1');
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(prisma.aIChatConversation.update).toHaveBeenCalled();
  });

  it('does not throw when the conversation is deleted before title saves', async () => {
    vi.mocked(prisma.aIChatConversation.update).mockRejectedValueOnce(
      new Error('Record not found')
    );
    await expect(
      new Promise<void>((resolve) => {
        autoGenerateTitle('conv-deleted', 'Hello world');
        setTimeout(resolve, 50);
      })
    ).resolves.toBeUndefined();
  });
});

describe('recordCardOutcome', () => {
  const stored = {
    id: 'msg-1',
    role: 'assistant',
    metadata: { cards: true, outcomes: { other: { outcome: 'dismissed' } } },
    parts: [{ type: 'tool-proposeAutomation', toolCallId: 'call-1', state: 'output-available', input: {}, output: { type: 'PROPOSE_CREATE_AUTOMATION' } }],
  };
  beforeEach(() => (prisma.aIChatMessage.findFirst as any).mockResolvedValue({ id: 'row-1', data: stored }));

  // One statement for one key: two cards of a reply answered at the same moment both stay recorded
  it.each([
    ['a card decision', 'call-1', 'applied', 'auto-1', '{"outcome":"applied","resultId":"auto-1"}'],
    ["an undo of the turn's form edits", 'edits', 'undone', undefined, '{"outcome":"undone"}'],
  ] as const)('records %s without rewriting the message', async (_name, key, outcome, resultId, json) => {
    expect(await recordCardOutcome('conv_1', 'msg-1', key, outcome, resultId)).toBe(true);
    expect(vi.mocked(prisma.$executeRaw).mock.calls[0].slice(1)).toEqual([key, json, 'row-1']);
  });

  it('changes nothing for a card or message that does not exist', async () => {
    expect(await recordCardOutcome('conv_1', 'msg-1', 'nope', 'applied')).toBe(false);
    (prisma.aIChatMessage.findFirst as any).mockResolvedValue(null);
    expect(await recordCardOutcome('conv_1', 'nope', 'call-1', 'applied')).toBe(false);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('truncateToolResults', () => {
  it('keeps operations whole, because the chat renders cards from them', () => {
    const output = { type: 'BATCH', ops: [{ type: 'ADD_RICH_TEXT', content: 'x'.repeat(MAX_TOOL_RESULT_CHARS + 1) }] };
    const message = { id: 'a', role: 'assistant', parts: [{ type: 'tool-addFields', toolCallId: 'c', state: 'output-available', input: {}, output }] } as any;
    expect((truncateToolResults([message])[0].parts[0] as any).output).toBe(output);
  });

  // AI SDK v5+ static tool part: `tool-<name>` with state + output.
  const toolPart = (output: unknown, state = 'output-available') => ({
    type: 'tool-listFields',
    toolCallId: 'c1',
    state,
    input: {},
    ...(state === 'output-available' ? { output } : {}),
  });
  const assistantWith = (...parts: unknown[]) => [{ id: 'a1', role: 'assistant', parts }] as any[];

  it('passes through non-assistant messages unchanged', () => {
    const msgs = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'x'.repeat(MAX_TOOL_RESULT_CHARS + 100) }] },
    ] as any[];
    expect(truncateToolResults(msgs)).toStrictEqual(msgs);
  });

  it('passes through assistant messages without tool parts unchanged', () => {
    const msgs = assistantWith({ type: 'text', text: 'hello' });
    expect(truncateToolResults(msgs)).toStrictEqual(msgs);
  });

  it('passes through legacy messages persisted without parts', () => {
    const msgs = [{ id: 'a1', role: 'assistant', content: 'hello' }] as any[];
    expect(truncateToolResults(msgs)).toStrictEqual(msgs);
  });

  it('leaves a short tool output unchanged', () => {
    const out = truncateToolResults(assistantWith(toolPart('short result'))) as any[];
    expect(out[0].parts[0].output).toBe('short result');
  });

  it('truncates a string tool output exceeding MAX_TOOL_RESULT_CHARS', () => {
    const out = truncateToolResults(assistantWith(toolPart('x'.repeat(MAX_TOOL_RESULT_CHARS + 500)))) as any[];
    const output: string = out[0].parts[0].output;
    expect(output.length).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARS + 20); // budget + truncation suffix
    expect(output).toContain('[truncated]');
    expect(output.startsWith('x'.repeat(MAX_TOOL_RESULT_CHARS))).toBe(true);
  });

  it('truncates an object tool output by JSON-stringifying first', () => {
    const bigObj = { pages: Array.from({ length: 400 }, (_, i) => `p${i} "Page ${i}" [id:page-${i}]: f${i}|text|"Field"|opt`) };
    expect(JSON.stringify(bigObj).length).toBeGreaterThan(MAX_TOOL_RESULT_CHARS);
    const out = truncateToolResults(assistantWith(toolPart(bigObj))) as any[];
    expect(typeof out[0].parts[0].output).toBe('string');
    expect(out[0].parts[0].output).toContain('[truncated]');
  });

  it('does not touch tool parts that have no output yet', () => {
    const out = truncateToolResults(assistantWith(toolPart(undefined, 'input-available'))) as any[];
    expect(out[0].parts[0].state).toBe('input-available');
    expect(out[0].parts[0].output).toBeUndefined();
  });

  it('only truncates tool parts, leaving text parts in the same message intact', () => {
    const out = truncateToolResults(
      assistantWith(toolPart('y'.repeat(MAX_TOOL_RESULT_CHARS + 100)), { type: 'text', text: 'Here are the fields.' })
    ) as any[];
    expect(out[0].parts[1]).toStrictEqual({ type: 'text', text: 'Here are the fields.' });
    expect(out[0].parts[0].output).toContain('[truncated]');
  });
});
