import { render, screen } from '@testing-library/react';
import { CardDropoffView, dropoffPercent } from '../CardDropoffChart';

jest.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { values?: Record<string, unknown> }) =>
      opts?.values ? `${key}:${JSON.stringify(opts.values)}` : key,
    locale: 'en',
  }),
}));
jest.mock('@apollo/client/react', () => ({ useQuery: jest.fn() }));
jest.mock('../../../graphql/queries', () => ({ GET_CARD_DROPOFF: {} }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return { Card: pass, CardHeader: pass, CardTitle: pass, CardContent: pass, LoadingSpinner: () => React.createElement('span') };
});
jest.mock('recharts', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return { BarChart: pass, Bar: pass, XAxis: () => null, YAxis: () => null, Tooltip: () => null, ResponsiveContainer: pass, Cell: () => null };
});

const steps = [
  { stepKey: 'p1::a', label: 'Name', index: 0, reached: 10 },
  { stepKey: 'p1::b', label: 'Email', index: 1, reached: 6 },
  { stepKey: 'p2::c', label: '', index: 2, reached: 6 },
];

describe('CardDropoffView', () => {
  it('shows the empty state when nothing was reached', () => {
    render(<CardDropoffView data={{ isCardMode: true, steps: steps.map((s) => ({ ...s, reached: 0 })), sessions: 0, completions: 0 }} />);
    expect(screen.getByTestId('card-dropoff-empty')).toBeTruthy();
  });

  it('shows the loading state', () => {
    render(<CardDropoffView data={null} loading />);
    expect(screen.getByTestId('card-dropoff-loading')).toBeTruthy();
  });

  it('lists the drop-off between consecutive cards', () => {
    render(<CardDropoffView data={{ isCardMode: true, steps, sessions: 10, completions: 5 }} />);
    const items = screen.getByTestId('card-dropoff-list').querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Email');
    expect(items[0].textContent).toContain('"percent":40');
    expect(items[1].textContent).toContain('noDropoff');
    expect(items[1].textContent).toContain('cardLabel');
  });
});

describe('dropoffPercent', () => {
  it('computes the loss between cards', () => {
    expect(dropoffPercent(10, 6)).toBe(40);
    expect(dropoffPercent(0, 0)).toBe(0);
    expect(dropoffPercent(5, 7)).toBe(0);
  });
});
