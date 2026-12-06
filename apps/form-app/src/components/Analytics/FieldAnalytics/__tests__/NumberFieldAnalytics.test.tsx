import { render, screen } from '@testing-library/react';
import { NumberFieldAnalytics, parseBucketRange } from '../NumberFieldAnalytics';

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

jest.mock('recharts', () => ({}));

const data = {
  min: 1, max: 10, average: 5.5, median: 99, standardDeviation: 2.1,
  distribution: [
    { range: '1.0-5.5', count: 3, percentage: 60 },
    { range: '5.5-10.0', count: 2, percentage: 40 },
  ],
  trend: [],
  percentiles: { p25: 3, p50: 5, p75: 8, p90: 9, p95: 10 },
};

describe('NumberFieldAnalytics', () => {
  it('uses the answered count and the p50 value for the median', () => {
    render(<NumberFieldAnalytics data={data} fieldLabel="n" totalResponses={20} answeredResponses={5} />);
    expect(screen.getByTestId('number-stat-responses').textContent).toContain('5');
    expect(screen.getByTestId('number-stat-median').textContent).toContain('5');
    expect(screen.getByTestId('number-mean-marker')).toBeTruthy();
    expect(screen.getByTestId('number-median-marker')).toBeTruthy();
  });

  it('shows the empty state instead of 0.00 stats when nobody answered', () => {
    render(<NumberFieldAnalytics data={{ ...data, distribution: [] }} fieldLabel="n" totalResponses={4} answeredResponses={0} />);
    expect(screen.getByTestId('empty')).toBeTruthy();
  });

  it('parses negative bucket ranges', () => {
    expect(parseBucketRange('-5.0--2.0')).toEqual([-5, -2]);
    expect(parseBucketRange('1.0-2.5')).toEqual([1, 2.5]);
    expect(parseBucketRange('nope')).toBeNull();
  });
});
