import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { toastError, toastSuccess } from '@dculus/ui';
import AutomationProposalCard from '../AutomationProposalCard';
import type { AutomationProposal } from '../../../../store/types/store.types';

// Real Apollo client with the app's default errorPolicy ('all'), under which a mutation answered
// with { errors: [...] } resolves instead of throwing.
jest.unmock('@apollo/client'); // setupTests.ts mocks it globally

const mockTrackEvent = jest.fn();
const mockResolve = jest.fn();
let mockProposals: AutomationProposal[] = [];

jest.mock('@dculus/utils', () => ({
  ...jest.requireActual('@dculus/utils'),
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: () => ({ pendingAutomationProposals: mockProposals, resolveAutomationProposal: mockResolve }),
}));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@dculus/ui', () => ({
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} data-testid={(props as Record<string, string>)['data-testid']}>{children}</button>
  ),
  toastSuccess: jest.fn(),
  toastError: jest.fn(),
}));

const automation = {
  __typename: 'Automation', id: 'a1', formId: 'form-1', name: 'CRM sync', status: 'ACTIVE', triggerType: 'form.submitted',
  triggerConfig: null, graph: null, version: 1, createdAt: '', updatedAt: '', draftRevision: 0,
};
const base = { id: 'p1', formId: 'form-1', automationId: 'a1', name: 'CRM', rationale: '' };
const createProposal: AutomationProposal = {
  id: 'p1', formId: 'form-1', kind: 'create', name: 'Alert', triggerType: 'form.submitted', triggerConfig: null,
  graph: { nodes: [], edges: [] },
  summary: { trigger: { kind: 'submission' }, combinator: 'all', conditions: [], wait: null, actions: [] },
  rationale: '',
};

/** Accepts the proposal; the named operations answer with a GraphQL error. Returns the operations sent. */
function accept(proposal: AutomationProposal, failing: string[]): string[] {
  mockProposals = [proposal];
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
                saveAutomationDraft: automation, deleteAutomation: true,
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
      <AutomationProposalCard formId="form-1" />
    </ApolloProvider>
  );
  fireEvent.click(screen.getByTestId('automation-proposal-confirm-p1'));
  return sent;
}

function expectNotAccepted() {
  expect(toastSuccess).not.toHaveBeenCalled();
  expect(mockResolve).not.toHaveBeenCalled();
  expect(mockTrackEvent).not.toHaveBeenCalled();
}

describe('AutomationProposalCard: GraphQL errors', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each<[string, AutomationProposal, string]>([
    ['delete', { ...base, kind: 'delete' }, 'DeleteAutomation'],
    ['rename', { ...base, kind: 'update', updates: { name: 'CRM sync' } }, 'UpdateAutomation'],
    ['pause', { ...base, kind: 'update', updates: { enabled: false } }, 'SetAutomationStatus'],
    ['turn on', { ...base, kind: 'update', updates: { enabled: true } }, 'SetAutomationStatus'],
  ])('reports a refused %s and keeps the card', async (_label, proposal, operation) => {
    accept(proposal, [operation]);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('changeFailedTitle', `${operation} refused`));
    expectNotAccepted();
  });

  it('says the rename was saved when only the status change fails', async () => {
    accept({ ...base, kind: 'update', updates: { name: 'CRM sync', enabled: true } }, ['SetAutomationStatus']);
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
    expect(screen.queryByTestId('automation-proposal-open-p1')).not.toBeInTheDocument();
    expectNotAccepted();
  });

  it('confirms a change the server accepted', async () => {
    accept({ ...base, kind: 'delete' }, []);
    await waitFor(() => expect(mockResolve).toHaveBeenCalledWith('p1'));
    expect(toastSuccess).toHaveBeenCalledWith('deletedTitle', 'CRM');
    expect(toastError).not.toHaveBeenCalled();
  });
});
