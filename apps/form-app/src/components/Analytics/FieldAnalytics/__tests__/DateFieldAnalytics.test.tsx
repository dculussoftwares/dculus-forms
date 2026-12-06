import { render, screen } from '@testing-library/react';
import { DateFieldAnalytics, toCalendarDay } from '../DateFieldAnalytics';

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


const data: any = {
  earliestDate: 'Sat Dec 05 2026 00:00:00 GMT+0000 (Coordinated Universal Time)',
  latestDate: 'Mon Dec 07 2026 00:00:00 GMT+0000 (Coordinated Universal Time)',
  mostCommonDate: 'Sun Dec 06 2026 00:00:00 GMT+0000 (Coordinated Universal Time)',
  dateDistribution: [
    { date: '2026-12-05', count: 1 },
    { date: '2026-12-06', count: 3 },
    { date: '2026-12-07', count: 1 },
  ],
  weekdayDistribution: [{ weekday: 'Sunday', count: 3, percentage: 60 }],
  monthlyDistribution: [{ month: 'December', count: 5, percentage: 100 }],
  seasonalPatterns: [],
};

describe('DateFieldAnalytics', () => {
  it('parses the String-scalar date format the server sends', () => {
    const d = toCalendarDay('Sat Dec 05 2026 00:00:00 GMT+0000 (Coordinated Universal Time)');
    expect(d && [d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 5]);
    expect(toCalendarDay('2026-12-05')?.getDate()).toBe(5);
    expect(toCalendarDay('garbage')).toBeNull();
  });

  it('never renders Invalid Date or NaN and uses the answered count', () => {
    const { container } = render(<DateFieldAnalytics data={data} fieldLabel="d" totalResponses={20} answeredResponses={13} />);
    expect(container.textContent).not.toContain('Invalid');
    expect(container.textContent).not.toContain('NaN');
    expect(screen.getByTestId('date-stat-responses').textContent).toContain('13');
    expect(screen.getByTestId('date-stat-span').textContent).toContain('2');
  });
});
