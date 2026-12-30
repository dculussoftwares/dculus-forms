import type React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AIEditDrawer from '../AIEditDrawer';

const mockChat: Record<string, any> = {};
const mockNavigate = jest.fn();
const mockStore = { pages: [{ id: 'p1', fields: [{ id: 'f1', label: 'Name' }] }], setSelection: jest.fn(), setSelectedField: jest.fn() };

jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: any) => <p>{children}</p> }));
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
jest.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../hooks/useAIChips', () => ({ useAIChips: () => [{ key: 'c', label: 'chip label', prompt: 'chip prompt' }] }));
jest.mock('../../../hooks/useAIChat', () => ({ MAX_CHAT_MESSAGE_CHARS: 4000, useAIChat: () => mockChat }));
jest.mock('../../../store/useFormBuilderStore', () => ({ useFormBuilderStore: (selector: (state: unknown) => unknown) => selector(mockStore) }));
jest.mock('../../../lib/askAIContext', () => ({ resolveAskAIContextDetail: () => ({ kind: 'none' }) }));
jest.mock('../../../lib/upgradeAnalytics', () => ({ pricingPath: () => '/pricing' }));
jest.mock('@dculus/types', () => ({ resolveLabelForDisplay: (label: string) => label }));
jest.mock('@dculus/utils', () => ({ cn: (...classes: unknown[]) => classes.filter(Boolean).join(' ') }));
jest.mock('@dculus/ui', () => {
  const Pass = ({ children }: any) => <div>{children}</div>;
  return {
    Button: ({ children, onClick, disabled, ...props }: any) => (
      <button onClick={onClick} disabled={disabled} data-testid={props['data-testid']} aria-label={props['aria-label']}>{children}</button>
    ),
    DropdownMenu: Pass, DropdownMenuContent: Pass, DropdownMenuItem: Pass, DropdownMenuSeparator: () => null, DropdownMenuTrigger: Pass,
  };
});
const mockCard = (name: string) => ({ op, result, onResult }: any) => (
  <button onClick={() => onResult('applied', 'id-1')}>{`${name} ${op.type} ${result?.outcome ?? 'open'}`}</button>
);
jest.mock('../tool-parts/DestructiveActionCard', () => ({ __esModule: true, default: (props: any) => mockCard('destructive')(props) }));
jest.mock('../tool-parts/AutomationProposalCard', () => ({ __esModule: true, default: (props: any) => mockCard('automation')(props) }));
jest.mock('../tool-parts/BrandKitProposalCard', () => ({ __esModule: true, default: (props: any) => mockCard('brand')(props) }));
jest.mock('../tool-parts/SettingsProposalCard', () => ({ __esModule: true, default: (props: any) => mockCard('settings')(props) }));
jest.mock('../AITokenMeter', () => () => null);

const part = (name: string, rest: object) => ({ type: `tool-${name}`, toolCallId: `call-${name}`, input: {}, ...rest });
const done = (name: string, output: unknown) => part(name, { state: 'output-available', output });
const assistant = (parts: unknown[], metadata?: object) => ({ id: 'm1', role: 'assistant', parts, metadata });

function show(chat: object, props: Partial<React.ComponentProps<typeof AIEditDrawer>> = {}) {
  Object.assign(mockChat, {
    conversations: [{ id: 'c1', title: 'Old chat' }],
    conversationsLoading: false,
    activeConversationId: 'c1',
    isConversationReady: true,
    activeConversation: { id: 'c1', title: 'Old chat' },
    activeConvLoading: false,
    messages: [],
    isStreaming: false,
    errorKind: null,
    canRetry: false,
    retry: jest.fn(),
    sendMessage: jest.fn(),
    outcomesOf: () => ({}),
    resolveCard: jest.fn(),
    undoableMessageId: null,
    undoMessage: jest.fn(),
    ...chat,
  });
  return render(
    <AIEditDrawer formId="f1" organizationId="o1" isOpen onClose={jest.fn()} builderContext={{ activeTab: 'content' } as any} {...props} />
  );
}

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});
beforeEach(() => jest.clearAllMocks());

describe('AIEditDrawer', () => {
  it('starts an empty chat from a suggestion', () => {
    show({});
    fireEvent.click(screen.getByText('chip prompt'));
    expect(mockChat.sendMessage).toHaveBeenCalledWith('chip prompt');
  });

  it('opens the review conversation instead of the last one, but not while a turn is running', () => {
    const calls = { selectConversation: jest.fn(), refetchConversations: jest.fn(), activeConversationId: null };
    const onConversationOpened = jest.fn();
    const { unmount } = show({ ...calls, isStreaming: true }, { conversationId: 'review', onConversationOpened });
    expect(calls.selectConversation).not.toHaveBeenCalled();
    unmount();
    show(calls, { conversationId: 'review', onConversationOpened });
    expect(calls.selectConversation.mock.calls).toEqual([['review']]);
    expect(onConversationOpened).toHaveBeenCalled();
  });

  it('offers to fix the findings of a review', () => {
    show({ messages: [assistant([{ type: 'text', text: 'Two issues' }], { review: true })] });
    fireEvent.click(screen.getByText('chips.fixReview.label'));
    expect(mockChat.sendMessage).toHaveBeenCalledWith('chips.fixReview.prompt');
  });

  it('lists what a turn changed, undoes it and opens the changed place', () => {
    const message = assistant([
      done('addFields', { type: 'ADD_FIELD', pageId: 'p1', fieldId: 'f9', label: 'Email' }),
      done('upsertConditionRule', { type: 'ADD_CONDITION_RULE', summary: 'If' }),
      { type: 'text', text: 'Done.' },
    ]);
    show({ messages: [message], undoableMessageId: 'm1' });
    expect(screen.getByText('Done.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('change.addedField'));
    expect(mockStore.setSelectedField).toHaveBeenCalledWith('f9');
    fireEvent.click(screen.getByText('change.addedRule'));
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/f1/builder/logic');
    fireEvent.click(screen.getByTestId('ai-undo'));
    expect(mockChat.undoMessage).toHaveBeenCalledWith('m1');
  });

  it('marks an undone turn after a reload', () => {
    show({ messages: [assistant([done('addFields', { type: 'ADD_PAGE', pageId: 'p2', title: 'X' })])], outcomesOf: () => ({ edits: { outcome: 'undone' } }) });
    expect(screen.getByText('changeSummary.undone')).toBeInTheDocument();
    expect(screen.queryByTestId('ai-undo')).not.toBeInTheDocument();
  });

  it('shows cards with their stored decision and reports a new one', () => {
    show({
      messages: [assistant([done('createAutomation', { type: 'PROPOSE_CREATE_AUTOMATION' }), done('removePage', { type: 'PROPOSE_DELETE_PAGE' })], { cards: true })],
      outcomesOf: () => ({ 'call-removePage': { outcome: 'dismissed' } }),
    });
    expect(screen.getByText('destructive PROPOSE_DELETE_PAGE dismissed')).toBeInTheDocument();
    // One card is still open: no suggestions next to it
    expect(screen.queryByText('chip label')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('automation PROPOSE_CREATE_AUTOMATION open'));
    expect(mockChat.resolveCard).toHaveBeenCalledWith('m1', 'call-createAutomation', 'applied', 'id-1');
  });

  it('never offers proposals of older conversations again, and survives removed tools', () => {
    show({
      messages: [assistant([
        done('listPlugins', { summary: '1 integration' }),
        done('proposePlugin', { type: 'PROPOSE_CREATE_PLUGIN', name: 'Hook' }),
        done('deleteField', { type: 'PROPOSE_DELETE_FIELDS', fields: [] }),
        { type: 'text', text: 'Please confirm.' },
      ])],
    });
    expect(screen.getByText('Please confirm.')).toBeInTheDocument();
    expect(screen.getByText('earlierSuggestion')).toBeInTheDocument();
    expect(screen.queryByText(/^destructive/)).not.toBeInTheDocument();
  });

  it('mentions a failed step only when it did not succeed afterwards', () => {
    const failed = { ...done('updateFields', { error: 'no' }), toolCallId: 'x' };
    const { unmount } = show({ messages: [assistant([failed, done('updateFields', { type: 'UPDATE_FIELDS', fieldIds: ['f1'] })])] });
    expect(screen.queryByText('toolFailed')).not.toBeInTheDocument();
    unmount();
    const earlier = show({ messages: [assistant([done('updateFields', { type: 'UPDATE_FIELDS', fieldIds: ['f1'] }), failed])] });
    expect(screen.getByText('toolFailed')).toBeInTheDocument();
    earlier.unmount();
    show({ messages: [assistant([failed])] });
    expect(screen.getByText('toolFailed')).toBeInTheDocument();
  });

  it('answers a question with one click, only on the last message, and hides suggestions', () => {
    const ask = assistant([part('askUser', { state: 'input-available', input: { questions: [{ question: 'For what?', options: ['A', 'B'] }] } })]);
    const { unmount } = show({ messages: [ask] });
    expect(screen.queryByText('chip label')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('A'));
    expect(mockChat.sendMessage).toHaveBeenCalledWith('A');
    unmount();
    show({ messages: [ask, { id: 'u', role: 'user', parts: [{ type: 'text', text: 'B please' }] }] });
    expect(screen.getByText('A')).toBeDisabled();
  });

  it('shows progress while it works', () => {
    show({ isStreaming: true, messages: [assistant([part('loadTools', { state: 'input-available' }), part('setTheme', { state: 'input-available' })])] });
    expect(screen.getByTestId('ai-progress').children).toHaveLength(1);
    expect(screen.queryByTestId('ai-change-summary')).not.toBeInTheDocument();
  });

  it('explains an error and retries', () => {
    show({ errorKind: 'busy', canRetry: true });
    expect(screen.getByRole('alert')).toHaveTextContent('error.busy');
    fireEvent.click(screen.getByText('error.retry'));
    expect(mockChat.retry).toHaveBeenCalled();
  });

  it('links to the plans when the credits are used up', () => {
    show({ errorKind: 'credits' });
    expect(screen.queryByText('error.retry')).not.toBeInTheDocument();
    expect(screen.getByText('tokenMeter.upgrade')).toHaveAttribute('href', '/pricing');
  });

  it('sends with Enter, but not while an input method is composing', () => {
    show({});
    const box = screen.getByLabelText('inputAriaLabel');
    fireEvent.change(box, { target: { value: ' வணக்கம் ' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(mockChat.sendMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(mockChat.sendMessage).toHaveBeenCalledWith('வணக்கம்');
  });
});
