import { render, screen } from '@testing-library/react';
import { RatingFieldAnalytics } from '../RatingFieldAnalytics';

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

const base = {
  ratingStyle: 'scale' as const,
  minValue: 0,
  maxValue: 10,
  average: 5.88,
  distribution: [
    { value: 3, count: 2, percentage: 40 },
    { value: 9, count: 3, percentage: 60 },
  ],
  isNps: true,
  nps: { promoters: 3, passives: 0, detractors: 2, promoterPercentage: 60, passivePercentage: 0, detractorPercentage: 40, score: 5.88 },
};

describe('RatingFieldAnalytics', () => {
  it('renders a bar for every scale point with the right heights', () => {
    render(<RatingFieldAnalytics data={base} fieldLabel="r" totalResponses={9} answeredResponses={5} />);
    expect(screen.getAllByTestId(/^rating-bar-/)).toHaveLength(11);
    expect((screen.getByTestId('rating-bar-9') as HTMLElement).style.height).toBe('70%');
  });

  it('shows the NPS score with one decimal', () => {
    render(<RatingFieldAnalytics data={base} fieldLabel="r" totalResponses={9} answeredResponses={5} />);
    expect(screen.getByTestId('rating-stat-nps').textContent).toContain('5.9');
    expect(screen.getByTestId('rating-stat-responses').textContent).toContain('5');
  });
});
