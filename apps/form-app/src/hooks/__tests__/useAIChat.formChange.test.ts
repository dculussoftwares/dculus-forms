import { act, renderHook } from '@testing-library/react';
import { useAIChat } from '../useAIChat';

const mockApplyAIOp = jest.fn();
let mockChats: Record<string, unknown[]> = {};

jest.mock('ai', () => ({ DefaultChatTransport: jest.fn() }));
// Like the SDK, each conversation id has its own messages
jest.mock('@ai-sdk/react', () => ({
  useChat: ({ id }: { id: string }) => ({ messages: mockChats[id] ?? [], sendMessage: jest.fn(), status: 'streaming', stop: jest.fn() }),
}));
jest.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: undefined, loading: false, refetch: jest.fn() }),
  useMutation: () => [jest.fn()],
}));
jest.mock('../../graphql/aiChat', () => ({}));
jest.mock('../../lib/applyAIOp', () => ({ applyAIOp: (...args: unknown[]) => mockApplyAIOp(...args) }));
jest.mock('../../lib/config', () => ({
  getApiBaseUrl: () => 'http://api.test',
  isCardFormsEnabled: () => true,
  isGridLayoutEnabled: () => true,
}));
jest.mock('../../store/useFormBuilderStore', () => ({ useFormBuilderStore: () => ({ pages: [] }) }));
jest.mock('../useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../useYjsUndoManager', () => ({
  useYjsUndoManager: () => ({ canUndo: false, beginBatch: jest.fn(), clearBatch: jest.fn(), undo: jest.fn(), getUndoStackDepth: () => 0 }),
}));

const reply = (...tools: string[]) => [
  {
    id: 'm1',
    role: 'assistant',
    parts: tools.map((tool) => ({ type: `tool-${tool}`, toolCallId: `call-${tool}`, state: 'output-available', output: { type: tool } })),
  },
];

describe('useAIChat when the builder moves to another form', () => {
  beforeEach(() => {
    mockApplyAIOp.mockClear();
    mockChats = {};
  });

  it('ignores what a response for the previous form still streams in', () => {
    const { result, rerender } = renderHook(({ formId }) => useAIChat({ formId, organizationId: 'o1' }), {
      initialProps: { formId: 'form-a' },
    });
    act(() => result.current.selectConversation('conv-a'));

    mockChats['conv-a'] = reply('applyBrandKit');
    rerender({ formId: 'form-a' });
    expect(mockApplyAIOp).toHaveBeenCalledTimes(1);
    expect(mockApplyAIOp).toHaveBeenCalledWith({ type: 'applyBrandKit' }, expect.anything(), 'form-a', 'call-applyBrandKit');

    mockChats['conv-a'] = reply('applyBrandKit', 'proposeSettingsChange', 'addField');
    rerender({ formId: 'form-b' });
    expect(result.current.activeConversationId).toBeNull();
    expect(result.current.messages).toEqual([]);
    expect(mockApplyAIOp).toHaveBeenCalledTimes(1);
  });
});
