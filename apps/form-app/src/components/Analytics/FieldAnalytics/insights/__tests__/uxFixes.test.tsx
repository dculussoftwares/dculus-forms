import { fireEvent, render, screen } from '@testing-library/react';
import { InsightWidgetFrame } from '../InsightWidget';
import { stackedHeightClass, stackedSizeClass } from '../InsightsGrid';
import { ViewsWidgetBody, StatWidgetBody } from '../WidgetBodies';
import { buildDefaultLayout } from '../layoutModel';
import { HorizontalBars } from '../../shared/HorizontalBars';
import { MiniPreviewChart } from '../../MiniChartComponents';

jest.mock('../../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string, o?: any) => (o?.values ? `${key} ${JSON.stringify(o.values)}` : key), locale: 'en' }),
}));
jest.mock('../../../ViewsOverTimeChart', () => ({ ViewsOverTimeChart: () => <div data-testid="views-chart" /> }));
jest.mock('react-grid-layout', () => ({ __esModule: true, default: () => null, useContainerWidth: () => ({}), verticalCompactor: {} }));
jest.mock('react-grid-layout/css/styles.css', () => ({}), { virtual: true });

describe('HorizontalBars sizing', () => {
  it('sizes each bar by the percentage it prints, not by count / max', () => {
    render(<HorizontalBars ariaLabel="q" items={[{ label: 'A', value: 3, percentage: 50 }, { label: 'B', value: 3, percentage: 50 }]} />);
    const fills = document.querySelectorAll<HTMLElement>('[aria-hidden="true"] > div');
    expect(fills[0].style.width).toBe('50%');
    expect(fills[1].style.width).toBe('50%');
  });
  it('uses valueText for the count part', () => {
    render(<HorizontalBars ariaLabel="q" items={[{ label: 'Row', value: 3, percentage: 100, valueText: '3 of 3' }]} />);
    expect(screen.getByText(/3 of 3/).textContent).toContain('100%');
  });
});

describe('matrix preview reads in respondents', () => {
  it('shows "3 of 3 · 100%" per row, not a share of all answers', () => {
    const field: any = {
      fieldId: 'm', fieldType: 'matrix_field', fieldLabel: 'M', totalResponses: 3, responseRate: 100,
      matrixAnalytics: { rows: [{ rowId: 'r1', label: 'Quality', answered: 3 }, { rowId: 'r2', label: 'Speed', answered: 3 }] },
    };
    render(<MiniPreviewChart field={field} />);
    const bars = document.querySelectorAll<HTMLElement>('[aria-hidden="true"] > div');
    expect(bars[0].style.width).toBe('100%');
    expect(bars[1].style.width).toBe('100%');
    expect(screen.getAllByText(/shared\.countOfTotal/)).toHaveLength(2);
    expect(screen.getAllByText(/100%/).length).toBe(2);
  });
});

describe('InsightWidgetFrame accessibility', () => {
  const widget: any = { id: 'field:a', kind: 'field', fieldId: 'a', x: 0, y: 0, w: 6, h: 4 };
  const actions: any = { onRename: jest.fn(), onToggleHidden: jest.fn(), onSize: jest.fn(), onChartType: jest.fn(), onNudge: jest.fn() };
  const renderFrame = (onOpen = jest.fn(), onPresent = jest.fn()) => {
    render(
      <InsightWidgetFrame widget={widget} title="Q" sizeClass="M" editing={false} draggable chartTypes={[]} actions={actions} onOpen={onOpen} openLabel="Open Q" onPresent={onPresent} testId="card">
        <button type="button">inner bar</button>
      </InsightWidgetFrame>
    );
    return { onOpen, onPresent };
  };

  it('is not a role=button container; the title is the real button', () => {
    const { onOpen } = renderFrame();
    expect(screen.getByTestId('card').getAttribute('role')).toBe('group');
    expect(screen.getByTestId('card').querySelector('[role="button"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Q' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('still opens on a plain click of the card, but not from inner controls', () => {
    const { onOpen, onPresent } = renderFrame();
    fireEvent.click(screen.getByTestId('card'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('inner bar'));
    fireEvent.click(screen.getByRole('button', { name: /present.widgetActionLabel/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPresent).toHaveBeenCalledTimes(1);
  });
});

describe('stacked (mobile) layout', () => {
  const w = (kind: any, ww = 6, h = 4): any => ({ id: kind, kind, x: 0, y: 0, w: ww, h });
  it('uses auto height for stat widgets and fixed heights for charts', () => {
    expect(stackedHeightClass(w('stat', 3, 2))).toBe('');
    expect(stackedHeightClass(w('completionRate', 3, 3))).toBe('');
    expect(stackedHeightClass(w('viewsOverTime'))).toBe('h-56');
    expect(stackedHeightClass(w('field'))).toBe('h-72');
    expect(stackedHeightClass(w('field', 3, 3))).toBe('');
  });
  it('summary widgets use the S body', () => {
    expect(stackedSizeClass(w('stat', 12, 6))).toBe('S');
    expect(stackedSizeClass(w('completionRate', 12, 6))).toBe('S');
    expect(stackedSizeClass(w('viewsOverTime'))).toBe('M');
  });
});

describe('default layout', () => {
  it('stacks two 3-row summary widgets beside a 6-row views chart (the chart needs ~6 rows to show its axis and legend)', () => {
    const l = buildDefaultLayout([]);
    expect(l.widgets.find((x) => x.id === 'stat')!.h).toBe(3);
    expect(l.widgets.find((x) => x.id === 'completionRate')!.h).toBe(3);
    expect(l.widgets.find((x) => x.id === 'viewsOverTime')!.h).toBe(6);
  });
});

describe('summary copy and sparse views', () => {
  const base: any = {
    allFields: [{ fieldId: 'a', responseRate: 100, totalResponses: 3 }],
    totalResponses: 3,
    previous: null,
    traffic: { viewsOverTime: [{ date: '2026-12-06', views: 3 }], submissionsOverTime: [], totalViews: 3, totalSubmissions: 3, loading: false, timeRange: '30d' },
  };
  it('says "1 of 1 question answered" with the singular key', () => {
    render(<StatWidgetBody data={base} size="S" />);
    expect(screen.getByText(/stat\.answeredOne/).textContent).toContain('"count":1');
    expect(screen.getByText(/stat\.answeredOne/).textContent).toContain('"total":1');
  });
  it('uses the plural key for several questions', () => {
    const data = { ...base, allFields: [base.allFields[0], { fieldId: 'b', responseRate: 0, totalResponses: 0 }] };
    render(<StatWidgetBody data={data} size="S" />);
    expect(screen.getByText(/stat\.answered /).textContent).toContain('"total":2');
  });
  it('shows the total and a message instead of a lone dot with fewer than 3 points', () => {
    render(<ViewsWidgetBody data={base} size="M" />);
    expect(screen.getByTestId('views-not-enough-data').textContent).toContain('views.notEnoughData');
    expect(screen.getByTestId('views-not-enough-data').textContent).toContain('3');
  });
});
