import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  apolloReact as mockApollo,
  callsTo,
  resetServer,
  server,
  translation as mockTranslation,
  uiKit as mockUi,
} from '../../connections/testing';

const mockNavigate = jest.fn();
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
jest.mock('@apollo/client', () => ({
  gql: (parts: TemplateStringsArray, ...rest: string[]) => String.raw({ raw: parts }, ...rest),
}));
jest.mock('@apollo/client/react', () => mockApollo);
jest.mock('@dculus/ui', () => mockUi);
jest.mock('../../../hooks/useTranslation', () => mockTranslation);
jest.mock('../../../lib/edition', () => ({ isIntegrationAvailable: () => true }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SheetSyncButton } = require('../SheetSyncButton') as typeof import('../SheetSyncButton');

const automation = (id: string, actionType = 'google-sheets', where: 'graph' | 'draftGraph' = 'graph') => ({
  id,
  name: `Automation ${id}`,
  status: 'ACTIVE',
  graph: { nodes: [] },
  [where]: { nodes: [{ id: `${id}-sheet`, type: 'action', data: { actionType } }] },
});
const serve = (automations: object[], files: Record<string, string> = {}) => {
  server.handlers = {
    GetFormAutomations: () => ({ formAutomations: automations }),
    GetAutomationStepStates: ({ automationId }: { automationId: string }) => ({
      automation: { id: automationId, status: 'ACTIVE' },
      automationStepStates: [{ nodeId: `${automationId}-sheet`, fileUrl: files[automationId] ?? null, pendingResponses: 0 }],
    }),
    CreateAutomation: () => ({
      createAutomation: { id: 'new', graph: { nodes: [{ id: 's', type: 'action', data: { actionType: 'google-sheets', config: {} } }] } },
    }),
  };
};
const show = (canEdit = true) => render(<SheetSyncButton type="google-sheets" formId="f1" canEdit={canEdit} />);
const main = () => screen.getByTestId('sync-google-sheets');
const selection = (id: string) => sessionStorage.getItem(`dculus:automation-builder:selection:${id}`);

beforeEach(() => {
  resetServer();
  sessionStorage.clear();
  mockNavigate.mockClear();
});

test('none yet: creates one from the template and opens the step', async () => {
  serve([automation('x', 'microsoft-sheets')]);
  show();
  fireEvent.click(main());
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/f1/builder/automations/new'));
  expect(callsTo('CreateAutomation')).toEqual([
    { formId: 'f1', name: 'steps.googleSheets.name', triggerType: 'form.submitted', template: 'google-sheets' },
  ]);
  expect(selection('new')).toBe('s');
});

test('does nothing until the list is known, so none is created twice', () => {
  show();
  expect(main()).toBeDisabled();
});

test('one with a file: opens the file', () => {
  serve([automation('a')], { a: 'https://sheet.example/a' });
  show();
  expect(main()).toHaveAttribute('href', 'https://sheet.example/a');
});

test('one without a file, even an unpublished one: opens the step', () => {
  serve([automation('a', 'google-sheets', 'draftGraph')]);
  show();
  fireEvent.click(main());
  expect(mockNavigate).toHaveBeenCalledWith('/dashboard/form/f1/builder/automations/a');
  expect(selection('a')).toBe('a-sheet');
});

test('several: a menu of files and steps', () => {
  serve([automation('a'), automation('b')], { a: 'https://sheet.example/a' });
  show();
  expect(screen.getByRole('link', { name: /Automation a/ })).toHaveAttribute('href', 'https://sheet.example/a');
  fireEvent.click(screen.getByRole('button', { name: 'Automation b' }));
  expect(selection('b')).toBe('b-sheet');
});

test('a published step removed only in the draft is still found, and not listed twice', () => {
  const published = automation('a');
  serve([{ ...published, draftGraph: { nodes: [] } }], { a: 'https://sheet.example/a' });
  const { unmount } = show();
  expect(main()).toHaveAttribute('href', 'https://sheet.example/a');
  unmount();
  serve([{ ...published, draftGraph: published.graph }], { a: 'https://sheet.example/a' });
  show();
  expect(main()).toHaveAttribute('href', 'https://sheet.example/a');
});

test('a step removed from an automation that was never on is gone', async () => {
  serve([{ ...automation('a'), status: 'DRAFT', draftGraph: { nodes: [] } }]);
  show();
  fireEvent.click(main());
  await waitFor(() => expect(callsTo('CreateAutomation')).toHaveLength(1));
});

test('two steps of one automation can be told apart', () => {
  const step = { type: 'action', data: { actionType: 'google-sheets' } };
  serve([{ ...automation('a'), graph: { nodes: [{ ...step, id: 'a-sheet' }, { ...step, id: 'a-other' }] } }]);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Automation a (2)' }));
  expect(selection('a')).toBe('a-other');
  expect(screen.getByRole('button', { name: 'Automation a (1)' })).toBeInTheDocument();
});

test('a viewer is not offered to create one, but can open an existing file', () => {
  serve([]);
  const { container, unmount } = show(false);
  expect(container).toBeEmptyDOMElement();
  unmount();
  serve([automation('a')], { a: 'https://sheet.example/a' });
  show(false);
  expect(main()).toHaveAttribute('href');
});
