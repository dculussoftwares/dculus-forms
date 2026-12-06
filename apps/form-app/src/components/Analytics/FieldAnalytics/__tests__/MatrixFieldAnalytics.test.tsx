import { render, screen, fireEvent } from '@testing-library/react';
import { MatrixFieldAnalytics } from '../MatrixFieldAnalytics';

jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough = ({ children }: any) => React.createElement('div', null, children);
  return { Card: passthrough, CardContent: passthrough, CardHeader: passthrough, CardTitle: passthrough };
});

jest.mock('../BaseChartComponents', () => {
  const React = jest.requireActual('react');
  return {
    FieldAnalyticsLoader: () => React.createElement('div'),
    FieldAnalyticsEmpty: () => React.createElement('div', { 'data-testid': 'empty' }),
  };
});

const cols = ['Bad', 'Ok', 'Good'].map((label, i) => ({ id: `c${i}`, label }));
const row = (rowId: string, answered: number) => ({
  rowId,
  label: rowId,
  answered,
  average: 2.5,
  distribution: [
    { columnId: 'c0', label: 'Bad', count: 0, percentage: 0 },
    { columnId: 'c1', label: 'Ok', count: 1, percentage: 25 },
    { columnId: 'c2', label: 'Good', count: answered - 1, percentage: 75 },
  ],
});
const data = { columns: cols, rows: [row('r1', 4), row('r2', 4)] };

describe('MatrixFieldAnalytics', () => {
  it('shows the server count of responses that answered any row, not the busiest row', () => {
    render(<MatrixFieldAnalytics data={data} fieldLabel="Rate" totalResponses={10} answeredResponses={6} />);
    expect(screen.getByTestId('matrix-stat-responses').textContent).toContain('6');
  });

  it('prints direct percentages and top-2-box, and toggles to a table', () => {
    render(<MatrixFieldAnalytics data={data} fieldLabel="Rate" totalResponses={4} answeredResponses={4} />);
    expect(screen.getAllByText('75%').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('view.table'));
    expect(screen.getByTestId('matrix-table')).toBeTruthy();
  });

  it('shows the empty state with no answers', () => {
    render(<MatrixFieldAnalytics data={{ columns: cols, rows: [row('r1', 0)] }} fieldLabel="x" totalResponses={0} />);
    expect(screen.getByTestId('empty')).toBeTruthy();
  });
});
