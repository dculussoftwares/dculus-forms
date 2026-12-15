import type React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AutomationProposalCard from '../AutomationProposalCard';
import type { AutomationProposal } from '../../../../store/types/store.types';

const mockTrackEvent = jest.fn();
const mockNavigate = jest.fn();
const mockCreate = jest.fn();
const mockSave = jest.fn();
const mockDelete = jest.fn();
let mockStore: Record<string, unknown> = {};

jest.mock('@dculus/utils', () => ({
  ...jest.requireActual('@dculus/utils'),
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: () => mockStore,
}));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
// gql documents become their source text so the mutation mock can tell them apart
jest.mock('@apollo/client', () => ({ gql: (strings: TemplateStringsArray) => strings.join('') }));
jest.mock('../../../../graphql/automations', () => ({
  GET_FORM_AUTOMATIONS: 'GET_FORM_AUTOMATIONS',
  SAVE_AUTOMATION_DRAFT: 'SAVE_AUTOMATION_DRAFT',
  DELETE_AUTOMATION: 'DELETE_AUTOMATION',
}));
jest.mock('@apollo/client/react', () => ({
  useMutation: (doc: string) => {
    if (doc.includes('CreateAutomationForProposal')) return [mockCreate];
    if (doc === 'SAVE_AUTOMATION_DRAFT') return [mockSave];
    return [mockDelete];
  },
}));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement('button', props, children),
    toastSuccess: jest.fn(),
    toastError: jest.fn(),
  };
});

const graph = { nodes: [{ id: 't', type: 'trigger', data: { triggerType: 'form.submitted' } }], edges: [] };

const proposal: AutomationProposal = {
  id: 'p1',
  name: 'Newsletter alert',
  triggerType: 'form.submitted',
  triggerConfig: null,
  graph,
  summary: {
    trigger: { kind: 'submission' },
    combinator: 'all',
    conditions: [{ fieldLabel: 'Newsletter?', operator: 'equals', value: 'Yes' }],
    wait: null,
    actions: [{ type: 'email', recipients: 'me@example.com', recipientFieldLabel: null, subject: 'New subscriber' }],
  },
  rationale: 'Asked for it',
};

function setup(proposals: AutomationProposal[] = [proposal]) {
  mockStore = {
    formId: 'form-1',
    pendingAutomationProposals: proposals,
    resolveAutomationProposal: jest.fn(),
  };
  render(<AutomationProposalCard />);
}

describe('AutomationProposalCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockResolvedValue({ data: { createAutomation: { id: 'auto-1', draftRevision: 0 } } });
    mockSave.mockResolvedValue({ data: { saveAutomationDraft: { validationErrors: [] } } });
    mockDelete.mockResolvedValue({});
  });

  it('renders nothing without proposals', () => {
    mockStore = { pendingAutomationProposals: [], resolveAutomationProposal: jest.fn() };
    const { container } = render(<AutomationProposalCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the steps and that it is created as a draft', () => {
    setup();
    expect(screen.getByText('createTitle')).toBeInTheDocument();
    expect(screen.getByText(/trigger\.submission/)).toBeInTheDocument();
    expect(screen.getByText(/operators\.equals/)).toBeInTheDocument();
    expect(screen.getByText('draftNotice')).toBeInTheDocument();
  });

  it('creates a draft, saves the proposed graph, tracks acceptance and links to the editor', async () => {
    setup();
    fireEvent.click(screen.getByTestId('automation-proposal-confirm-p1'));
    await waitFor(() => expect(mockSave).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledWith({
      variables: { formId: 'form-1', name: 'Newsletter alert', triggerType: 'form.submitted' },
    });
    expect(mockSave).toHaveBeenCalledWith({ variables: { id: 'auto-1', graph, baseRevision: 0 } });
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'automation_create',
      outcome: 'accepted',
      item_count: 1,
    });
    fireEvent.click(await screen.findByTestId('automation-proposal-open-p1'));
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/form-1/builder/automations/auto-1');
    expect(mockStore.resolveAutomationProposal).toHaveBeenCalledWith('p1');
  });

  it('sends the schedule trigger config with the draft', async () => {
    setup([{ ...proposal, triggerType: 'schedule', triggerConfig: { cron: '0 9 * * 1', timezone: 'UTC' } }]);
    fireEvent.click(screen.getByTestId('automation-proposal-confirm-p1'));
    await waitFor(() => expect(mockSave).toHaveBeenCalled());
    expect(mockSave.mock.calls[0][0].variables.triggerConfig).toEqual({ cron: '0 9 * * 1', timezone: 'UTC' });
  });

  it('removes the empty automation and does not track acceptance when saving fails', async () => {
    mockSave.mockRejectedValueOnce(new Error('nope'));
    setup();
    fireEvent.click(screen.getByTestId('automation-proposal-confirm-p1'));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith({ variables: { id: 'auto-1' } }));
    expect(mockTrackEvent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('automation-proposal-open-p1')).not.toBeInTheDocument();
  });

  it('tracks a dismissal', () => {
    setup();
    fireEvent.click(screen.getByText('dismiss'));
    expect(mockStore.resolveAutomationProposal).toHaveBeenCalledWith('p1');
    expect(mockTrackEvent).toHaveBeenCalledWith('ai_proposal_resolved', {
      proposal_type: 'automation_create',
      outcome: 'dismissed',
      item_count: 1,
    });
  });
});
