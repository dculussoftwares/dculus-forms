import { render, screen } from '@testing-library/react';
import AIEditDrawer from '../AIEditDrawer';

const mockChat: { messages: unknown[] } = { messages: [] };

jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: any) => <p>{children}</p> }));
jest.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../../hooks/useAIChips', () => ({ useAIChips: () => [] }));
jest.mock('../../../hooks/useAIChat', () => ({
  MAX_CHAT_MESSAGE_CHARS: 4000,
  buildOpLabel: () => 'op-label',
  useAIChat: () => ({
    conversations: [{ id: 'c1', title: 'Old chat' }],
    conversationsLoading: false,
    activeConversationId: 'c1',
    isConversationReady: true,
    activeConversation: { id: 'c1', title: 'Old chat' },
    activeConvLoading: false,
    messages: mockChat.messages,
    isStreaming: false,
  }),
}));
jest.mock('../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: unknown) => unknown) => selector({ pages: [] }),
}));
jest.mock('../../../lib/askAIContext', () => ({ resolveAskAIContextDetail: () => ({ kind: 'none' }) }));
jest.mock('@dculus/types', () => ({ resolveLabelForDisplay: (label: string) => label }));
jest.mock('@dculus/utils', () => ({ cn: (...classes: unknown[]) => classes.filter(Boolean).join(' ') }));
jest.mock('@dculus/ui', () => {
  const Pass = ({ children }: any) => <div>{children}</div>;
  return {
    Button: ({ children }: any) => <button>{children}</button>,
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuItem: Pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuTrigger: Pass,
  };
});
jest.mock('../tool-parts/ValidationSuggestionCard', () => () => null);
jest.mock('../tool-parts/DestructiveActionCard', () => () => null);
jest.mock('../tool-parts/AutomationProposalCard', () => () => null);
jest.mock('../tool-parts/BrandKitProposalCard', () => () => null);
jest.mock('../tool-parts/SettingsProposalCard', () => () => null);
jest.mock('../tool-parts/ConditionChangeCard', () => () => null);
jest.mock('../AITokenMeter', () => () => null);

const part = (name: string, rest: object) => ({ type: `tool-${name}`, toolCallId: `call-${name}`, input: {}, ...rest });

function renderWith(parts: unknown[]) {
  mockChat.messages = [{ id: 'm1', role: 'assistant', parts }];
  return render(
    <AIEditDrawer formId="f1" organizationId="o1" isOpen onClose={jest.fn()} builderContext={{ activeTab: 'content' } as any} />
  );
}

describe('AIEditDrawer: stored messages from the removed integration tools', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
  });

  it('shows them as neutral chips, never as an applied change', () => {
    renderWith([
      part('listPlugins', { state: 'output-available', output: { summary: '1 integration' } }),
      part('proposePlugin', { state: 'output-available', output: { type: 'PROPOSE_CREATE_PLUGIN', name: 'Hook' } }),
      part('updatePlugin', { state: 'output-available', output: { type: 'PROPOSE_UPDATE_PLUGIN' } }),
      part('removePlugin', { state: 'input-available' }),
      { type: 'text', text: 'Please confirm.' },
    ]);
    expect(screen.getByText('Please confirm.')).toBeInTheDocument();
    expect(screen.getAllByText('legacyIntegration')).toHaveLength(4);
    expect(screen.queryByText('op-label')).not.toBeInTheDocument();
  });

  it('still shows a failed one as failed', () => {
    renderWith([part('proposePlugin', { state: 'output-available', output: { error: 'Owner only' } })]);
    expect(screen.getByText('toolFailed')).toBeInTheDocument();
  });
});
