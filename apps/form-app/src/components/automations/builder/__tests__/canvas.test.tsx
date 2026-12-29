/** The canvas, its side panel and the unapplied-edits guard, against the real builder store. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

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
// React Flow draws nothing without real element sizes, so this keeps only what the canvas relies on.
jest.mock('@xyflow/react', () => {
  const R = jest.requireActual('react');
  const pass = ({ children }: any) => R.createElement(R.Fragment, null, children);
  return {
    ReactFlow: ({ nodes, edges, nodeTypes, edgeTypes, onNodeClick }: any) =>
      R.createElement(
        'div',
        null,
        nodes.map((n: any) =>
          R.createElement(
            'div',
            {
              key: n.id,
              className: 'react-flow__node',
              'data-id': n.id,
              'aria-label': n.ariaLabel,
              role: 'group',
              tabIndex: 0,
              onClick: (e: any) => onNodeClick(e, n),
            },
            R.createElement(nodeTypes[n.type], n)
          )
        ),
        edges.map((e: any) => R.createElement(edgeTypes[e.type], { ...e, key: e.id, sourceHandleId: e.sourceHandle }))
      ),
    ReactFlowProvider: pass,
    EdgeLabelRenderer: pass,
    Background: () => null,
    Controls: () => null,
    MiniMap: () => null,
    Handle: () => null,
    BaseEdge: () => null,
    BackgroundVariant: {},
    MarkerType: {},
    Position: {},
    getBezierPath: () => ['', 0, 0],
    useReactFlow: () => ({ fitView: jest.fn(), getZoom: () => 1 }),
  };
});
jest.mock('@dculus/ui', () => {
  const R = jest.requireActual('react');
  const el = (tag: string) => ({ children, variant: _v, size: _s, ...props }: any) => R.createElement(tag, props, children);
  const pass = ({ children }: any) => R.createElement(R.Fragment, null, children);
  const Open = R.createContext({ open: false, onOpenChange: (_open: boolean) => undefined });
  return {
    Popover: ({ open = false, onOpenChange, children }: any) =>
      R.createElement(Open.Provider, { value: { open, onOpenChange } }, children),
    PopoverTrigger: ({ children }: any) => {
      const { open, onOpenChange } = R.useContext(Open);
      return onOpenChange ? R.cloneElement(children, { onClick: () => onOpenChange(!open) }) : children;
    },
    // Popovers the test cannot control (the error details) show their content at once.
    PopoverContent: ({ children }: any) => {
      const { open, onOpenChange } = R.useContext(Open);
      return open || !onOpenChange ? R.createElement('div', null, children) : null;
    },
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
const { AutomationCanvas } = require('../AutomationCanvas') as typeof import('../AutomationCanvas');
const { DEFAULT_DIMENSIONS } = require('../layout') as typeof import('../layout');
const { UnappliedEditsProvider } = require('../UnappliedEdits') as typeof import('../UnappliedEdits');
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
/** Step types along the main path; cards are drawn in the order they were added. */
const stepTypes = () => {
  const { nodes, edges } = store.getState();
  return walkMainPath(nodes, edges).steps.map(({ node }) =>
    within(card(node.id)).getByTestId('automation-node-card').getAttribute('data-step-type')
  );
};
const card = (id: string) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!;
const panel = () => screen.queryByTestId('automation-node-config-panel');
const renderCanvas = () =>
  render(
    <UnappliedEditsProvider>
      <AutomationCanvas />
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

  it('turns "Only continue if" into a split when a step is added after No', () => {
    loadLinear([hook]);
    let id = '';
    act(() => {
      id = store.getState().insertStepOnEdge('e0', 'condition', { rules: [], combinator: 'AND' })!;
    });
    const isSplit = () => isSplitCondition(id, store.getState().nodes, store.getState().edges, store.getState().openSplitIds);
    expect(isSplit()).toBe(false);

    const noEdge = store.getState().edges.find((e) => e.source === id && e.sourceHandle === 'false')!;
    act(() => {
      store.getState().insertStepOnEdge(noEdge.id, 'delay', { amount: 1, unit: 'days' });
    });
    expect(isSplit()).toBe(true);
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

it('keeps the measured size of a card that did not have to move', () => {
  loadLinear([delay]);
  const sizes = store.getState().nodes.map((n) => ({ id: n.id, ...DEFAULT_DIMENSIONS[n.type as 'delay'] }));
  const before = store.getState().nodes.map((n) => n.position);
  act(() => store.getState().applyMeasuredLayout(sizes));

  const { nodes } = store.getState();
  expect(nodes.map((n) => n.position)).toEqual(before);
  expect(nodes.every((n) => n.measured?.width && n.measured.height)).toBe(true);
  // The same sizes again change nothing, so measuring cannot loop.
  act(() => store.getState().applyMeasuredLayout(sizes));
  expect(store.getState().nodes).toBe(nodes);
});

describe('AutomationCanvas', () => {
  it('adds a step between two others and moves the focus to its settings', async () => {
    loadLinear([hook]);
    renderCanvas();
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    fireEvent.click(screen.getByTestId('automation-pick-delay'));

    expect(stepTypes()).toEqual(['form.submitted', 'delay', 'webhook']);
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
    await waitFor(() => expect(screen.getByRole('region', { name: 'steps.delay.name' })).toHaveFocus());
  });

  it('picks the first match with Enter and closes with Escape', () => {
    loadLinear();
    renderCanvas();
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    const search = screen.getByRole('searchbox');
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'webhook' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(stepTypes()).toEqual(['form.submitted', 'webhook']);

    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
  });

  it.each(['Enter', ' '])('opens the focused card with "%s" and gives it the focus back on close', (key) => {
    loadLinear([delay]);
    renderCanvas();
    card('wait').focus();
    fireEvent.keyDown(card('wait'), { key });
    expect(panel()).toHaveFocus();

    // As in a browser, where pressing the button gives it the focus.
    const close = screen.getByRole('button', { name: 'builder.panel.close' });
    close.focus();
    fireEvent.click(close);
    expect(panel()).toBeNull();
    expect(card('wait')).toHaveFocus();
  });

  it('leaves Enter alone on the buttons inside a card', () => {
    loadLinear([delay]);
    renderCanvas();
    fireEvent.keyDown(screen.getByRole('button', { name: /^builder\.nodes\.removeStep/ }), { key: 'Enter' });
    expect(panel()).toBeNull();
  });

  it('removes a step from its settings and moves the focus to the start', async () => {
    loadLinear([delay]);
    renderCanvas();
    fireEvent.click(card('wait'));
    const remove = await screen.findByTestId('automation-remove-step');
    remove.focus();
    fireEvent.click(remove);
    expect(stepTypes()).toEqual(['form.submitted']);
    expect(card('trigger')).toHaveFocus();
  });

  it('shows what is unfinished and what the server refused, translated', () => {
    loadLinear([hook, delay]);
    act(() =>
      store.getState().setValidationErrors([
        { nodeId: 'hook', code: 'CONNECTION_REQUIRED', message: 'English' },
        { nodeId: 'wait', code: 'X', message: 'Too long' },
      ])
    );
    renderCanvas();
    expect(within(card('hook')).getByText('builder.nodes.action.setupRequired')).toBeInTheDocument();
    expect(within(card('hook')).getByText('builder.issues.CONNECTION_REQUIRED')).toBeInTheDocument();
    expect(within(card('wait')).getByText('Too long')).toBeInTheDocument();
  });

  it('allows nothing between a schedule and collecting responses', () => {
    loadLinear([{ id: 'digest', type: 'digest', data: {} }], { triggerType: 'schedule' });
    renderCanvas();
    expect(screen.queryByTestId('automation-add-after-trigger')).toBeNull();
    expect(screen.getByTestId('automation-add-after-digest')).toBeInTheDocument();
  });

  it('offers no editing to viewers', () => {
    loadLinear([delay], { isReadOnly: true });
    renderCanvas();
    expect(screen.queryByTestId('automation-add-after-trigger')).toBeNull();
    fireEvent.click(card('wait'));
    expect(panel()).toBeInTheDocument();
    expect(screen.queryByTestId('automation-remove-step')).toBeNull();
  });
});

describe('unapplied edits', () => {
  const openHookAndType = async (value: string) => {
    fireEvent.click(card('hook'));
    fireEvent.pointerDown(await screen.findByLabelText('url'));
    fireEvent.change(screen.getByLabelText('url'), { target: { value } });
  };
  const switchToWait = () => fireEvent.click(card('wait'));

  beforeEach(() => loadLinear([hook, delay]));

  it('switches freely when nothing was typed', async () => {
    renderCanvas();
    fireEvent.click(card('hook'));
    await screen.findByLabelText('url');
    switchToWait();
    expect(store.getState().selectedNodeId).toBe('wait');
  });

  it('keeps the step open until the user decides', async () => {
    renderCanvas();
    await openHookAndType('https://a.example');
    switchToWait();
    expect(store.getState().selectedNodeId).toBe('hook');
    fireEvent.click(screen.getByText('builder.panel.action.keepEditing'));
    expect(screen.getByLabelText('url')).toHaveValue('https://a.example');
  });

  it('applies, then carries on to where the user was going', async () => {
    renderCanvas();
    await openHookAndType('https://a.example');
    switchToWait();
    fireEvent.click(screen.getByText('builder.panel.action.applyButton'));
    await waitFor(() => expect(store.getState().selectedNodeId).toBe('wait'));
    expect((store.getState().nodes.find((n) => n.id === 'hook')!.data as any).config.url).toBe('https://a.example');
  });

  it('discards on request', async () => {
    renderCanvas();
    await openHookAndType('https://a.example');
    fireEvent.click(screen.getByTestId('automation-add-after-trigger'));
    expect(screen.queryByTestId('automation-step-picker')).toBeNull();
    fireEvent.click(screen.getByText('builder.panel.action.discardEdits'));
    expect(screen.getByTestId('automation-step-picker')).toBeInTheDocument();
    expect((store.getState().nodes.find((n) => n.id === 'hook')!.data as any).config).toEqual({});
  });
});
