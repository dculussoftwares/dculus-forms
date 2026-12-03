import { render, screen } from '@testing-library/react';
import { MatrixFieldAnalytics } from '../MatrixFieldAnalytics';

jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough = ({ children }: any) => React.createElement('div', null, children);
  return { Card: passthrough, CardContent: passthrough, CardHeader: passthrough, CardTitle: passthrough };
});

jest.mock('../BaseChartComponents', () => {
  const React = jest.requireActual('react');
  return {
    CHART_COLORS: { primary: ['#111', '#222'] },
    FieldAnalyticsLoader: () => React.createElement('div'),
    FieldAnalyticsEmpty: () => React.createElement('div', { 'data-testid': 'empty' }),
    StatCard: ({ title, value }: any) =>
      React.createElement('div', { 'data-testid': `stat-${title}` }, String(value)),
  };
});

const row = (rowId: string, answered: number) => ({
  rowId,
  label: rowId,
  answered,
  average: null,
  distribution: [{ columnId: 'c1', label: 'Good', count: answered, percentage: 100 }],
});

const data = { columns: [{ id: 'c1', label: 'Good' }], rows: [row('r1', 4), row('r2', 3)] };

describe('MatrixFieldAnalytics', () => {
  it('shows the server count of responses that answered any row, not the busiest row', () => {
    render(<MatrixFieldAnalytics data={data} fieldLabel="Rate" totalResponses={10} answeredResponses={6} />);
    expect(screen.getByTestId('stat-stats.responses').textContent).toBe('6');
    expect(screen.getByTestId('stat-stats.answers').textContent).toBe('7');
  });
});
