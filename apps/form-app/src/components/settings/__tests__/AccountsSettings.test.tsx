import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  apolloReact as mockApollo,
  callsTo,
  colleaguesConnection,
  connection,
  resetServer,
  server,
  toasts,
  translation as mockTranslation,
  uiKit as mockUi,
} from '../../connections/testing';

const mockOpen = jest.fn();
let mockProviders = ['google', 'microsoft'];
jest.mock('react-router', () => ({ Link: ({ to, children }: any) => <a href={to}>{children}</a> }));
jest.mock('@apollo/client', () => ({
  gql: (parts: TemplateStringsArray, ...rest: string[]) => String.raw({ raw: parts }, ...rest),
  CombinedGraphQLErrors: { is: (e: any) => Array.isArray(e?.errors) },
}));
jest.mock('@apollo/client/react', () => mockApollo);
jest.mock('@dculus/ui', () => mockUi);
jest.mock('../../../hooks/useTranslation', () => mockTranslation);
jest.mock('../../../contexts/AuthContext', () => ({ useAuthContext: () => ({ activeOrganization: { id: 'org1' } }) }));
jest.mock('../../../lib/config', () => ({ getApiBaseUrl: () => 'https://api.example' }));
jest.mock('../../../lib/edition', () => ({
  availableAccountProviders: () => mockProviders,
  isIntegrationAvailable: () => true,
}));
jest.mock('../../../lib/openExternalPage', () => ({ openExternalPage: (url: string) => mockOpen(url) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AccountsSettings } = require('../AccountsSettings') as typeof import('../AccountsSettings');

const serve = (...connections: object[]) => {
  server.handlers.GetConnections = () => ({ connections });
};
const usage = [{ automationId: 'a1', automationName: 'Guests', formId: 'f1', formTitle: 'Party' }];
const link = () => screen.getByRole('link', { name: 'settings.usedIn(Guests,Party)' });

beforeEach(() => {
  resetServer();
  sessionStorage.clear();
  jest.clearAllMocks();
  mockProviders = ['google', 'microsoft'];
  window.history.replaceState(null, '', '/settings/accounts');
});

test('says so when there are no accounts, and connects only what this server supports', async () => {
  mockProviders = ['google'];
  serve();
  server.handlers.StartConnection = () => ({ startConnection: '/api/x' });
  render(<AccountsSettings />);
  expect(screen.getByText('settings.empty')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'account.connect.microsoft' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'account.connect.google' }));
  await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('https://api.example/api/x'));
  expect(callsTo('StartConnection')[0]).toMatchObject({ provider: 'google', returnTo: '/settings/accounts' });
});

test('reports how connecting went', () => {
  serve();
  const trip = () => sessionStorage.setItem('dculus:connection-trip', JSON.stringify({ path: '/settings/accounts' }));
  trip();
  window.history.replaceState(null, '', '/settings/accounts#connection=c1');
  const { unmount } = render(<AccountsSettings />);
  expect(toasts.success).toHaveBeenCalledWith('settings.connected');
  expect(window.location.hash).toBe('');
  unmount();
  trip();
  window.history.replaceState(null, '', '/settings/accounts#connection_error=incomplete_access');
  render(<AccountsSettings />);
  expect(screen.getByText('errors.incomplete_access')).toBeInTheDocument();
});

test('removes an unused account after asking', async () => {
  serve(connection());
  server.handlers.DeleteConnection = () => {
    serve();
    return { deleteConnection: true };
  };
  render(<AccountsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'settings.removeLabel(me@example.com)' }));
  expect(callsTo('DeleteConnection')).toEqual([]);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'settings.remove' }));
  await waitFor(() => expect(screen.getByText('settings.empty')).toBeInTheDocument());
});

test('an account in use stays, with links to the automations', async () => {
  serve(connection());
  server.handlers.DeleteConnection = () =>
    Object.assign(new Error('in use'), { errors: [{ extensions: { code: 'CONNECTION_IN_USE', automations: usage } }] });
  render(<AccountsSettings />);
  fireEvent.click(screen.getByRole('button', { name: /removeLabel/ }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'settings.remove' }));
  await waitFor(() => expect(screen.getByText('settings.inUse')).toBeInTheDocument());
  expect(link()).toHaveAttribute('href', '/dashboard/form/f1/builder/automations/a1');
});

test('reconnects my own account', async () => {
  serve(connection({ status: 'NEEDS_RECONNECT', provider: 'microsoft' }));
  server.handlers.StartConnection = () => ({ startConnection: '/api/x' });
  render(<AccountsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'reconnect.button' }));
  await waitFor(() => expect(callsTo('StartConnection')[0]).toMatchObject({ provider: 'microsoft' }));
});

test('an owner finds where the account of someone who left is used', async () => {
  serve(colleaguesConnection({ accountEmail: 'left@example.com', connectedBy: null, needsReplacing: true, canManage: true }));
  server.handlers.GetConnectionUsage = () => ({ connectionUsage: usage });
  render(<AccountsSettings />);
  expect(screen.getByText('replace.note')).toBeInTheDocument();
  // Only the connector may share.
  expect(screen.getByTestId('connection-share-switch')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'settings.showUsage' }));
  await waitFor(() => expect(link()).toBeInTheDocument());
});

test("a member only sees a colleague's shared account", () => {
  serve(colleaguesConnection({ accountEmail: 'team@example.com', shared: true, status: 'NEEDS_RECONNECT' }));
  render(<AccountsSettings />);
  const row = screen.getByTestId('account-row');
  expect(row).toHaveTextContent('reconnect.theirs(Ravi)');
  expect(within(row).queryByRole('button')).toBeNull();
  expect(within(row).queryByRole('switch')).toBeNull();
});
