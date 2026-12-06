import { render, screen, fireEvent } from '@testing-library/react';
import { SelectionFieldAnalytics } from '../SelectionFieldAnalytics';
import { SignatureFieldAnalytics } from '../SignatureFieldAnalytics';
import { CheckboxFieldAnalytics } from '../CheckboxFieldAnalytics';
import { EmailFieldAnalytics } from '../EmailFieldAnalytics';
import { TextFieldAnalytics } from '../TextFieldAnalytics';
import { prepareChoiceItems } from '../ChoiceDistribution';

jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, o?: { values?: Record<string, unknown> }) =>
      o?.values ? `${key}|${Object.values(o.values).join(',')}` : key,
  }),
}));

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough = ({ children }: any) => React.createElement('div', null, children);
  return { Card: passthrough, CardContent: passthrough, CardHeader: passthrough, CardTitle: passthrough, Button: passthrough };
});

jest.mock('@dculus/utils', () => ({ cn: (...a: unknown[]) => a.filter(Boolean).join(' ') }));

jest.mock('../BaseChartComponents', () => {
  const React = jest.requireActual('react');
  return { FieldAnalyticsLoader: () => React.createElement('div', { 'data-testid': 'loader' }) };
});

describe('SelectionFieldAnalytics', () => {
  const timeData: any = {
    // Clock order, not count order
    options: [
      { option: '00:00-00:59', count: 1, percentage: 11 },
      { option: '09:00-09:59', count: 3, percentage: 33 },
      { option: '10:00-10:59', count: 2, percentage: 22 },
    ],
    trend: [],
    topOption: '00:00-00:59',
    responseDistribution: 'even',
  };

  it('ranks by count, so the top option is the busiest bucket and the gap is never negative', () => {
    render(<SelectionFieldAnalytics data={timeData} fieldType="time_field" totalResponses={9} />);
    expect(screen.getByText('09:00-09:59', { selector: 'p, div' }).textContent).toBe('09:00-09:59');
    // gap = (3 - 2) / 6 sixths of answers
    expect(screen.getByText(/stats.points/).textContent).toContain('16.7');
  });

  it('never prints "undefined" in the empty state', () => {
    const { container } = render(
      <SelectionFieldAnalytics data={{ options: [], trend: [], topOption: '', responseDistribution: 'even' }} fieldType="yes_no_field" totalResponses={0} />
    );
    expect(container.textContent).not.toContain('undefined');
    expect(container.textContent).toContain('emptyState.subtitle');
  });

  it('puts neutral buckets last and folds the long tail', () => {
    const items = [
      { label: 'Removed', count: 50, neutral: true },
      ...Array.from({ length: 5 }, (_, i) => ({ label: `o${i}`, count: i + 1 })),
    ];
    const out = prepareChoiceItems(items, 3, (n) => `other${n}`);
    expect(out.map((i) => i.label)).toEqual(['o4', 'o3', 'o2', 'Removed', 'other2']);
    expect(out[4].count).toBe(3);
  });
});

describe('SignatureFieldAnalytics', () => {
  it('shows consistent signed / not signed numbers', () => {
    const data: any = {
      options: [
        { option: 'Signed', count: 8, percentage: 50 },
        { option: 'Not signed', count: 8, percentage: 50 },
      ],
      trend: [],
      topOption: 'Signed',
      responseDistribution: 'even',
    };
    const { container } = render(<SignatureFieldAnalytics data={data} totalResponses={16} />);
    expect(container.textContent).toContain('signature.signedCount');
    expect(container.textContent).toContain('50.0%');
    expect(container.textContent).not.toContain('Selection');
  });
});

describe('CheckboxFieldAnalytics', () => {
  it('lists zero-count options and uses respondents as the base', () => {
    const data: any = {
      individualOptions: [
        { option: 'A', count: 4, percentage: 80 },
        { option: 'B', count: 3, percentage: 60 },
        { option: 'C', count: 0, percentage: 0 },
      ],
      combinations: [],
      averageSelections: 1.4,
      selectionDistribution: [{ selectionCount: 1, responseCount: 3, percentage: 60 }],
      correlations: [],
    };
    render(<CheckboxFieldAnalytics data={data} totalResponses={10} answeredResponses={5} />);
    expect(screen.getByText('C')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
  });
});

describe('EmailFieldAnalytics', () => {
  it('renders domains and validity from the data', () => {
    const data: any = {
      validEmails: 4,
      invalidEmails: 1,
      validationRate: 80,
      domains: [{ domain: 'gmail.com', count: 3, percentage: 60 }],
      topLevelDomains: [{ tld: 'com', count: 4, percentage: 80 }],
      corporateVsPersonal: { corporate: 1, personal: 3, unknown: 0 },
      popularProviders: [{ provider: 'Gmail', count: 3, percentage: 60 }],
    };
    render(<EmailFieldAnalytics data={data} totalResponses={5} />);
    expect(screen.getAllByText('gmail.com').length).toBeGreaterThan(0);
    expect(screen.getByText('80.0%')).toBeTruthy();
  });
});

describe('TextFieldAnalytics', () => {
  const base: any = {
    averageLength: 5,
    minLength: 1,
    maxLength: 40,
    wordCloud: [{ word: 'வணக்கம்', count: 3, weight: 1 }],
    lengthDistribution: [],
    commonPhrases: [],
    recentResponses: [
      { value: 'வணக்கம் உலகம்', submittedAt: '2026-01-01T00:00:00Z', responseId: 'a' },
      { value: 'x'.repeat(500), submittedAt: '2026-01-02T00:00:00Z', responseId: 'b' },
    ],
  };

  it('shows a searchable answers list instead of a word cloud for few answers', () => {
    render(<TextFieldAnalytics data={base} totalResponses={2} answeredResponses={2} />);
    expect(screen.queryByText('wordCloud.mostCommon')).toBeNull();
    fireEvent.change(screen.getByLabelText('recentResponses.search'), { target: { value: 'உலகம்' } });
    expect(screen.getByText('வணக்கம் உலகம்')).toBeTruthy();
    expect(screen.queryByText(/^x+…$/)).toBeNull();
  });

  it('shows the word cloud from 30 answers up', () => {
    render(<TextFieldAnalytics data={base} totalResponses={40} answeredResponses={35} />);
    expect(screen.getByText('wordCloud.mostCommon')).toBeTruthy();
  });

  it('labels phone / url / hidden entries as top values', () => {
    render(<TextFieldAnalytics data={base} fieldType="url_field" totalResponses={40} answeredResponses={35} />);
    expect(screen.getByText('topValues.title')).toBeTruthy();
    expect(screen.queryByText('wordCloud.mostCommon')).toBeNull();
  });
});
