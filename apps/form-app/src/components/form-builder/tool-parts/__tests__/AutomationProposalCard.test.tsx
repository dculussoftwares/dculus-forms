import type React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AutomationProposalCard from '../AutomationProposalCard';
import type { AutomationChangeOp, AutomationCreateOp, CardResult } from '../../../../lib/aiAgentTypes';

const mockTrack = jest.fn();
const mockNavigate = jest.fn();
const mockToastError = jest.fn();
const mockMutations: Record<string, jest.Mock> = {};

jest.mock('../../../../lib/aiProposalAnalytics', () => ({ trackProposalResolved: (...args: unknown[]) => mockTrack(...args) }));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: unknown) => unknown) =>
    selector({ pages: [{ id: 'p1', fields: [{ id: 'f-name', label: 'Full name?' }, { id: 'f-mail', label: 'Email' }] }] }),
}));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
// gql documents become their source text so the mutation mock can tell them apart
jest.mock('@apollo/client', () => ({ gql: (strings: TemplateStringsArray) => strings.join('') }));
jest.mock('../../../../graphql/automations', () => ({
  GET_FORM_AUTOMATIONS: 'LIST', SAVE_AUTOMATION_DRAFT: 'save', PUBLISH_AUTOMATION: 'publish',
  DELETE_AUTOMATION: 'delete', UPDATE_AUTOMATION: 'update', SET_AUTOMATION_STATUS: 'status',
}));
jest.mock('@apollo/client/react', () => ({
  useMutation: (doc: string) => [mockMutations[doc.includes('CreateAutomationForProposal') ? 'create' : doc]],
}));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, disabled, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} disabled={disabled} data-testid={(props as Record<string, string>)['data-testid']}>{children}</button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
  Label: ({ children, htmlFor }: React.LabelHTMLAttributes<HTMLLabelElement>) => <label htmlFor={htmlFor}>{children}</label>,
  toastError: (...args: unknown[]) => mockToastError(...args),
}));

const emailNode = { id: 'e', type: 'action', data: { actionType: 'email', config: { recipientFieldId: 'f-mail', subject: 'Thanks', message: '<p>We got it.</p>' } } };
const create: AutomationCreateOp = {
  type: 'PROPOSE_CREATE_AUTOMATION',
  name: 'Thank-you email',
  triggerType: 'form.submitted',
  triggerConfig: null,
  graph: { nodes: [{ id: 't', type: 'trigger', data: {} }, emailNode], edges: [] },
  summary: {
    trigger: { kind: 'submission' },
    combinator: 'all',
    conditions: [{ fieldLabel: 'Newsletter?', operator: 'equals', value: 'Yes' }],
    wait: null,
    actions: [{ type: 'email', recipients: null, recipientFieldLabel: 'Email', subject: 'Thanks', message: 'We got it.' }],
  },
};
const sheets: AutomationCreateOp = { ...create, graph: { nodes: [], edges: [] }, summary: { ...create.summary, actions: [{ type: 'google-sheets', fileName: null }] } };

const onResult = jest.fn();
const show = (op: AutomationCreateOp | AutomationChangeOp, result?: CardResult) =>
  render(<AutomationProposalCard formId="form-1" op={op} result={result} onResult={onResult} />);
const click = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  jest.clearAllMocks();
  mockMutations.create = jest.fn().mockResolvedValue({ data: { createAutomation: { id: 'auto-1', draftRevision: 0 } } });
  mockMutations.save = jest.fn().mockResolvedValue({ data: { saveAutomationDraft: { automation: { draftRevision: 1 } } } });
  for (const name of ['publish', 'delete', 'update', 'status']) mockMutations[name] = jest.fn().mockResolvedValue({ data: {} });
});

describe('AutomationProposalCard: a new automation', () => {
  it('shows when it runs and the whole email before anything is created', () => {
    show(create);
    expect(screen.getByText('trigger.submission')).toBeInTheDocument();
    expect(screen.getByText(/operators\.equals/)).toBeInTheDocument();
    expect(screen.getByTestId('ai-card-email')).toHaveTextContent('We got it.');
    expect(mockMutations.create).not.toHaveBeenCalled();
  });

  it('creates, saves and turns it on with one click', async () => {
    show(create);
    click('ai-card-confirm');
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied', 'auto-1'));
    expect(mockMutations.create).toHaveBeenCalledWith({ variables: { formId: 'form-1', name: 'Thank-you email', triggerType: 'form.submitted' } });
    expect(mockMutations.save).toHaveBeenCalledWith({ variables: { id: 'auto-1', graph: create.graph, baseRevision: 0 } });
    expect(mockMutations.publish).toHaveBeenCalledWith({ variables: { id: 'auto-1', baseRevision: 1, activate: true } });
    expect(mockTrack).toHaveBeenCalledWith('automation_create', 'accepted', 1);
  });

  it('keeps it as a draft when asked', async () => {
    show({ ...create, triggerType: 'schedule', triggerConfig: { cron: '0 9 * * 1', timezone: 'UTC' } });
    click('ai-card-draft');
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('draft', 'auto-1'));
    expect(mockMutations.save.mock.calls[0][0].variables.triggerConfig).toEqual({ cron: '0 9 * * 1', timezone: 'UTC' });
    expect(mockMutations.publish).not.toHaveBeenCalled();
  });

  it('saves the email as edited on the card, with placeholders as mentions', async () => {
    show(create);
    click('ai-card-edit');
    fireEvent.change(screen.getByLabelText('email.subject'), { target: { value: 'Hello' } });
    fireEvent.change(screen.getByLabelText('email.message'), { target: { value: 'Hi {{full NAME}} <3' } });
    click('ai-card-confirm');
    await waitFor(() => expect(mockMutations.save).toHaveBeenCalled());
    const { config } = mockMutations.save.mock.calls[0][0].variables.graph.nodes[1].data;
    expect(config).toMatchObject({ recipientFieldId: 'f-mail', subject: 'Hello' });
    expect(config.message).toContain('data-lexical-beautiful-mention-value="f-name"');
    expect(config.message).toContain('&lt;3');
  });

  it.each([['an unknown placeholder', 'Hi {{Nope}}', 'placeholderTitle'], ['an empty message', '  ', 'failedTitle']])(
    'creates nothing for %s', (_name, value, title) => {
      show(create);
      click('ai-card-edit');
      fireEvent.change(screen.getByLabelText('email.message'), { target: { value } });
      click('ai-card-confirm');
      expect(mockToastError).toHaveBeenCalledWith(title, expect.any(String));
      expect(mockMutations.create).not.toHaveBeenCalled();
    }
  );

  it('opens the editor for a spreadsheet step, which still needs an account', async () => {
    show(sheets);
    expect(screen.queryByTestId('ai-card-draft')).not.toBeInTheDocument();
    click('ai-card-confirm');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/form-1/builder/automations/auto-1'));
    expect(onResult).toHaveBeenCalledWith('draft', 'auto-1');
    expect(mockMutations.publish).not.toHaveBeenCalled();
  });

  it('can be opened or turned off after it was turned on', async () => {
    show(create, { outcome: 'applied', resultId: 'auto-1' });
    expect(screen.queryByTestId('ai-card-confirm')).not.toBeInTheDocument();
    // The email may have been edited since: the editor has the real text
    expect(screen.getByTestId('ai-card-email')).not.toHaveTextContent('We got it.');
    click('ai-card-open');
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/form-1/builder/automations/auto-1');
    fireEvent.click(screen.getByText('turnOff'));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('undone', 'auto-1'));
    expect(mockMutations.status).toHaveBeenCalledWith({ variables: { id: 'auto-1', status: 'PAUSED' } });
  });

  it('dismisses without creating anything', () => {
    show(create);
    fireEvent.click(screen.getByText('dismiss'));
    expect(onResult).toHaveBeenCalledWith('dismissed');
    expect(mockTrack).toHaveBeenCalledWith('automation_create', 'dismissed', 1);
    expect(mockMutations.create).not.toHaveBeenCalled();
  });
});

describe('AutomationProposalCard: an existing automation', () => {
  it('renames and pauses only after confirmation', async () => {
    show({ type: 'PROPOSE_UPDATE_AUTOMATION', automationId: 'a1', name: 'CRM', updates: { name: 'CRM sync', enabled: false } });
    expect(screen.getByText('willPause')).toBeInTheDocument();
    expect(mockMutations.status).not.toHaveBeenCalled();
    click('ai-card-confirm');
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied'));
    expect(mockMutations.update).toHaveBeenCalledWith({ variables: { id: 'a1', name: 'CRM sync' } });
    expect(mockMutations.status).toHaveBeenCalledWith({ variables: { id: 'a1', status: 'PAUSED' } });
    expect(mockTrack).toHaveBeenCalledWith('automation_update', 'accepted', 1);
  });
});
