import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InsightsDashboard } from '../InsightsDashboard';
import { buildDefaultLayout } from '../layoutModel';
import { makeScope } from '../__fixtures__/scopeFixture';

const mockSave = jest.fn();
const mockToastError = jest.fn();
const mockToastSuccess = jest.fn();
let mockHook: any;

jest.mock('../../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string, o?: any) => (o?.values ? `${key} ${JSON.stringify(o.values)}` : key), locale: 'en' }),
}));
jest.mock('../../../../../hooks/useInsightsLayout', () => ({ useInsightsLayout: () => mockHook }));
jest.mock('react-grid-layout', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ children }: any) => React.createElement('div', { 'data-testid': 'rgl' }, children),
    useContainerWidth: () => ({ width: 1200, containerRef: { current: null }, mounted: true }),
    verticalCompactor: {},
  };
});
jest.mock('react-grid-layout/css/styles.css', () => ({}), { virtual: true });
jest.mock('../WidgetBodies', () => {
  const React = jest.requireActual('react');
  const body = (n: string) => () => React.createElement('div', null, n);
  return { FieldWidgetBody: body('field-body'), StatWidgetBody: body('stat-body'), CompletionWidgetBody: body('completion-body'), ViewsWidgetBody: body('views-body') };
});
jest.mock('../../../TimeRangeSelector', () => ({
  TimeRangeSelector: ({ onAllTime, onChange }: any) => {
    const React = jest.requireActual('react');
    return React.createElement('div', { 'data-testid': 'range-selector' }, React.createElement('button', { onClick: () => onChange('7d') }, 'pick-7d'), React.createElement('button', { onClick: onAllTime }, 'pick-all'));
  },
}));
jest.mock('../../registry', () => ({ getAnalyticsIcon: () => () => null }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return {
    Button: ({ children, ...p }: any) => React.createElement('button', { type: 'button', ...p, size: undefined, variant: undefined }, children),
    Switch: ({ checked, onCheckedChange, disabled, ...p }: any) => React.createElement('input', { type: 'checkbox', role: 'switch', checked, disabled, onChange: (e: any) => onCheckedChange(e.target.checked), 'aria-label': p['aria-label'], 'data-testid': p['data-testid'] }),
    Input: React.forwardRef((p: any, ref: any) => React.createElement('input', { ref, ...p })),
    DropdownMenu: pass, DropdownMenuTrigger: () => null, DropdownMenuContent: pass, DropdownMenuLabel: pass,
    DropdownMenuSeparator: () => null, DropdownMenuRadioGroup: ({ children, onValueChange }: any) => React.createElement('div', { 'data-testid': 'size-group', onClick: (e: any) => e.target.dataset.v && onValueChange(e.target.dataset.v) }, children),
    Dialog: ({ open, children }: any) => (open ? React.createElement('div', { role: 'dialog' }, children) : null),
    DialogContent: pass, DialogHeader: pass, DialogFooter: pass, DialogTitle: pass, DialogDescription: pass,
    Checkbox: ({ checked, onCheckedChange, id }: any) => React.createElement('input', { type: 'checkbox', id, checked, onChange: onCheckedChange }),
    DropdownMenuItem: ({ children, onSelect }: any) => React.createElement('button', { type: 'button', onClick: onSelect }, children),
    DropdownMenuRadioItem: ({ children, value }: any) => React.createElement('button', { type: 'button', 'data-v': value }, children),
    toastSuccess: (...a: any[]) => mockToastSuccess(...a),
    toastError: (...a: any[]) => mockToastError(...a),
  };
});

const fields = [
  { fieldId: 'a', fieldType: 'select_field', fieldLabel: 'Colour', totalResponses: 3, responseRate: 60 },
  { fieldId: 'b', fieldType: 'number_field', fieldLabel: 'Age', totalResponses: 2, responseRate: 40 },
] as any[];
const mockLive = { enabled: true, setEnabled: jest.fn(), status: 'live', pendingNew: 0, flush: jest.fn(), setHold: jest.fn() };
jest.mock('../PresenterMode', () => ({
  PresenterMode: ({ fieldIds, onExit }: any) => {
    const React = jest.requireActual('react');
    return React.createElement('div', { 'data-testid': 'presenter-mock', 'data-ids': fieldIds.join(',') }, React.createElement('button', { onClick: onExit }, 'exit-presenter'));
  },
}));
const data: any = {
  live: mockLive,
  allFields: fields, totalResponses: 5, overallResponses: 5, updating: false, previous: null, scope: makeScope(),
  traffic: { loading: false, timeRange: '30d', viewsOverTime: [], submissionsOverTime: [], totalViews: 10, totalSubmissions: 5 },
};

const setup = (canEdit = true, hook: Partial<typeof mockHook> = {}, dataOverride: Record<string, unknown> = {}) => {
  mockHook = { savedLayout: null, initialLoading: false, error: undefined, saveLayout: mockSave, saving: false, ...hook };
  const onOpenField = jest.fn();
  render(<InsightsDashboard formId="f1" data={{ ...data, ...dataOverride }} canEdit={canEdit} onOpenField={onOpenField} />);
  return { onOpenField };
};

beforeEach(() => jest.clearAllMocks());

describe('InsightsDashboard', () => {
  it('renders the default layout when nothing is saved and opens a question on click', () => {
    const { onOpenField } = setup();
    expect(screen.getAllByTestId('field-analytics-card')).toHaveLength(2);
    expect(screen.getByText('stat-body')).toBeTruthy();
    fireEvent.click(screen.getAllByTestId('field-analytics-card')[0]);
    expect(onOpenField).toHaveBeenCalledWith('a');
  });

  it('falls back to the default layout when the query failed', () => {
    setup(true, { error: new Error('boom') });
    expect(screen.getAllByTestId('field-analytics-card')).toHaveLength(2);
    expect(screen.getByText('toolbar.layoutLoadError')).toBeTruthy();
  });

  it('only shows Edit layout to users who can edit', () => {
    setup(false);
    expect(screen.queryByText('toolbar.editLayout')).toBeNull();
  });

  it('disables Edit layout until the questions have loaded (would overwrite the saved layout)', () => {
    setup(true, {}, { allFieldsLoading: true });
    expect((screen.getByText('toolbar.editLayout').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables Edit layout when the form has no questions yet', () => {
    setup(true, {}, { allFields: [] });
    expect((screen.getByText('toolbar.editLayout').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('enables Edit layout once questions are loaded', () => {
    setup(true);
    expect((screen.getByText('toolbar.editLayout').closest('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('drops widgets of deleted questions and appends new ones from a saved layout', () => {
    const saved = buildDefaultLayout([fields[0], { fieldId: 'gone', fieldType: 'select_field' }]);
    setup(true, { savedLayout: saved });
    const labels = screen.getAllByTestId('field-analytics-card').map((e) => e.getAttribute('data-field-label'));
    expect(labels.sort()).toEqual(['Age', 'Colour']);
  });

  it('keyboard moves a widget and announces it; save sends the draft', async () => {
    mockSave.mockResolvedValue({});
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    const handles = screen.getAllByLabelText(/handle\.label/);
    fireEvent.keyDown(handles[0], { key: 'ArrowRight' });
    expect(screen.getByTestId('insights-announcer').textContent).toContain('announce.moved');
    expect(screen.getByText('toolbar.unsaved')).toBeTruthy();
    fireEvent.click(screen.getByText('toolbar.save'));
    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
    const sent = mockSave.mock.calls[0][0];
    expect(sent.version).toBe(1);
    expect(sent.widgets.find((w: any) => w.id === 'stat').x).toBe(1);
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled());
  });

  it('shift+arrow resizes', () => {
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    fireEvent.keyDown(screen.getAllByLabelText(/handle\.label/)[0], { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByTestId('insights-announcer').textContent).toContain('announce.resized');
  });

  it('keeps the draft and shows an error toast when saving fails', async () => {
    mockSave.mockRejectedValue(new Error('no backend'));
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    fireEvent.keyDown(screen.getAllByLabelText(/handle\.label/)[0], { key: 'ArrowDown' });
    fireEvent.click(screen.getByText('toolbar.save'));
    await waitFor(() => expect(mockToastError).toHaveBeenCalled());
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(screen.getByText('toolbar.cancel')).toBeTruthy();
  });

  it('hiding a widget removes it in view mode only after saving, and Cancel discards', () => {
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    fireEvent.click(screen.getAllByText('menu.hide')[0]);
    expect(screen.getByText('toolbar.unsaved')).toBeTruthy();
    fireEvent.click(screen.getByText('toolbar.cancel'));
    expect(screen.queryByText('toolbar.unsaved')).toBeNull();
    expect(screen.getAllByTestId('insight-widget').length + screen.getAllByTestId('field-analytics-card').length).toBe(5);
  });

  it('reset restores the default layout', () => {
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    fireEvent.keyDown(screen.getAllByLabelText(/handle\.label/)[0], { key: 'ArrowRight' });
    fireEvent.click(screen.getByText('toolbar.reset'));
    expect(screen.queryByText('toolbar.unsaved')).toBeNull();
  });

  it('announces the real dimensions after choosing a size from the menu', () => {
    setup();
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    fireEvent.click(screen.getAllByText('menu.sizes.full')[0]);
    const text = screen.getByTestId('insights-announcer').textContent ?? '';
    expect(text).toContain('announce.resized');
    const values = JSON.parse(text.slice(text.indexOf('{')));
    expect(values.w).toBe(12);
    expect(values.h).toBeGreaterThan(0);
    expect(values.size).toBe('menu.sizes.full');
  });

  describe('search and type filters', () => {
    it('narrows the visible widgets without touching the layout, and can be cleared', () => {
      setup();
      fireEvent.change(screen.getByLabelText('list.searchLabel'), { target: { value: 'colo' } });
      const cards = screen.getAllByTestId('field-analytics-card');
      expect(cards.map((c) => c.getAttribute('data-field-label'))).toEqual(['Colour']);
      expect(screen.queryByText('stat-body')).toBeNull();
      fireEvent.change(screen.getByLabelText('list.searchLabel'), { target: { value: 'zzz' } });
      expect(screen.getByText('list.noMatchesTitle')).toBeTruthy();
      fireEvent.click(screen.getByText('list.clearFilters'));
      expect(screen.getAllByTestId('field-analytics-card')).toHaveLength(2);
      expect(screen.getByText('stat-body')).toBeTruthy();
    });

    it('filters by type chip and hides the filter bar while editing', () => {
      setup();
      const chips = screen.getByRole('group', { name: 'list.filterLabel' });
      fireEvent.click(chips.querySelectorAll('button')[2]);
      expect(screen.getAllByTestId('field-analytics-card')).toHaveLength(1);
      fireEvent.click(screen.getByText('toolbar.editLayout'));
      expect(screen.queryByLabelText('list.searchLabel')).toBeNull();
      // editing shows the full layout regardless of the filter
      expect(screen.getAllByTestId('field-analytics-card')).toHaveLength(2);
    });
  });

  describe('presenter entry points', () => {
    it('starts from the toolbar with all questions, and from a widget with one', () => {
      setup();
      fireEvent.click(screen.getByText('present.button'));
      fireEvent.click(screen.getByText('present.start'));
      expect(screen.getByTestId('presenter-mock').getAttribute('data-ids')).toBe('a,b');
      fireEvent.click(screen.getByText('exit-presenter'));
      expect(screen.queryByTestId('presenter-mock')).toBeNull();
      fireEvent.click(screen.getByLabelText('present.widgetActionLabel {"title":"Age"}'));
      expect(screen.getByTestId('presenter-mock').getAttribute('data-ids')).toBe('b');
    });
  });

  describe('live', () => {
    it('shows the +N chip and flushes on click; holds updates while editing or scrolled away', () => {
      mockLive.pendingNew = 3;
      setup();
      fireEvent.click(screen.getByTestId('live-new-chip'));
      expect(mockLive.flush).toHaveBeenCalled();
      fireEvent.click(screen.getByText('toolbar.editLayout'));
      expect(mockLive.setHold).toHaveBeenLastCalledWith(true);
      mockLive.pendingNew = 0;
    });
  });
});

describe('InsightsDashboard scope controls', () => {
  const withScope = (over: any) => {
    mockHook = { savedLayout: null, initialLoading: false, error: undefined, saveLayout: mockSave, saving: false };
    const scope = makeScope(over);
    render(<InsightsDashboard formId="f1" data={{ ...data, scope }} canEdit onOpenField={jest.fn()} />);
    return scope;
  };

  it('shows the active filter chips above the board with the matching count, and a traffic note', () => {
    withScope({ filters: [{ fieldId: 'a', value: 'Red' }] });
    expect(screen.getAllByTestId('insights-filter-chip')).toHaveLength(1);
    expect(screen.getByTestId('insights-filter-summary')).toBeTruthy();
    expect(screen.getByText('filters.trafficNote')).toBeTruthy();
  });

  it('shows no chips bar when nothing is filtered', () => {
    withScope({});
    expect(screen.queryByTestId('insights-active-filters')).toBeNull();
  });

  it('changes the range and toggles compare through the scope', () => {
    const scope = withScope({ range: { preset: '7d' }, canCompare: true });
    fireEvent.click(screen.getByText('pick-all'));
    expect(scope.setRange).toHaveBeenCalledWith('all');
    fireEvent.click(screen.getByText('pick-7d'));
    expect(scope.setRange).toHaveBeenCalledWith('7d', undefined);
    fireEvent.click(screen.getByTestId('insights-compare-toggle'));
    expect(scope.setCompare).toHaveBeenCalledWith(true);
  });

  it('disables compare for all time', () => {
    withScope({ canCompare: false });
    expect((screen.getByTestId('insights-compare-toggle') as HTMLInputElement).disabled).toBe(true);
  });

  it('hides the range bar and chips while editing the layout', () => {
    withScope({ filters: [{ fieldId: 'a', value: 'Red' }] });
    fireEvent.click(screen.getByText('toolbar.editLayout'));
    expect(screen.queryByTestId('insights-range-bar')).toBeNull();
    expect(screen.queryByTestId('insights-active-filters')).toBeNull();
  });
});

