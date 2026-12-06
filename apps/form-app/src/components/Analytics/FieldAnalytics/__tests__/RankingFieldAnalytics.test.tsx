import { render, screen } from '@testing-library/react';
import { RankingFieldAnalytics } from '../RankingFieldAnalytics';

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

const data = {
  positions: 2,
  topOption: 'A',
  options: [
    { option: 'B', averageRank: 1.8, firstPlaceCount: 1, firstPlacePercentage: 20, positionCounts: [1, 4] },
    { option: 'A', averageRank: 1.2, firstPlaceCount: 4, firstPlacePercentage: 80, positionCounts: [4, 1] },
  ],
};

describe('RankingFieldAnalytics', () => {
  it('shows the server count of responses, not a position-count sum', () => {
    render(<RankingFieldAnalytics data={data} fieldLabel="Rank" totalResponses={10} answeredResponses={7} />);
    expect(screen.getByTestId('ranking-stat-responses').textContent).toContain('7');
  });

  it('orders by average rank and shows first-place percentage', () => {
    render(<RankingFieldAnalytics data={data} fieldLabel="Rank" totalResponses={5} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0].textContent).toContain('A');
    expect(items[0].textContent).toContain('80%');
  });
});
