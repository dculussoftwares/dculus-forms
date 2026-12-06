import { fireEvent, render, screen } from '@testing-library/react';
import { FieldWidgetBody } from '../WidgetBodies';
import { ActiveFilterChips } from '../ActiveFilterChips';
import { DeltaBadge } from '../DeltaBadge';
import { HorizontalBars } from '../../shared/HorizontalBars';
import { makeScope } from '../__fixtures__/scopeFixture';

jest.mock('../../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string, o?: any) => (o?.values ? `${key} ${JSON.stringify(o.values)}` : key), locale: 'en' }),
}));
jest.mock('../../../ViewsOverTimeChart', () => ({ ViewsOverTimeChart: () => null }));
jest.mock('recharts', () => ({}));
jest.mock('../../MiniChartComponents', () => ({ MiniPreviewChart: () => <div data-testid="mini-preview" />, MiniPieChart: () => null }));

const radio: any = {
  fieldId: 'q3',
  fieldType: 'radio_field',
  fieldLabel: 'Question 3',
  totalResponses: 6,
  responseRate: 100,
  selectionAnalytics: {
    options: [
      { option: 'Option A', count: 4, percentage: 66.6 },
      { option: 'Option B', count: 2, percentage: 33.3 },
      { option: 'Other (removed options)', count: 1, percentage: 10 },
    ],
  },
};
const yesNo: any = {
  fieldId: 'q4',
  fieldType: 'yes_no_field',
  fieldLabel: 'Happy?',
  totalResponses: 3,
  responseRate: 100,
  selectionAnalytics: { options: [{ option: 'Ja', count: 2, percentage: 66, value: 'yes' }, { option: 'Nein', count: 1, percentage: 33, value: 'no' }] },
};
const text: any = { fieldId: 'q5', fieldType: 'text_input_field', fieldLabel: 'Name', totalResponses: 2, responseRate: 50 };

describe('cross-filter bars', () => {
  it('renders option bars as toggle buttons and toggles on click without opening the card', () => {
    const scope = makeScope();
    const onCard = jest.fn();
    render(
      <div onClick={onCard}>
        <FieldWidgetBody field={radio} size="M" totalResponses={6} scope={scope as any} />
      </div>
    );
    const buttons = screen.getAllByTestId('insight-filter-option');
    // the "removed options" bucket is not a real answer: it stays plain
    expect(buttons).toHaveLength(2);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(buttons[1]);
    expect(scope.toggleFilter).toHaveBeenCalledWith('q3', 'Option B');
    expect(onCard).not.toHaveBeenCalled();
  });

  it('reflects the selected state with aria-pressed', () => {
    const scope = makeScope({ isSelected: (f: string, v: string) => f === 'q3' && v === 'Option A' });
    render(<FieldWidgetBody field={radio} size="M" totalResponses={6} scope={scope as any} />);
    const [a, b] = screen.getAllByTestId('insight-filter-option');
    expect(a.getAttribute('aria-pressed')).toBe('true');
    expect(b.getAttribute('aria-pressed')).toBe('false');
  });

  it('filters yes/no by the stored key, not the custom label', () => {
    const scope = makeScope();
    render(<FieldWidgetBody field={yesNo} size="L" totalResponses={3} scope={scope as any} />);
    fireEvent.click(screen.getAllByTestId('insight-filter-option')[1]);
    expect(scope.toggleFilter).toHaveBeenCalledWith('q4', 'no');
  });

  it('keeps non-choice questions and edit mode (no scope) non-interactive', () => {
    const { rerender } = render(<FieldWidgetBody field={text} size="M" totalResponses={6} scope={makeScope() as any} />);
    expect(screen.queryAllByTestId('insight-filter-option')).toHaveLength(0);
    rerender(<FieldWidgetBody field={radio} size="M" totalResponses={6} />);
    expect(screen.queryAllByTestId('insight-filter-option')).toHaveLength(0);
  });

  it('does not make a donut or table interactive', () => {
    render(<FieldWidgetBody field={radio} size="M" chartType="donut" totalResponses={6} scope={makeScope() as any} />);
    expect(screen.queryAllByTestId('insight-filter-option')).toHaveLength(0);
  });
});

describe('HorizontalBars interaction', () => {
  it('is keyboard operable (buttons) and dims unselected rows once one is selected', () => {
    const onSelect = jest.fn();
    render(
      <HorizontalBars
        ariaLabel="q"
        items={[{ label: 'A', value: 2 }, { label: 'B', value: 1 }]}
        onSelect={onSelect}
        isSelected={(_, i) => i === 0}
      />
    );
    const [a, b] = screen.getAllByRole('button');
    expect(a.getAttribute('aria-pressed')).toBe('true');
    expect(b.className).toContain('opacity-60');
    fireEvent.click(b);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ label: 'B' }), 1);
  });

  it('renders no buttons without onSelect', () => {
    render(<HorizontalBars ariaLabel="q" items={[{ label: 'A', value: 2 }]} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('ActiveFilterChips', () => {
  const fields = [radio, yesNo];

  it('renders nothing without filters', () => {
    const { container } = render(<ActiveFilterChips scope={makeScope() as any} fields={fields} matching={6} total={6} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows "question = answer" chips, uses the label for custom yes/no, removes one, clears all', () => {
    const scope = makeScope({ filters: [{ fieldId: 'q3', value: 'Option B' }, { fieldId: 'q4', value: 'no' }] });
    render(<ActiveFilterChips scope={scope as any} fields={fields} matching={2} total={6} />);
    const chips = screen.getAllByTestId('insights-filter-chip');
    expect(chips[0].textContent).toContain('"question":"Question 3","answer":"Option B"');
    expect(chips[1].textContent).toContain('"answer":"Nein"');
    fireEvent.click(chips[0]);
    expect(scope.removeFilter).toHaveBeenCalledWith('q3', 'Option B');
    fireEvent.click(screen.getByText('filters.clearAll'));
    expect(scope.clearFilters).toHaveBeenCalled();
    expect(screen.getByTestId('insights-filter-summary').textContent).toContain('"matching":2,"total":6');
  });

  it('falls back to the raw value for a question or answer that no longer exists', () => {
    const scope = makeScope({ filters: [{ fieldId: 'gone', value: 'x' }] });
    render(<ActiveFilterChips scope={scope as any} fields={fields} matching={0} total={6} />);
    expect(screen.getByTestId('insights-filter-chip').textContent).toContain('"answer":"x"');
  });
});

describe('DeltaBadge', () => {
  it('shows an arrow with a percentage and a full sentence for screen readers', () => {
    render(<DeltaBadge current={15} previous={10} />);
    const badge = screen.getByTestId('delta-badge');
    expect(badge.getAttribute('data-delta')).toBe('up');
    expect(badge.querySelector('[aria-hidden="true"]')!.textContent).toBe('▲ +50%');
    expect(badge.querySelector('.sr-only')!.textContent).toContain('compare.up');
  });
  it('shows a down arrow and flat state', () => {
    const { rerender } = render(<DeltaBadge current={5} previous={10} />);
    expect(screen.getByTestId('delta-badge').querySelector('[aria-hidden="true"]')!.textContent).toBe('▼ −50%');
    rerender(<DeltaBadge current={10} previous={10} />);
    expect(screen.getByTestId('delta-badge').getAttribute('data-delta')).toBe('flat');
  });
  it('renders nothing while the previous value is unknown or both periods are empty', () => {
    const { container, rerender } = render(<DeltaBadge current={5} previous={null} />);
    expect(container.firstChild).toBeNull();
    rerender(<DeltaBadge current={0} previous={0} />);
    expect(container.firstChild).toBeNull();
  });
  it('says "new" when the previous period was empty', () => {
    render(<DeltaBadge current={3} previous={0} />);
    expect(screen.getByTestId('delta-badge').getAttribute('data-delta')).toBe('new');
  });
});
