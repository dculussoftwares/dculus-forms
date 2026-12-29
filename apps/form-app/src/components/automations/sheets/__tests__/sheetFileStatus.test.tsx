import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  apolloReact as mockApollo,
  callsTo,
  pendingQueries,
  refresh,
  resetServer,
  seedCache,
  server,
  toasts,
  translation as mockTranslation,
  uiKit as mockUi,
} from '../../../connections/testing';

let mockPermission = 'OWNER';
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

/* eslint-disable @typescript-eslint/no-require-imports */
const { COUNT_LAG_MS, SheetFileStatus } = require('../SheetFileStatus') as typeof import('../SheetFileStatus');
const { BackfillOffer } = require('../BackfillOffer') as typeof import('../BackfillOffer');
/* eslint-enable @typescript-eslint/no-require-imports */

let state: { fileUrl: string | null; pendingResponses: number } | null;
let job: any;
let status: string;
const running = { id: 'j1', status: 'running', totalCount: 40, processedCount: 10, succeededCount: 10, errorMessage: null };

beforeEach(() => {
  resetServer();
  jest.clearAllMocks();
  mockPermission = 'OWNER';
  state = { fileUrl: 'https://sheet.example/1', pendingResponses: 12 };
  job = null;
  status = 'ACTIVE';
  server.handlers = {
    GetAutomationStepStates: () => ({
      automation: { id: 'a1', status },
      automationStepStates: state ? [{ nodeId: 'n1', fileName: 'x', ...state }] : [],
    }),
    GetAutomationBackfillJob: () => ({ automationBackfillJob: job }),
    StartAutomationBackfill: () => {
      job = running;
      return { startAutomationBackfill: job };
    },
    CancelAutomationBackfill: () => {
      job = { ...running, status: 'cancelled' };
      return { cancelAutomationBackfill: job };
    },
  };
});
const show = () => render(<SheetFileStatus automationId="a1" nodeId="n1" />);
const button = (name: string) => screen.queryByRole('button', { name });

test('links to the file and offers the missing responses, saying what will not happen', () => {
  show();
  expect(screen.getByRole('link', { name: 'file.open' })).toHaveAttribute('href', 'https://sheet.example/1');
  expect(screen.getByText('backfill.pendingMany(12)')).toBeInTheDocument();
  expect(screen.getByText('backfill.note')).toBeInTheDocument();
  expect(server.polling).toBe(0);
});

test('shows nothing for a step that was never published or turned on', () => {
  state = null;
  const { container, unmount } = show();
  expect(container).toBeEmptyDOMElement();
  unmount();
  state = { fileUrl: null, pendingResponses: 12 };
  status = 'DRAFT';
  expect(show().container).toBeEmptyDOMElement();
});

test('polls only while the job runs, then says everything is there', async () => {
  show();
  fireEvent.click(button('backfill.add')!);
  await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25'));
  expect(callsTo('StartAutomationBackfill')).toEqual([{ automationId: 'a1', nodeId: 'n1' }]);
  expect(server.polling).toBe(1);

  job = { ...running, status: 'completed', processedCount: 40 };
  state = { fileUrl: 'https://sheet.example/1', pendingResponses: 0 };
  act(refresh);
  expect(screen.getByText('backfill.done')).toBeInTheDocument();
  expect(server.polling).toBe(0);
});

test('polls from the start result alone, while the job is still being counted', async () => {
  const counting = { ...running, totalCount: 0, processedCount: 0 };
  // The job query keeps its old answer until the first poll.
  server.handlers.StartAutomationBackfill = () => ({ startAutomationBackfill: counting });
  show();
  fireEvent.click(button('backfill.add')!);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('backfill.counting'));
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  expect(screen.queryByText(/backfill\.progress/)).toBeNull();
  expect(server.polling).toBe(1);

  job = { ...running, processedCount: 0 };
  act(refresh);
  expect(screen.getByRole('status')).toHaveTextContent('backfill.progress(0,40)');
  expect(server.polling).toBe(1);
  job = { ...running, status: 'completed', processedCount: 40 };
  act(refresh);
  expect(server.polling).toBe(0);
});

test('settles when there was nothing to add, even if the count lags behind', async () => {
  show();
  server.handlers.StartAutomationBackfill = () => ({ startAutomationBackfill: { ...running, totalCount: 0 } });
  fireEvent.click(button('backfill.add')!);
  await waitFor(() => expect(screen.getByText('backfill.counting')).toBeInTheDocument());
  job = { ...running, status: 'completed', totalCount: 0, processedCount: 0 };
  act(refresh);
  expect(state!.pendingResponses).toBe(12);
  expect(screen.getByText('backfill.done')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(button('backfill.add')).toBeNull();
  expect(server.polling).toBe(0);
});

test('shows a real count again once the server cannot be lagging', async () => {
  jest.useFakeTimers();
  try {
    job = running;
    show();
    job = { ...running, status: 'completed' };
    act(refresh);
    expect(screen.getByText('backfill.done')).toBeInTheDocument();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(COUNT_LAG_MS);
    });
    expect(screen.getByText('backfill.pendingMany(12)')).toBeInTheDocument();
    expect(button('backfill.add')).toBeEnabled();
  } finally {
    jest.useRealTimers();
  }
});

test('cannot start until it is known whether a job is running', () => {
  pendingQueries.add('GetAutomationBackfillJob');
  seedCache('GetAutomationBackfillJob', { automationBackfillJob: null });
  show();
  // A late "no job" answer would otherwise hide the job just started.
  expect(button('backfill.add')).toBeDisabled();
  pendingQueries.clear();
  act(refresh);
  expect(button('backfill.add')).toBeEnabled();
});

test('can be cancelled', async () => {
  job = running;
  show();
  fireEvent.click(button('backfill.cancel')!);
  await waitFor(() => expect(screen.getByText('backfill.cancelled')).toBeInTheDocument());
  expect(callsTo('CancelAutomationBackfill')).toEqual([{ jobId: 'j1' }]);
  expect(button('backfill.add')).toBeInTheDocument();
});

test('a failure gives the reason and another try', () => {
  job = { ...running, status: 'failed', errorMessage: 'Connect this account again' };
  show();
  expect(screen.getByRole('alert')).toHaveTextContent('backfill.failed: Connect this account again');
  expect(button('backfill.tryAgain')).toBeInTheDocument();
});

test('a refused start is reported', async () => {
  server.handlers.StartAutomationBackfill = () =>
    Object.assign(new Error('x'), { errors: [{ extensions: { code: 'AUTOMATION_BACKFILL_RUNNING' } }] });
  show();
  fireEvent.click(button('backfill.add')!);
  await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('backfill.startError', 'codes.AUTOMATION_BACKFILL_RUNNING.message'));
});

test('waits for the automation to be on', () => {
  status = 'PAUSED';
  show();
  expect(screen.getByText('backfill.turnOn')).toBeInTheDocument();
  expect(button('backfill.add')).toBeNull();
});

test.each([
  ['EDITOR', true],
  ['VIEWER', false],
])('%s cannot start or cancel', (permission, isTold) => {
  mockPermission = permission;
  const { unmount } = show();
  expect(button('backfill.add')).toBeNull();
  expect(!!screen.queryByText('backfill.askOwner')).toBe(isTold);
  unmount();
  job = running;
  show();
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  expect(button('backfill.cancel')).toBeNull();
});

describe('after turning an automation on', () => {
  const offer = () => render(<BackfillOffer automationId="a1" name="Guests" onClose={jest.fn()} />);

  it('offers the missing responses and stays to show the result', () => {
    offer();
    expect(screen.getByTestId('backfill-offer')).toHaveTextContent('backfill.pendingMany(12)');
    state = { fileUrl: 'https://sheet.example/1', pendingResponses: 0 };
    act(refresh);
    expect(screen.getByTestId('backfill-offer')).toHaveTextContent('backfill.done');
  });

  it('adds a step that turns out to be missing responses later', () => {
    const first = { nodeId: 'n1', fileName: 'x', fileUrl: null, pendingResponses: 12 };
    let steps = [first, { ...first, nodeId: 'n2', pendingResponses: 0 }];
    server.handlers.GetAutomationStepStates = () => ({
      automation: { id: 'a1', status },
      automationStepStates: steps,
    });
    offer();
    expect(screen.getAllByTestId('sheet-file-status')).toHaveLength(1);
    steps = [{ ...first, pendingResponses: 0 }, { ...first, nodeId: 'n2', pendingResponses: 3 }];
    act(refresh);
    expect(screen.getAllByTestId('sheet-file-status')).toHaveLength(2);
    expect(screen.getByText('backfill.pendingMany(3)')).toBeInTheDocument();
  });

  it('stays away when nothing is missing', () => {
    state = { fileUrl: null, pendingResponses: 0 };
    expect(offer().container).toBeEmptyDOMElement();
  });
});
