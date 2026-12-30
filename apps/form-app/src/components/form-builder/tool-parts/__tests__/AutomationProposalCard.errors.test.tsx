import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { toastError } from '@dculus/ui';
import AutomationProposalCard from '../AutomationProposalCard';
import type { AutomationChangeOp, AutomationCreateOp } from '../../../../lib/aiAgentTypes';

type Op = AutomationCreateOp | AutomationChangeOp;

// Real Apollo client with the app's default errorPolicy ('all'), under which a mutation answered
// with { errors: [...] } resolves instead of throwing.
jest.unmock('@apollo/client'); // setupTests.ts mocks it globally

const mockTrackEvent = jest.fn();
const onResult = jest.fn();

jest.mock('@dculus/utils', () => ({
  ...jest.requireActual('@dculus/utils'),
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: unknown) => unknown) => selector({ pages: [] }),
}));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} data-testid={(props as Record<string, string>)['data-testid']}>{children}</button>
  ),
  Input: () => null,
  Textarea: () => null,
  Label: () => null,
  toastError: jest.fn(),
}));

const automation = {
  __typename: 'Automation', id: 'a1', formId: 'form-1', name: 'CRM sync', status: 'ACTIVE', triggerType: 'form.submitted',
  triggerConfig: null, graph: null, version: 1, createdAt: '', updatedAt: '', draftRevision: 0,
};
const base = { automationId: 'a1', name: 'CRM' };
const update = (updates: { name?: string; enabled?: boolean }): Op => ({ type: 'PROPOSE_UPDATE_AUTOMATION', ...base, updates });
const remove: Op = { type: 'PROPOSE_DELETE_AUTOMATION', ...base };
const createProposal: Op = {
  type: 'PROPOSE_CREATE_AUTOMATION', name: 'Alert', triggerType: 'form.submitted', triggerConfig: null,
  graph: { nodes: [], edges: [] },
  summary: { trigger: { kind: 'submission' }, combinator: 'all', conditions: [], wait: null, actions: [] },
};

/** Accepts the proposal; the named operations answer with a GraphQL error. Returns the operations sent. */
function accept(proposal: Op, failing: string[]): string[] {
  const sent: string[] = [];
  const link = new ApolloLink((operation) => {
    const name = operation.operationName ?? '';
    sent.push(name);
    return new Observable((observer) => {
      observer.next(
        failing.includes(name)
          ? { data: null, errors: [{ message: `${name} refused` }] }
          : {
              data: {
                createAutomation: automation, updateAutomation: automation, setAutomationStatus: automation,
                saveAutomationDraft: { __typename: 'AutomationDraftResult', automation, validationErrors: [] },
                publishAutomation: automation, deleteAutomation: true,
              },
            }
      );
      observer.complete();
    });
  });
  const client = new ApolloClient({
    link,
    cache: new InMemoryCache(),
    defaultOptions: { mutate: { errorPolicy: 'all' }, query: { errorPolicy: 'all' }, watchQuery: { errorPolicy: 'all' } },
  });
  render(
    <ApolloProvider client={client}>
      <AutomationProposalCard formId="form-1" op={proposal} onResult={onResult} />
    </ApolloProvider>
  );
  fireEvent.click(screen.getByTestId('ai-card-confirm'));
  return sent;
}

function expectNotAccepted() {
  expect(onResult).not.toHaveBeenCalled();
  expect(mockTrackEvent).not.toHaveBeenCalled();
}

describe('AutomationProposalCard: GraphQL errors', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each<[string, Op, string]>([
    ['delete', remove, 'DeleteAutomation'],
    ['rename', update({ name: 'CRM sync' }), 'UpdateAutomation'],
    ['pause', update({ enabled: false }), 'SetAutomationStatus'],
    ['turn on', update({ enabled: true }), 'SetAutomationStatus'],
  ])('reports a refused %s and keeps the card', async (_label, proposal, operation) => {
    accept(proposal, [operation]);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('changeFailedTitle', `${operation} refused`));
    expectNotAccepted();
  });

  it('says the rename was saved when only the status change fails', async () => {
    accept(update({ name: 'CRM sync', enabled: true }), ['SetAutomationStatus']);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('renamedOnlyTitle', 'SetAutomationStatus refused'));
    expectNotAccepted();
  });

  it('reports a refused create', async () => {
    const sent = accept(createProposal, ['CreateAutomationForProposal']);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('failedTitle', 'CreateAutomationForProposal refused'));
    expect(sent).toEqual(['CreateAutomationForProposal']);
    expectNotAccepted();
  });

  it('removes the empty automation when its steps cannot be saved', async () => {
    const sent = accept(createProposal, ['SaveAutomationDraft']);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('failedTitle', 'SaveAutomationDraft refused'));
    expect(sent).toContain('DeleteAutomation');
    expectNotAccepted();
  });

  it('keeps the saved draft when only turning it on fails', async () => {
    const sent = accept(createProposal, ['PublishAutomation']);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('turnOnFailedTitle', 'PublishAutomation refused'));
    expect(sent).not.toContain('DeleteAutomation');
    expect(onResult).toHaveBeenCalledWith('draft', 'a1');
    expect(mockTrackEvent).not.toHaveBeenCalled();
  });

  it('confirms a change the server accepted', async () => {
    accept(remove, []);
    await waitFor(() => expect(onResult).toHaveBeenCalledWith('applied'));
    expect(toastError).not.toHaveBeenCalled();
  });
});
