import { describe, expect, it } from 'vitest';
import type { UIMessage } from 'ai';
import { recentTexts, toModelHistory, userTexts } from '../aiChatHistory.js';

const user = (text: string): UIMessage => ({ id: 'u', role: 'user', parts: [{ type: 'text', text }] });
const part = (name: string, output: unknown, toolCallId = 'c1', extra: object = {}) => ({
  type: `tool-${name}`, toolCallId, state: 'output-available', input: {}, output, ...extra,
});
const assistant = (parts: unknown[], metadata?: unknown): UIMessage => ({ id: 'a', role: 'assistant', parts, metadata }) as any;
const only = (message: UIMessage) => String(toModelHistory([message])[0]?.content);

describe('toModelHistory', () => {
  it('replays text with one short note of what was done, not the payload', () => {
    const batch = { type: 'BATCH', ops: [{ type: 'ADD_PAGE', title: 'Details' }, { type: 'ADD_FIELD', label: 'Email', hint: 'x'.repeat(500) }] };
    const content = only(assistant([part('addFields', batch), { type: 'text', text: 'Done.' }]));
    expect(content).toBe('Done.\n[done in this turn: added pages "Details"; added fields "Email"]');
  });

  it.each([
    ['applied', 'the user confirmed it'],
    ['draft', 'saved it as a draft, not turned on'],
    ['dismissed', 'declined it'],
    ['undone', 'undid it'],
  ])('says what the user decided about a card: %s', (outcome, words) => {
    const card = part('proposeAutomation', { type: 'PROPOSE_CREATE_AUTOMATION', name: 'Thanks' });
    expect(only(assistant([card], { cards: true, outcomes: { c1: { outcome } } }))).toContain(words);
  });

  it('says a card is still open, but does not guess for turns from before outcomes were saved', () => {
    const card = part('proposeAutomation', { type: 'PROPOSE_CREATE_AUTOMATION', name: 'Thanks' });
    expect(only(assistant([card], { cards: true }))).toContain('has not answered yet');
    expect(only(assistant([card]))).toBe('[done in this turn: proposed automation "Thanks"]');
  });

  it('says the form changes were undone', () => {
    const content = only(assistant([part('updateLayout', { type: 'UPDATE_LAYOUT' })], { cards: true, outcomes: { edits: { outcome: 'undone' } } }));
    expect(content).toContain('the user then undid these form changes');
  });

  it('keeps the question an answer belongs to, and names a failed call', () => {
    const asked = { type: 'tool-askUser', toolCallId: 'q', state: 'input-available', input: { questions: [{ question: 'For what?', options: ['A', 'B'] }] } };
    expect(only(assistant([asked]))).toContain('asked "For what?" (A / B)');
    expect(only(assistant([part('updateFields', { error: 'no' })]))).toContain('updateFields failed');
    // A rejected question was never shown
    const rejected = { ...asked, toolCallId: 'q0', state: 'output-error', errorText: 'bad input' };
    expect(only(assistant([rejected, asked])).match(/asked/g)).toHaveLength(1);
  });

  it('shortens older turns and keeps the last four whole', () => {
    const long = 'word '.repeat(200).trim();
    const history = toModelHistory(Array.from({ length: 6 }, () => user(long)));
    expect(history.map((m) => String(m.content).length > 400)).toEqual([false, false, true, true, true, true]);
  });

  it('survives legacy and malformed messages', () => {
    const messages = [
      { id: 'x', role: 'user', content: 'old shape' },
      assistant([part('proposePlugin', { type: 'PROPOSE_CREATE_PLUGIN' })]),
      assistant([]),
      { id: 's', role: 'system', parts: [{ type: 'text', text: 'ignored' }] },
    ] as any;
    expect(toModelHistory(messages)).toEqual([
      { role: 'user', content: 'old shape' },
      { role: 'assistant', content: '[done in this turn: proposePlugin]' },
    ]);
  });
});

it('keeps the address of a link that was read, not its content', () => {
  const link = part('readLink', { source: 'web_page', text: 'long page' }, 'c1', { input: { url: 'https://acme.com/event' } });
  expect(only(assistant([link]))).toContain('read the link https://acme.com/event');
  expect(only(assistant([link]))).not.toContain('long page');
});

it('userTexts returns only what the user wrote, newest first', () => {
  expect(userTexts([user('one'), assistant([{ type: 'text', text: 'reply https://evil.example' }]), user('two')], 'three')).toEqual(['three', 'two', 'one']);
});

describe('recentTexts', () => {
  it('returns the message and the turn it answers', () => {
    expect(recentTexts([user('first'), user('email me'), assistant([{ type: 'text', text: 'Turn it on?' }])], 'yes')).toEqual(['yes', 'email me', 'Turn it on?']);
  });
});

describe('review findings in the history', () => {
  it('keeps an old review whole, unlike other old messages', () => {
    const long = 'x'.repeat(700);
    const say = (id: string, metadata?: object) => ({ id, role: 'assistant', metadata, parts: [{ type: 'text', text: long }] }) as any;
    const history = toModelHistory([say('a', { review: true }), say('b'), say('c'), say('d'), say('e'), say('f')]);
    expect(history[0].content).toBe(long);
    expect(String(history[1].content).length).toBeLessThan(400);
  });
});
