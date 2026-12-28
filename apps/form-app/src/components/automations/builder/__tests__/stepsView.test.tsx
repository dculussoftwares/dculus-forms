/** Steps view, view switching and the unapplied-edits guard, against the real builder store. */
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';

jest.unmock('zustand');
jest.mock('@apollo/client', () => ({ gql: () => ({}) }));
jest.mock('@apollo/client/react', () => ({ useLazyQuery: jest.fn(), useQuery: jest.fn(), useMutation: jest.fn() }));
jest.mock('../../../../lib/edition', () => ({ isIntegrationAvailable: () => true }));
jest.mock('../../catalog/digestCountField', () => ({
  createDigestCountField: () => ({ id: '__digestCount', type: 'number_field', label: 'Count' }),
}));
jest.mock('../../../../hooks/useTranslation', () => {
  const t = (key: string, options?: { values?: Record<string, unknown> }) =>
    options?.values ? `${key}(${Object.values(options.values).join(',')})` : key;
  return { useTranslation: () => ({ t, locale: 'en' }) };
});
jest.mock('@dculus/ui', () => {
  const R = jest.requireActual('react');
  const el = (tag: string) => ({ children, variant: _v, size: _s, ...props }: any) => R.createElement(tag, props, children);
  const pass = ({ children }: any) => R.createElement(R.Fragment, null, children);
  return {
    Button: el('button'),
    Badge: el('span'),
    Label: el('label'),
    Input: (props: any) => R.createElement('input', props),
    LoadingSpinner: () => null,
    Select: pass,
    SelectTrigger: pass,
    SelectValue: () => null,
    SelectContent: () => null,
    SelectItem: () => null,
    AlertDialog: ({ open, children }: any) => (open ? R.createElement('div', { role: 'alertdialog' }, children) : null),
    AlertDialogContent: pass,
    AlertDialogHeader: pass,
    AlertDialogFooter: pass,
    AlertDialogTitle: el('h2'),
    AlertDialogDescription: el('p'),
    AlertDialogAction: el('button'),
    AlertDialogCancel: el('button'),
  };
});
// A stand-in for an app's config form: keeps typing to itself until submitted.
jest.mock('../../../../plugins/webhook/ConfigForm', () => {
  const R = jest.requireActual('react');
  return {
    WebhookConfigForm: ({ initialData, onSave, onCancel }: any) => {
      const [url, setUrl] = R.useState(initialData.config.url ?? '');
      const submit = (e: any) => {
        e.preventDefault();
        if (url) void onSave({ name: 'Hook', config: { url } });
      };
      return R.createElement(
        'form',
        { onSubmit: submit },
        R.createElement('input', { 'aria-label': 'url', value: url, onChange: (e: any) => setUrl(e.target.value) }),
        R.createElement('button', { type: 'button', onClick: onCancel }, 'cancel-form')
      );
    },
  };
});

if (typeof (global as any).structuredClone !== 'function') {
  (global as any).structuredClone = (value: unknown) => JSON.parse(JSON.stringify(value));
}

/* eslint-disable @typescript-eslint/no-require-imports */
const { useAutomationBuilderStore: store } =
  require('../../../../store/useAutomationBuilderStore') as typeof import('../../../../store/useAutomationBuilderStore');
const { StepsView } = require('../steps/StepsView') as typeof import('../steps/StepsView');
const { UnappliedEditsProvider } = require('../UnappliedEdits') as typeof import('../UnappliedEdits');
const { useAutomationView } = require('../useAutomationView') as typeof import('../useAutomationView');
const { isSplitCondition, walkMainPath } = require('../graphPath') as typeof import('../graphPath');
/* eslint-enable @typescript-eslint/no-require-imports */

type Node = { id: string; type: string; data?: any };
type Edge = { id: string; source: string; target: string; sourceHandle?: 'true' | 'false' };

const trigger = { id: 'trigger', type: 'trigger', data: {} };
const end = { id: 'end', type: 'end' };
const delay = { id: 'wait', type: 'delay', data: { amount: 1, unit: 'hours' } };
const hook = { id: 'hook', type: 'action', data: { actionType: 'webhook', name: 'Hook', config: {} } };

const load = (nodes: Node[], edges: Edge[], extra: object = {}) =>
  act(() =>
    store.getState().loadGraph({
      automationId: 'a1',
      formTitle: 'Form',
      formFields: [],
      triggerType: 'form.submitted',
      graph: { nodes, edges },
      isReadOnly: false,
      ...extra,
    })
  );
const loadLinear = (middle: Node[] = [], extra: object = {}) => {
  const nodes = [trigger, ...middle, end];
  load(
    nodes,
    nodes.slice(0, -1).map((n, i) => ({ id: `e${i}`, source: n.id, target: nodes[i + 1].id })),
    extra
  );
};
const stepTypes = () => screen.getAllByTestId('automation-step').map((el) => el.getAttribute('data-step-type'));
const renderSteps = () =>
  render(
    <UnappliedEditsProvider>
      <StepsView />
    </UnappliedEditsProvider>
  );

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('split detection', () => {
  const nodes = [trigger, { id: 'c', type: 'condition' }, hook, delay, end];
  const edges = (falseTarget: string): Edge[] => [
    { id: '1', source: 'trigger', target: 'c' },
    { id: '2', source: 'c', target: 'hook', sourceHandle: 'true' },
    { id: '3', source: 'c', target: falseTarget, sourceHandle: 'false' },
    { id: '4', source: 'hook', target: 'end' },
    { id: '5', source: 'wait', target: 'end' },
  ];

  it('is a split only when "No" leads somewhere other than End', () => {
    expect(isSplitCondition('c', nodes, edges('end'))).toBe(false);
    expect(isSplitCondition('c', nodes, edges('wait'))).toBe(true);
    expect(isSplitCondition('c', nodes, edges('end'), ['c'])).toBe(true);
    expect(isSplitCondition('hook', nodes, edges('wait'), ['hook'])).toBe(false);
  });

  it('walks the whole chain, or up to the split', () => {
    const linear = nodes.filter((n) => n.id !== 'wait');
    expect(walkMainPath(linear, edges('end')).complete).toBe(true);
    const split = walkMainPath(nodes, edges('wait'));
    expect(split.complete).toBe(false);
    expect(split.steps.map((s) => s.node.id)).toEqual(['trigger', 'c']);
  });

  it('does not loop on a broken graph or hide unreachable steps', () => {
    const loop: Edge[] = [
      { id: '1', source: 'trigger', target: 'wait' },
      { id: '2', source: 'wait', target: 'trigger' },
    ];
    expect(walkMainPath([trigger, delay], loop).complete).toBe(false);
    expect(walkMainPath([trigger, delay, end], [{ id: '1', source: 'trigger', target: 'end' }]).complete).toBe(false);
  });
});

describe('useAutomationView', () => {
  it('starts on Steps and remembers the choice', () => {
    loadLinear();
    const { result, unmount } = renderHook(() => useAutomationView('a1'));
    expect(result.current.view).toBe('steps');
    act(() => result.current.setView('canvas'));
    unmount();
    expect(renderHook(() => useAutomationView('a1')).result.current.view).toBe('canvas');
  });

  it('forces Canvas for a split without changing the saved choice, and frees Steps afterwards', () => {
    loadLinear([hook]);
    const { result } = renderHook(() => useAutomationView('a1'));

    let splitId: string | null = null;
    act(() => {
      splitId = store.getState().insertStepOnEdge('e0', 'condition', { rules: [], combinator: 'AND' }, { asSplit: true });
    });
    expect(result.current).toMatchObject({ view: 'canvas', canShowSteps: false });

    act(() => store.getState().removeNode(splitId!));
    expect(result.current).toMatchObject({ view: 'canvas', canShowSteps: true });
    expect(renderHook(() => useAutomationView('a1')).result.current.view).toBe('steps');
  });

  it('turns "Only continue if" into a split when a step is added after No', () => {
    loadLinear([hook]);
    const { result } = renderHook(() => useAutomationView('a1'));
    let id: string | null = null;
    act(() => {
      id = store.getState().insertStepOnEdge('e0', 'condition', { rules: [], combinator: 'AND' });
    });
    expect(result.current.canShowSteps).toBe(true);

    const noEdge = store.getState().edges.find((e) => e.source === id && e.sourceHandle === 'false')!;
    act(() => {
      store.getState().insertStepOnEdge(noEdge.id, 'delay', { amount: 1, unit: 'days' });
    });
    expect(result.current.canShowSteps).toBe(false);
  });

  it('ignores the previous automation still held by the store', () => {
    loadLinear();
    const { result } = renderHook(() => useAutomationView('another'));
    expect(result.current.isLoaded).toBe(false);
    expect(result.current.canShowSteps).toBe(true);
  });
});

describe('StepsView', () => {
  it('adds a step between two others, opens it and announces it', async () => {
    loadLinear([hook]);
    renderSteps();
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    fireEvent.click(screen.getByTestId('automation-pick-delay'));

    expect(stepTypes()).toEqual(['form.submitted', 'delay', 'webhook']);
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
    const header = screen.getByRole('button', { name: /^steps\.delay\.name/, expanded: true });
    await waitFor(() => expect(header).toHaveFocus());
    expect(screen.getByText('builder.addStep.added(steps.delay.name)')).toBeInTheDocument();
  });

  it('picks the first match with Enter and closes with Escape', () => {
    loadLinear();
    renderSteps();
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    const search = screen.getByRole('searchbox');
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'webhook' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(stepTypes()).toEqual(['form.submitted', 'webhook']);

    const addButton = () => screen.getByTestId('automation-add-after-trigger');
    fireEvent.click(addButton());
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
  });

  it('removes a step and moves focus to the one before it', async () => {
    loadLinear([delay]);
    renderSteps();
    fireEvent.click(screen.getByRole('button', { name: /^steps\.delay\.name/ }));
    fireEvent.click(await screen.findByTestId('automation-remove-step'));
    expect(stepTypes()).toEqual(['form.submitted']);
    await waitFor(() => expect(screen.getByRole('button', { name: /^steps\.formSubmitted\.name/ })).toHaveFocus());
  });

  it('shows what is unfinished and what the server refused', () => {
    loadLinear([hook, delay]);
    act(() => store.getState().setValidationErrors([{ nodeId: 'wait', code: 'X', message: 'Too long' }]));
    renderSteps();
    const [, hookCard, waitCard] = screen.getAllByTestId('automation-step');
    expect(within(hookCard).getByText('builder.nodes.action.setupRequired')).toBeInTheDocument();
    expect(within(waitCard).getByText('Too long')).toBeInTheDocument();
  });

  it('allows nothing between a schedule and collecting responses', () => {
    loadLinear([{ id: 'digest', type: 'digest', data: {} }], { triggerType: 'schedule' });
    renderSteps();
    expect(screen.queryByTestId('automation-add-after-trigger')).toBeNull();
    expect(screen.getByTestId('automation-add-after-digest')).toBeInTheDocument();
  });

  it('offers no editing to viewers', async () => {
    loadLinear([delay], { isReadOnly: true });
    renderSteps();
    expect(screen.queryByTestId('automation-add-after-trigger')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^steps\.delay\.name/ }));
    await screen.findByTestId('automation-step-settings');
    expect(screen.queryByTestId('automation-remove-step')).toBeNull();
  });
});

describe('unapplied edits', () => {
  const openHookAndType = async (value: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^Hook/ }));
    fireEvent.pointerDown(await screen.findByLabelText('url'));
    fireEvent.change(screen.getByLabelText('url'), { target: { value } });
  };
  const switchToWait = () => fireEvent.click(screen.getByRole('button', { name: /^steps\.delay\.name/ }));

  beforeEach(() => loadLinear([hook, delay]));

  it('switches freely when nothing was typed', async () => {
    renderSteps();
    fireEvent.click(screen.getByRole('button', { name: /^Hook/ }));
    await screen.findByLabelText('url');
    switchToWait();
    expect(store.getState().selectedNodeId).toBe('wait');
  });

  it('keeps the step open until the user decides', async () => {
    renderSteps();
    await openHookAndType('https://a.example');
    switchToWait();
    expect(store.getState().selectedNodeId).toBe('hook');
    fireEvent.click(screen.getByText('builder.panel.action.keepEditing'));
    expect(screen.getByLabelText('url')).toHaveValue('https://a.example');
  });

  it('applies, then carries on to where the user was going', async () => {
    renderSteps();
    await openHookAndType('https://a.example');
    switchToWait();
    fireEvent.click(screen.getByText('builder.panel.action.applyButton'));
    await waitFor(() => expect(store.getState().selectedNodeId).toBe('wait'));
    expect((store.getState().nodes.find((n) => n.id === 'hook')!.data as any).config.url).toBe('https://a.example');
  });

  it('discards on request', async () => {
    renderSteps();
    await openHookAndType('https://a.example');
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
    fireEvent.click(screen.getByText('builder.panel.action.discardEdits'));
    expect(screen.getByTestId('automation-step-picker')).toBeInTheDocument();
    expect((store.getState().nodes.find((n) => n.id === 'hook')!.data as any).config).toEqual({});
  });
});
