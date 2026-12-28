/** The spreadsheet step's settings, against the real builder store and unapplied-edits guard. */
import { Suspense } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
} from '../../../connections/testing';

const mockOpen = jest.fn();
const mockPickGoogle = jest.fn();
let mockPermission = 'OWNER';

jest.unmock('zustand');
jest.mock('@apollo/client', () => ({
  gql: (parts: TemplateStringsArray, ...rest: string[]) => String.raw({ raw: parts }, ...rest),
  CombinedGraphQLErrors: { is: (e: any) => Array.isArray(e?.errors) },
}));
jest.mock('@apollo/client/react', () => mockApollo);
jest.mock('@dculus/ui', () => mockUi);
jest.mock('../../../../hooks/useTranslation', () => mockTranslation);
jest.mock('../../../../hooks/useFormPermissions', () => ({
  useFormPermissions: () => ({ canEdit: mockPermission !== 'VIEWER', userPermission: mockPermission }),
}));
jest.mock('../../../../lib/config', () => ({ getApiBaseUrl: () => 'https://api.example' }));
jest.mock('../../../../lib/edition', () => ({ isIntegrationAvailable: () => true }));
jest.mock('../../../../lib/openExternalPage', () => ({ openExternalPage: (url: string) => mockOpen(url) }));
jest.mock('../../../../lib/googlePicker', () => ({
  isGoogleFolderPickerConfigured: () => true,
  pickGoogleDriveFolder: (...args: unknown[]) => mockPickGoogle(...args),
}));
jest.mock('../../../../lib/oneDrivePicker', () => ({ isOneDrivePickerConfigured: () => true, createOneDrivePickerSession: jest.fn() }));
jest.mock('../../../plugins/shared/OneDriveFolderPicker', () => ({ OneDriveFolderPicker: () => null }));
jest.mock('../../catalog/digestCountField', () => ({ createDigestCountField: () => ({ id: 'x', type: 'number_field', label: 'x' }) }));

if (typeof (global as any).structuredClone !== 'function') {
  (global as any).structuredClone = (value: unknown) => JSON.parse(JSON.stringify(value));
}

/* eslint-disable @typescript-eslint/no-require-imports */
const { useAutomationBuilderStore: store } =
  require('../../../../store/useAutomationBuilderStore') as typeof import('../../../../store/useAutomationBuilderStore');
const { StepSettings } = require('../../builder/StepSettings') as typeof import('../../builder/StepSettings');
const { UnappliedEditsProvider, useUnappliedEdits } =
  require('../../builder/UnappliedEdits') as typeof import('../../builder/UnappliedEdits');
/* eslint-enable @typescript-eslint/no-require-imports */

const form = { title: 'Registration', organization: { id: 'org1' } };
const onClose = jest.fn();
let edits: ReturnType<typeof useUnappliedEdits>;
const Probe = () => {
  edits = useUnappliedEdits();
  return null;
};

const openStep = async (config: object = {}, { actionType = 'google-sheets', isReadOnly = false } = {}) => {
  act(() =>
    store.getState().loadGraph({
      automationId: 'a1',
      formTitle: 'Registration',
      formFields: [],
      triggerType: 'form.submitted',
      graph: {
        nodes: [
          { id: 'trigger', type: 'trigger', data: {} },
          { id: 'sheet', type: 'action', data: { actionType, name: 'Guests sheet', config } },
          { id: 'end', type: 'end' },
        ],
        edges: [
          { id: 'e1', source: 'trigger', target: 'sheet' },
          { id: 'e2', source: 'sheet', target: 'end' },
        ],
      },
      isReadOnly,
    })
  );
  const Host = () => {
    const node = store((s) => s.nodes.find((n) => n.id === 'sheet')!);
    return <StepSettings node={node} form={form} onClose={onClose} />;
  };
  render(
    <UnappliedEditsProvider>
      <Probe />
      <Suspense fallback={null}>
        <Host />
      </Suspense>
    </UnappliedEditsProvider>
  );
  await waitFor(() => expect(screen.getByTestId(/^sheet-settings(-locked|-readonly)?$/)).toBeInTheDocument());
};
const savedNode = () => store.getState().nodes.find((n) => n.id === 'sheet')!.data as any;
const fileName = () => screen.getByLabelText('fields.fileName') as HTMLInputElement;
const type = (value: string) => fireEvent.change(fileName(), { target: { value } });
const serve = (accounts: object[], stepConnection: object | null = null, stepStates: object[] = []) => {
  server.handlers = {
    ...server.handlers,
    GetConnections: () => ({ connections: accounts }),
    GetAutomationStepConnection: () => ({ automationStepConnection: stepConnection }),
    GetAutomationStepStates: () => ({ automation: { id: 'a1', status: 'ACTIVE' }, automationStepStates: stepStates }),
    GetAutomationBackfillJob: () => ({ automationBackfillJob: null }),
  };
};
const shared = colleaguesConnection({ id: 'shared', accountEmail: 'team@example.com', shared: true });

beforeEach(() => {
  resetServer();
  sessionStorage.clear();
  mockPermission = 'OWNER';
  window.history.replaceState(null, '', '/builder/a1');
  jest.clearAllMocks();
});

test('no account yet: only a way to connect one', async () => {
  serve([]);
  await openStep();
  expect(screen.getByText('account.none.google')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'account.connect.google' })).toBeInTheDocument();
  expect(screen.queryByLabelText('fields.fileName')).toBeNull();
  expect(screen.getByTestId('sheet-settings-apply')).toBeDisabled();
});

test('lists my accounts and shared ones with who connected them, and saves the choice', async () => {
  serve([connection(), shared]);
  await openStep();
  expect(screen.getByText('account.connectedByYou')).toBeInTheDocument();
  expect(screen.getByText('account.connectedBy(Ravi) · account.shared')).toBeInTheDocument();
  expect(edits.hasEdits()).toBe(false);

  fireEvent.click(screen.getByLabelText(/me@example.com/));
  type('  Guests ');
  expect(edits.hasEdits()).toBe(true);
  fireEvent.click(screen.getByTestId('sheet-settings-apply'));
  expect(savedNode()).toMatchObject({ name: 'Guests sheet', config: { connectionId: 'mine', spreadsheetName: 'Guests' } });
  expect(onClose).toHaveBeenCalled();
  expect(edits.hasEdits()).toBe(false);
});

test('an owner is not offered a private account they only see because it needs replacing', async () => {
  serve([colleaguesConnection({ accountEmail: 'left@example.com', needsReplacing: true })]);
  await openStep();
  expect(screen.queryByText('left@example.com')).toBeNull();
});

test('Excel also asks for the worksheet', async () => {
  serve([connection({ provider: 'microsoft' })]);
  await openStep({ connectionId: 'mine', workbookName: 'Guests' }, { actionType: 'microsoft-sheets' });
  const worksheet = screen.getByLabelText('fields.worksheet');
  expect(worksheet).toHaveValue('Sheet1');
  fireEvent.change(worksheet, { target: { value: 'May' } });
  fireEvent.click(screen.getByTestId('sheet-settings-apply'));
  expect(savedNode().config).toMatchObject({ workbookName: 'Guests', worksheetName: 'May' });
});

describe('connecting', () => {
  it('leaves for the backend page, keeping typed values but never a token', async () => {
    serve([connection()]);
    server.handlers.StartConnection = () => ({ startConnection: '/api/integrations/google/auth?ticket=t' });
    await openStep({ connectionId: 'mine' });
    type('Guests');
    fireEvent.click(screen.getByTestId('connect-account'));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('https://api.example/api/integrations/google/auth?ticket=t'));
    expect(callsTo('StartConnection')).toEqual([{ organizationId: 'org1', provider: 'google', returnTo: '/builder/a1' }]);
    const stored = sessionStorage.getItem('dculus:connection-trip')!;
    expect(JSON.parse(stored)).toMatchObject({ nodeId: 'sheet', fields: { fileName: 'Guests' } });
    expect(stored).not.toMatch(/ticket|token/);
  });

  it('returns to this step even if the user moved on before leaving', async () => {
    serve([connection()]);
    server.handlers.StartConnection = () => ({ startConnection: '/api/x' });
    await openStep({ connectionId: 'mine' });
    fireEvent.click(screen.getByTestId('connect-account'));
    act(() => store.getState().setSelectedNodeId('trigger'));
    window.history.replaceState(null, '', '/elsewhere');
    await waitFor(() => expect(mockOpen).toHaveBeenCalled());
    expect(sessionStorage.getItem('dculus:automation-builder:selection:a1')).toBe('sheet');
    expect(JSON.parse(sessionStorage.getItem('dculus:connection-trip')!).path).toBe('/builder/a1');
  });

  it('can be tried again after going back from the sign-in page', async () => {
    serve([connection()]);
    server.handlers.StartConnection = () => ({ startConnection: '/api/x' });
    await openStep({ connectionId: 'mine' });
    fireEvent.click(screen.getByTestId('connect-account'));
    await waitFor(() => expect(mockOpen).toHaveBeenCalled());
    const show = (persisted: boolean) =>
      act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));
    show(false);
    expect(screen.getByTestId('connect-account')).toBeDisabled();
    show(true);
    expect(screen.getByTestId('connect-account')).toBeEnabled();
  });

  const comeBack = (hash: string, fields: object = { connectionId: 'mine', fileName: 'Typed', worksheet: 'Sheet1' }) => {
    sessionStorage.setItem('dculus:connection-trip', JSON.stringify({ path: '/builder/a1', nodeId: 'sheet', fields }));
    window.history.replaceState(null, '', `/builder/a1${hash}`);
  };

  it('selects the new account, restores what was typed and clears the address', async () => {
    comeBack('#connection=new', { connectionId: 'mine', fileName: 'Typed', folder: { id: 'f', name: 'Old' }, worksheet: 'Sheet1' });
    serve([connection(), connection({ id: 'new', accountEmail: 'new@example.com' })]);
    await openStep({ connectionId: 'mine', spreadsheetName: 'Saved' });
    expect(screen.getByLabelText(/new@example.com/)).toBeChecked();
    expect(fileName()).toHaveValue('Typed');
    // The folder was in the other account.
    expect(screen.getByTestId('sheet-folder')).toHaveTextContent('folder.root.google');
    expect(edits.hasEdits()).toBe(true);
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem('dculus:connection-trip')).toBeNull();
  });

  it.each([
    ['access_denied', 'errors.access_denied'],
    ['expired', 'errors.expired'],
    ['invalid_state', 'errors.invalid_state'],
    ['<b>made up</b>', 'errors.unknown'],
  ])('explains %s and keeps what was typed', async (code, message) => {
    comeBack(`#connection_error=${encodeURIComponent(code)}`);
    serve([connection()]);
    await openStep({ connectionId: 'mine' });
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(fileName()).toHaveValue('Typed');
    expect(window.location.hash).toBe('');
  });

  it('says when the server has no credentials for the provider', async () => {
    serve([]);
    server.handlers.StartConnection = () =>
      Object.assign(new Error('x'), { errors: [{ extensions: { code: 'CONNECTION_PROVIDER_UNAVAILABLE' } }] });
    await openStep();
    fireEvent.click(screen.getByTestId('connect-account'));
    expect(await screen.findByText('errors.provider_unavailable')).toBeInTheDocument();
    expect(mockOpen).not.toHaveBeenCalled();
  });
});

describe("a colleague's private account", () => {
  const config = { connectionId: 'theirs', spreadsheetName: 'Guests' };

  it('locks the settings and says whose account it is', async () => {
    serve([connection()], colleaguesConnection());
    await openStep(config);
    expect(screen.getByTestId('sheet-settings-locked')).toHaveTextContent('account.connectedBy(Ravi)');
    expect(screen.getByText('locked.share(Ravi)')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('sheet-settings-apply')).toBeNull();
    expect(edits.hasEdits()).toBe(false);
  });

  it('unlocks once another account is chosen, or can be kept', async () => {
    serve([connection()], colleaguesConnection());
    await openStep(config);
    fireEvent.click(screen.getByRole('button', { name: 'locked.choose' }));
    expect(edits.hasEdits()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'locked.keep' }));
    expect(screen.getByTestId('sheet-settings-locked')).toBeInTheDocument();
    expect(edits.hasEdits()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'locked.choose' }));
    fireEvent.click(screen.getByLabelText(/me@example.com/));
    fireEvent.click(screen.getByTestId('sheet-settings-apply'));
    expect(savedNode().config).toMatchObject({ connectionId: 'mine', spreadsheetName: 'Guests' });
  });

  it('asks the colleague to reconnect rather than offering it', async () => {
    serve([], colleaguesConnection({ status: 'NEEDS_RECONNECT' }));
    await openStep(config);
    expect(screen.getByText('reconnect.theirs(Ravi)')).toBeInTheDocument();
    expect(screen.queryByTestId('reconnect-account')).toBeNull();
  });

  it('warns when that person left', async () => {
    serve([], colleaguesConnection({ connectedBy: null, needsReplacing: true }));
    await openStep(config);
    expect(screen.getByText('replace.note')).toBeInTheDocument();
    // There is nobody left to ask.
    expect(screen.queryByText(/locked\.share/)).toBeNull();
  });

  it.each([false, true])('offers a retry when the lookup fails (read-only: %s)', async (isReadOnly) => {
    serve([connection()], colleaguesConnection());
    const lookUp = server.handlers.GetAutomationStepConnection;
    server.handlers.GetAutomationStepConnection = () => new Error('offline');
    await openStep(config, { isReadOnly });
    expect(screen.getByText('account.loadError')).toBeInTheDocument();
    expect(screen.queryByText('account.removed')).toBeNull();
    expect(screen.queryByText('account.notChosen')).toBeNull();
    expect(screen.queryByTestId('account-picker')).toBeNull();
    server.handlers.GetAutomationStepConnection = lookUp;
    fireEvent.click(screen.getByRole('button', { name: 'account.retry' }));
    await waitFor(() => expect(screen.getByText('account.connectedBy(Ravi)')).toBeInTheDocument());
    expect(screen.queryByText('account.loadError')).toBeNull();
  });

  it('says so when the account no longer exists', async () => {
    serve([connection()], null);
    await openStep(config);
    expect(screen.getByText('account.removed')).toBeInTheDocument();
    expect(screen.getByTestId('account-picker')).toBeInTheDocument();
  });
});

test('my account that lost access can be reconnected from the step', async () => {
  serve([connection({ status: 'NEEDS_RECONNECT' })]);
  server.handlers.StartConnection = () => ({ startConnection: '/api/x' });
  await openStep({ connectionId: 'mine' });
  expect(screen.getByText('reconnect.mine(me@example.com)')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('reconnect-account'));
  await waitFor(() => expect(mockOpen).toHaveBeenCalled());
});

test('a viewer sees the settings and can change nothing', async () => {
  mockPermission = 'VIEWER';
  serve([], colleaguesConnection());
  await openStep({ connectionId: 'theirs', spreadsheetName: 'Guests' }, { isReadOnly: true });
  expect(screen.getByTestId('sheet-settings-readonly')).toHaveTextContent('Guests');
  expect(screen.queryByRole('button')).toBeNull();
});

describe('folder', () => {
  it('uses a token fetched for the click and kept nowhere', async () => {
    serve([connection()], null, [{ nodeId: 'sheet', fileUrl: 'https://file', fileName: 'x', pendingResponses: 0 }]);
    server.handlers.GetConnectionPickerToken = () => ({ connectionPickerToken: 'secret-token' });
    mockPickGoogle.mockResolvedValue({ id: 'f1', name: 'Events' });
    await openStep({ connectionId: 'mine' });
    expect(screen.queryByText('folder.newFile')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'folder.choose' }));
    await waitFor(() => expect(screen.getByTestId('sheet-folder')).toHaveTextContent('Events'));
    expect(mockPickGoogle).toHaveBeenCalledWith('secret-token', 'folder.choose');
    // There is a file already, and this will not move it.
    expect(screen.getByText('folder.newFile')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sheet-settings-apply'));
    expect(savedNode().config.destinationFolder).toEqual({ id: 'f1', name: 'Events' });
    expect(JSON.stringify([{ ...sessionStorage }, { ...localStorage }, savedNode()])).not.toContain('secret-token');
  });

  it('is left to the person who connected a shared account', async () => {
    serve([shared]);
    await openStep({ connectionId: 'shared' });
    expect(screen.getByText('folder.onlyConnector(Ravi)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^folder\./ })).toBeNull();
    // Naming the file is still theirs to do.
    expect(fileName()).toBeEnabled();
  });
});

describe('sharing', () => {
  const toggle = () => fireEvent.click(screen.getByTestId('connection-share-switch'));

  it('is confirmed before it is turned on, and is not an edit of the step', async () => {
    serve([connection()]);
    server.handlers.SetConnectionShared = () => ({ setConnectionShared: {} });
    await openStep({ connectionId: 'mine' });
    toggle();
    expect(callsTo('SetConnectionShared')).toEqual([]);
    expect(screen.getByRole('alertdialog').closest('form')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'share.confirm' }));
    await waitFor(() => expect(callsTo('SetConnectionShared')).toEqual([{ id: 'mine', shared: true }]));
    expect(edits.hasEdits()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is turned off straight away', async () => {
    serve([connection({ shared: true })]);
    await openStep({ connectionId: 'mine' });
    toggle();
    await waitFor(() => expect(callsTo('SetConnectionShared')).toEqual([{ id: 'mine', shared: false }]));
  });

  it("lets an organization owner stop a colleague's sharing, but not start it", async () => {
    serve([{ ...shared, canManage: true }]);
    await openStep({ connectionId: 'shared' });
    expect(screen.getByTestId('connection-share-switch')).toBeEnabled();
  });

  it('is not offered to other members, and reports a failure', async () => {
    serve([shared, connection({ shared: true })]);
    server.handlers.SetConnectionShared = () => new Error('No');
    await openStep({ connectionId: 'shared' });
    expect(screen.queryByTestId('connection-share-switch')).toBeNull();
    fireEvent.click(screen.getByLabelText(/me@example.com/));
    toggle();
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('share.error', 'codes.INTERNAL_SERVER_ERROR.message'));
  });
});

test('applying from the "unapplied changes" question saves the step', async () => {
  serve([connection()]);
  await openStep({ connectionId: 'mine' });
  type('Guests');
  const next = jest.fn();
  act(() => edits.guard(next));
  // jsdom has requestSubmit only in newer versions.
  HTMLFormElement.prototype.requestSubmit = function requestSubmit() {
    fireEvent.submit(this);
  };
  fireEvent.click(screen.getByRole('button', { name: 'builder.panel.action.applyButton' }));
  expect(savedNode().config.spreadsheetName).toBe('Guests');
  expect(next).toHaveBeenCalled();
});
