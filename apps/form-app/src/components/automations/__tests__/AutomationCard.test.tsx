import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockMutate = jest.fn(async (_options: { variables: object }) => ({ data: {} }));
let mockPermission = 'OWNER';

jest.mock('@apollo/client', () => ({ gql: ([text]: TemplateStringsArray) => text }));
jest.mock('@apollo/client/react', () => ({
  useApolloClient: () => ({ refetchQueries: jest.fn() }),
  useMutation: () => [mockMutate, { loading: false }],
  useLazyQuery: jest.fn(),
  useQuery: jest.fn(),
}));
jest.mock('react-router', () => ({ Link: ({ to, children }: any) => <a href={to}>{children}</a> }));
jest.mock('../../../lib/edition', () => ({ isIntegrationAvailable: () => true }));
jest.mock('../../../hooks/useFormPermissions', () => ({
  useFormPermissions: () => ({ canEdit: mockPermission !== 'VIEWER', userPermission: mockPermission }),
}));
jest.mock('../../../hooks/useTranslation', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t, locale: 'en' }) };
});
jest.mock('../catalog/sentence', () => ({ describeAutomation: () => 'the sentence' }));
jest.mock('@dculus/ui', () => {
  const Pass = ({ children }: any) => <>{children}</>;
  const Nothing = () => null;
  return new Proxy(
    {
      Button: ({ children, 'aria-label': label }: any) => <button aria-label={label}>{children}</button>,
      Switch: ({ checked, disabled, onCheckedChange, ...rest }: any) => (
        <button role="switch" aria-checked={checked} disabled={disabled} onClick={() => onCheckedChange(!checked)} {...rest} />
      ),
      Dialog: Nothing,
      AlertDialog: Nothing,
      toastSuccess: jest.fn(),
      toastError: jest.fn(),
    } as Record<string, unknown>,
    { get: (target, key: string) => target[key] ?? Pass }
  );
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AutomationCard } = require('../AutomationCard') as typeof import('../AutomationCard');

const graphWith = (actionType?: string) => ({
  nodes: [{ id: 't', type: 'trigger' }, ...(actionType ? [{ id: 'a', type: 'action', data: { actionType } }] : [])],
  edges: [],
});
const mockTurnedOn = jest.fn();
const renderCard = (overrides: object = {}) =>
  render(
    <AutomationCard
      automation={{
        id: 'a1',
        formId: 'f1',
        name: 'Welcome',
        status: 'DRAFT',
        triggerType: 'form.submitted',
        version: 1,
        draftRevision: 4,
        createdAt: '',
        updatedAt: '',
        graph: graphWith('webhook'),
        ...overrides,
      }}
      createContext={() => ({}) as any}
      onTurnedOn={mockTurnedOn}
    />
  );
const lastVariables = () => mockMutate.mock.calls.at(-1)?.[0].variables;

beforeEach(() => {
  mockMutate.mockClear();
  mockTurnedOn.mockClear();
  mockPermission = 'OWNER';
});

test('an owner publishes a draft by turning it on', async () => {
  renderCard();
  fireEvent.click(screen.getByRole('switch'));
  await waitFor(() => expect(lastVariables()).toEqual({ id: 'a1', baseRevision: 4, activate: true }));
});

test.each([
  ['PAUSED', 'ACTIVE'],
  ['ACTIVE', 'PAUSED'],
])('%s switches to %s', async (status, next) => {
  renderCard({ status });
  fireEvent.click(screen.getByRole('switch'));
  await waitFor(() => expect(lastVariables()).toEqual({ id: 'a1', status: next }));
  await waitFor(() => expect(mockTurnedOn).toHaveBeenCalledTimes(next === 'ACTIVE' ? 1 : 0));
});

test('an editor is told to ask an owner before answers leave dculus', () => {
  mockPermission = 'EDITOR';
  renderCard();
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.getByText('card.askOwner')).toBeInTheDocument();
});

test('an editor may still pause, and may turn on what stays inside dculus', () => {
  mockPermission = 'EDITOR';
  const { unmount } = renderCard({ status: 'ACTIVE' });
  expect(screen.getByRole('switch')).toBeEnabled();
  unmount();
  renderCard({ graph: graphWith() });
  expect(screen.getByRole('switch')).toBeEnabled();
});

test('a viewer gets no switch', () => {
  mockPermission = 'VIEWER';
  renderCard();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('failed runs are called out with a way to see them', () => {
  renderCard({ status: 'ACTIVE', consecutiveFailureCount: 2, lastRunStatus: 'FAILED' });
  expect(screen.getByText('card.health.failing')).toBeInTheDocument();
  expect(screen.getByText('card.health.seeRuns')).toHaveAttribute('href', expect.stringMatching(/\/a1\/runs$/));
});
