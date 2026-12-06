import { act, fireEvent, render, screen } from '@testing-library/react';
import { PresenterMode } from '../PresenterMode';
import { makeScope } from '../__fixtures__/scopeFixture';

jest.mock('../../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string, o?: any) => (o?.values ? `${key} ${JSON.stringify(o.values)}` : key), locale: 'en' }),
}));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const SelectItem = ({ children }: any) => React.createElement(React.Fragment, null, children);
  const collect = (node: any, out: any[]) => {
    React.Children.forEach(node, (child: any) => {
      if (!child || !child.type) return;
      if (child.type === SelectItem) out.push(child);
      else if (child.props?.children) collect(child.props.children, out);
    });
    return out;
  };
  return {
    Button: ({ children, ...props }: any) => React.createElement('button', props, children),
    // A native <select> stands in for the Radix one (its popover needs layout APIs jsdom lacks)
    Select: ({ value, onValueChange, children }: any) =>
      React.createElement(
        'select',
        { value, onChange: (e: any) => onValueChange(e.target.value) },
        collect(children, []).map((i: any) => React.createElement('option', { key: i.props.value, value: i.props.value }, i.props.children))
      ),
    SelectItem,
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: any) => React.createElement(React.Fragment, null, children),
  };
});
jest.mock('../WidgetBodies', () => ({ FieldWidgetBody: () => null }));

const fields: any[] = [
  { fieldId: 'a', fieldType: 'select_field', fieldLabel: 'Colour', totalResponses: 3, responseRate: 60, selectionAnalytics: { options: [{ option: 'Red', count: 2, percentage: 66 }, { option: 'Blue', count: 1, percentage: 33 }] } },
  { fieldId: 'b', fieldType: 'select_field', fieldLabel: 'Size', totalResponses: 2, responseRate: 40, selectionAnalytics: { options: [{ option: 'S', count: 2, percentage: 100 }] } },
  { fieldId: 'c', fieldType: 'select_field', fieldLabel: 'Shape', totalResponses: 1, responseRate: 20, selectionAnalytics: { options: [{ option: 'Round', count: 1, percentage: 100 }] } },
];
const makeData = (over: any = {}): any => ({
  allFields: fields,
  totalResponses: 5,
  overallResponses: 5,
  updating: false,
  scope: makeScope(),
  live: { enabled: true, setEnabled: jest.fn(), status: 'live', pendingNew: 0, flush: jest.fn(), setHold: jest.fn() },
  ...over,
});

const setReducedMotion = (reduce: boolean) => {
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
};

const position = () => screen.getByTestId('presenter-position').textContent;

beforeEach(() => {
  jest.useFakeTimers();
  setReducedMotion(false);
  (document.documentElement as any).requestFullscreen = undefined;
});
afterEach(() => jest.useRealTimers());

describe('PresenterMode', () => {
  it('shows a single question without rotation controls and exits on Escape', () => {
    const onExit = jest.fn();
    render(<PresenterMode data={makeData()} fieldIds={['a']} onExit={onExit} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Colour')).toBeTruthy();
    expect(screen.queryByTestId('presenter-position')).toBeNull();
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(screen.getByText('Colour')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('rotates through the selected questions on the chosen interval and wraps around', () => {
    render(<PresenterMode data={makeData()} fieldIds={['a', 'b', 'c']} initialInterval={5} onExit={jest.fn()} />);
    expect(position()).toContain('"current":1');
    act(() => { jest.advanceTimersByTime(5000); });
    expect(position()).toContain('"current":2');
    act(() => { jest.advanceTimersByTime(5000); });
    act(() => { jest.advanceTimersByTime(5000); });
    expect(position()).toContain('"current":1');
  });

  it('changes the interval from the selector', () => {
    render(<PresenterMode data={makeData()} fieldIds={['a', 'b']} initialInterval={5} onExit={jest.fn()} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '20' } });
    act(() => { jest.advanceTimersByTime(19_000); });
    expect(position()).toContain('"current":1');
    act(() => { jest.advanceTimersByTime(1_000); });
    expect(position()).toContain('"current":2');
  });

  it('arrow keys navigate (and wrap) and restart the countdown', () => {
    render(<PresenterMode data={makeData()} fieldIds={['a', 'b', 'c']} initialInterval={10} onExit={jest.fn()} />);
    act(() => { jest.advanceTimersByTime(8000); });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(position()).toContain('"current":2');
    act(() => { jest.advanceTimersByTime(8000); }); // would have rotated without the restart
    expect(position()).toContain('"current":2');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(position()).toContain('"current":3');
  });

  it('Space pauses and resumes rotation', () => {
    render(<PresenterMode data={makeData()} fieldIds={['a', 'b']} initialInterval={5} onExit={jest.fn()} />);
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    act(() => { jest.advanceTimersByTime(30_000); });
    expect(position()).toContain('"current":1');
    expect(screen.getByLabelText('present.resumeRotation')).toBeTruthy();
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    act(() => { jest.advanceTimersByTime(5000); });
    expect(position()).toContain('"current":2');
  });

  it('starts with rotation paused when the user prefers reduced motion', () => {
    setReducedMotion(true);
    render(<PresenterMode data={makeData()} fieldIds={['a', 'b']} initialInterval={5} onExit={jest.fn()} />);
    act(() => { jest.advanceTimersByTime(30_000); });
    expect(position()).toContain('"current":1');
    fireEvent.click(screen.getByLabelText('present.resumeRotation'));
    act(() => { jest.advanceTimersByTime(5000); });
    expect(position()).toContain('"current":2');
  });

  it('follows live data: the big number updates when the data changes', () => {
    const { rerender } = render(<PresenterMode data={makeData()} fieldIds={['a']} onExit={jest.fn()} />);
    expect(screen.getByTestId('presenter-count').textContent).toBe('3');
    const updated = fields.map((f) => (f.fieldId === 'a' ? { ...f, totalResponses: 4 } : f));
    rerender(<PresenterMode data={makeData({ allFields: updated })} fieldIds={['a']} onExit={jest.fn()} />);
    act(() => { jest.advanceTimersByTime(1000); }); // the number eases to its new value
    expect(screen.getByTestId('presenter-count').textContent).toBe('4');
  });

  it('requests fullscreen when available and exits when the browser leaves fullscreen', async () => {
    const requestFullscreen = jest.fn().mockResolvedValue(undefined);
    const exitFullscreen = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    document.exitFullscreen = exitFullscreen;
    const onExit = jest.fn();
    render(<PresenterMode data={makeData()} fieldIds={['a']} onExit={onExit} />);
    expect(requestFullscreen).toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(onExit).toHaveBeenCalledTimes(1);
    delete (HTMLElement.prototype as any).requestFullscreen;
  });

  it('degrades to the plain overlay when fullscreen is refused', async () => {
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: jest.fn().mockRejectedValue(new Error('denied')) });
    const onExit = jest.fn();
    render(<PresenterMode data={makeData()} fieldIds={['a']} onExit={onExit} />);
    await act(async () => { await Promise.resolve(); });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    delete (HTMLElement.prototype as any).requestFullscreen;
  });
});

describe('PresenterMode cross-filters', () => {
  it('shows the active chips (removable) and lets bars toggle filters', () => {
    const scope = makeScope({ filters: [{ fieldId: 'a', value: 'Red' }], isSelected: (f: string, v: string) => f === 'a' && v === 'Red' });
    render(<PresenterMode data={makeData({ scope })} fieldIds={['a']} onExit={jest.fn()} />);
    fireEvent.click(screen.getByTestId('insights-filter-chip'));
    expect(scope.removeFilter).toHaveBeenCalledWith('a', 'Red');
    const options = screen.getAllByTestId('insight-filter-option');
    expect(options[0].getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(options[1]);
    expect(scope.toggleFilter).toHaveBeenCalledWith('a', 'Blue');
  });
});

