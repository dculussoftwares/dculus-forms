import { act, renderHook } from '@testing-library/react';
import * as Y from 'yjs';
import { useAIChat } from '../useAIChat';
import type { FormEditAgentUIMessage } from '../../lib/aiAgentTypes';

const mockApplyAIOp = jest.fn();
const mockSaveOutcome = jest.fn();
const mockSend = jest.fn();
const mockRegenerate = jest.fn();
let mockChats: Record<string, unknown[]> = {};
let mockStatus = 'ready';
let mockOnError: (error: Error) => void;
let mockStoredMessages: unknown[] = [];
let mockState: any;

jest.mock('ai', () => ({ DefaultChatTransport: jest.fn() }));
// Like the SDK, each conversation id has its own messages
jest.mock('@ai-sdk/react', () => ({
  useChat: ({ id, onError }: { id: string; onError: (error: Error) => void }) => {
    mockOnError = onError;
    return { messages: mockChats[id] ?? [], sendMessage: mockSend, regenerate: mockRegenerate, status: mockStatus, stop: jest.fn() };
  },
}));
jest.mock('@apollo/client/react', () => ({
  useQuery: (doc: string, { skip }: { skip?: boolean }) => ({
    data: doc === 'GET' && !skip ? { getAIChatConversation: { messages: mockStoredMessages } } : undefined,
    loading: false,
    refetch: jest.fn(),
  }),
  useMutation: () => [jest.fn()],
}));
jest.mock('../../graphql/aiChat', () => ({ LIST_AI_CHAT_CONVERSATIONS: 'LIST', GET_AI_CHAT_CONVERSATION: 'GET' }));
jest.mock('../../lib/applyAIOp', () => ({ applyAIOp: (...args: unknown[]) => mockApplyAIOp(...args) }));
jest.mock('../../lib/aiChatApi', () => ({ saveCardOutcome: (...args: unknown[]) => mockSaveOutcome(...args) }));
jest.mock('../../lib/config', () => ({
  getApiBaseUrl: () => 'http://api.test',
  isCardFormsEnabled: () => true,
  isGridLayoutEnabled: () => true,
}));
jest.mock('@dculus/ui', () => ({ toastError: jest.fn() }));
jest.mock('@dculus/utils', () => ({ trackEvent: jest.fn() }));
jest.mock('../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: Object.assign((selector: (s: unknown) => unknown) => selector(mockState), { getState: () => mockState }),
}));
jest.mock('../useTranslation', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

const reply = (id: string, ...ops: any[]): FormEditAgentUIMessage => ({
  id,
  role: 'assistant',
  parts: ops.map((op, i) => ({ type: 'tool-x', toolCallId: op.callId ?? `${id}-${i}`, state: 'output-available', output: op })),
}) as FormEditAgentUIMessage;
const edit = (title: string) => ({ type: 'RENAME_PAGE', title });

let doc: Y.Doc;
const title = () => doc.getMap('formSchema').get('title');

function open(formId = 'form-a') {
  const hook = renderHook((props: { formId: string }) => useAIChat({ ...props, organizationId: 'o1' }), { initialProps: { formId } });
  act(() => hook.result.current.selectConversation('conv-a'));
  return hook;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockChats = {};
  mockStatus = 'ready';
  mockStoredMessages = [];
  doc = new Y.Doc();
  mockState = { ydoc: doc, pages: [{ id: 'p1' }], selectedPageId: 'p1', setSelectedPage: jest.fn() };
  mockApplyAIOp.mockImplementation((op: any) => void doc.getMap('formSchema').set('title', op.title));
});

describe('useAIChat: applying edits', () => {
  it('applies each result once, and leaves cards to the user', () => {
    const { rerender } = open();
    mockChats['conv-a'] = [reply('m1', edit('A'), { type: 'PROPOSE_DELETE_PAGE' }, { error: 'no' })];
    rerender({ formId: 'form-a' });
    mockChats['conv-a'] = [...mockChats['conv-a']];
    rerender({ formId: 'form-a' });
    expect(mockApplyAIOp).toHaveBeenCalledTimes(1);
    expect(mockApplyAIOp).toHaveBeenCalledWith(edit('A'), expect.anything(), 'form-a');
  });

  it('does not apply messages loaded from the server again', () => {
    const stored = reply('old', edit('Old'));
    mockStoredMessages = [{ id: 'row', data: stored }];
    mockChats['conv-a'] = [stored];
    const { rerender } = open();
    rerender({ formId: 'form-a' });
    expect(mockApplyAIOp).not.toHaveBeenCalled();
  });

  it('ignores what a response for the previous form still streams in', () => {
    const { result, rerender } = open();
    mockChats['conv-a'] = [reply('m1', edit('A'))];
    rerender({ formId: 'form-a' });
    mockChats['conv-a'] = [reply('m1', edit('A'), edit('B'))];
    rerender({ formId: 'form-b' });
    expect(result.current.activeConversationId).toBeNull();
    expect(result.current.messages).toEqual([]);
    expect(mockApplyAIOp).toHaveBeenCalledTimes(1);
  });
});

describe('useAIChat: undo', () => {
  it('takes back one turn at a time, never the user\'s own typing, and remembers it', () => {
    const { result, rerender } = open();
    doc.getMap('formSchema').set('title', 'Mine');
    act(() => void result.current.sendMessage('one'));
    mockChats['conv-a'] = [reply('m1', edit('A1'), edit('A2'))];
    rerender({ formId: 'form-a' });
    act(() => void result.current.sendMessage('two'));
    mockChats['conv-a'] = [...mockChats['conv-a'], reply('m2', edit('B'))];
    rerender({ formId: 'form-a' });
    doc.getMap('formSchema').set('subtitle', 'typed after');

    expect(result.current.undoableMessageId).toBe('m2');
    act(() => result.current.undoMessage('m1'));
    expect(title()).toBe('B'); // only the latest turn can be undone
    act(() => result.current.undoMessage('m2'));
    expect(title()).toBe('A2');
    expect(mockSaveOutcome).toHaveBeenCalledWith({ conversationId: 'conv-a', messageId: 'm2', toolCallId: 'edits', outcome: 'undone' });
    expect(result.current.outcomesOf(reply('m2')).edits).toEqual({ outcome: 'undone' });

    act(() => result.current.undoMessage('m1'));
    expect(title()).toBe('Mine');
    expect(doc.getMap('formSchema').get('subtitle')).toBe('typed after');
    expect(result.current.undoableMessageId).toBeNull();
  });

  it('leaves the turn before alone when Cmd+Z already took the latest one back', () => {
    const { result, rerender } = open();
    act(() => void result.current.sendMessage('one'));
    mockChats['conv-a'] = [reply('m1', edit('A'))];
    rerender({ formId: 'form-a' });
    const builderUndo = new Y.UndoManager([doc.getMap('formSchema')], { captureTimeout: 0 });
    act(() => void result.current.sendMessage('two'));
    mockChats['conv-a'] = [...mockChats['conv-a'], reply('m2', edit('B'))];
    rerender({ formId: 'form-a' });
    builderUndo.undo();
    expect(title()).toBe('A');

    act(() => result.current.undoMessage('m2'));
    expect(title()).toBe('A');
    expect(result.current.undoableMessageId).toBe('m1');
    act(() => result.current.undoMessage('m1'));
    expect(title()).toBeUndefined();
  });

  it('offers no undo for a turn that changed nothing', () => {
    const { result, rerender } = open();
    mockApplyAIOp.mockImplementation(() => undefined);
    mockChats['conv-a'] = [reply('m1', edit('A'))];
    rerender({ formId: 'form-a' });
    expect(result.current.undoableMessageId).toBeNull();
  });
});

describe('useAIChat: card decisions', () => {
  it('shows a new decision over the stored ones and saves it', () => {
    const { result } = open();
    const message = { ...reply('m1'), metadata: { cards: true, outcomes: { c1: { outcome: 'dismissed' } } } } as FormEditAgentUIMessage;
    act(() => result.current.resolveCard('m1', 'c2', 'applied', 'auto-1'));
    expect(result.current.outcomesOf(message)).toEqual({ c1: { outcome: 'dismissed' }, c2: { outcome: 'applied', resultId: 'auto-1' } });
    expect(mockSaveOutcome).toHaveBeenCalledWith({ conversationId: 'conv-a', messageId: 'm1', toolCallId: 'c2', outcome: 'applied', resultId: 'auto-1' });
  });
});

describe('useAIChat: errors', () => {
  it.each([
    ['AI_BUSY', 'busy', true],
    [JSON.stringify({ error: 'Too many AI requests, slow down' }), 'tooMany', true],
    [JSON.stringify({ error: 'AI credit limit reached' }), 'credits', false],
    [JSON.stringify({ error: 'Message is too long' }), 'tooLong', false],
    ['Failed to fetch', 'failed', true],
  ])('%s is shown as "%s"', (text, kind, retryable) => {
    const { result } = open();
    mockChats['conv-a'] = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }];
    act(() => mockOnError(new Error(text)));
    expect(result.current.errorKind).toBe(kind);
    expect(result.current.canRetry).toBe(retryable);
  });

  it('repeats a failed turn, but not one that already changed the form', () => {
    const { result, rerender } = open();
    mockChats['conv-a'] = [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }];
    act(() => mockOnError(new Error('AI_BUSY')));
    act(() => result.current.retry());
    expect(mockRegenerate).toHaveBeenCalledTimes(1);
    expect(result.current.errorKind).toBeNull();

    mockChats['conv-a'] = [...mockChats['conv-a'], reply('m1', edit('A'))];
    rerender({ formId: 'form-a' });
    act(() => mockOnError(new Error('AI_BUSY')));
    expect(result.current.canRetry).toBe(false);
  });
});
