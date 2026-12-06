import { liveResultsLabels } from '../locales/liveResults';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { axeFindings, describeFindings } from '../test/axe';

const useQuery = vi.fn();
const useSubscription = vi.fn();
vi.mock('@apollo/client/react', () => ({
  useQuery: (...a: unknown[]) => useQuery(...a),
  useSubscription: (...a: unknown[]) => useSubscription(...a),
}));

import LiveResults from './LiveResults';

const results = (total: number, yes: number) => ({
  formTitle: 'Team lunch',
  totalResponses: total,
  questions: [
    {
      fieldId: 'q1',
      label: 'Where should we eat?',
      type: 'radio_field',
      options: [
        { label: 'Pizza', count: yes, percent: total ? (yes / total) * 100 : 0 },
        { label: 'Sushi', count: total - yes, percent: total ? ((total - yes) / total) * 100 : 0 },
      ],
    },
  ],
});

const renderAt = (url = '/live/tok123') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/live/:token" element={<LiveResults />} />
      </Routes>
    </MemoryRouter>
  );

describe('LiveResults page', () => {
  const refetch = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    vi.clearAllMocks();
    useSubscription.mockReturnValue({ error: undefined });
  });

  it('shows a loading state', () => {
    useQuery.mockReturnValue({ data: undefined, loading: true, error: undefined, refetch });
    renderAt();
    expect(screen.getByRole('status')).toHaveTextContent('Loading live results');
  });

  it('shows a friendly message for an invalid or disabled token and does not subscribe', () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: null }, loading: false, error: undefined, refetch });
    renderAt();
    expect(screen.getByRole('heading', { name: 'Live results are not available' })).toBeInTheDocument();
    expect(useSubscription.mock.calls.at(-1)?.[1].skip).toBe(true);
  });

  it('shows a retrying error when the first load fails', () => {
    useQuery.mockReturnValue({ data: undefined, loading: false, error: new Error('boom'), refetch });
    renderAt();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load live results');
  });

  it('renders title, total, questions, bars and the Live indicator; polls every 15s', () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: results(4, 3) }, loading: false, error: undefined, refetch });
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'Team lunch' })).toBeInTheDocument();
    expect(screen.getByTestId('live-total')).toHaveTextContent('4');
    expect(screen.getByRole('heading', { name: 'Where should we eat?' })).toBeInTheDocument();
    const bars = screen.getAllByTestId('live-bar');
    expect(bars.map((b) => b.style.width)).toEqual(['75%', '25%']);
    expect(bars[0].className).toContain('motion-reduce:transition-none');
    expect(screen.getByTestId('live-indicator')).toHaveTextContent('Live');
    expect(useQuery.mock.calls[0][1]).toMatchObject({ variables: { token: 'tok123' }, pollInterval: 15000 });
    expect(document.title).toBe('Team lunch - Live results');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });

  it('renders matrix questions as one stacked bar per row sized by percentage', () => {
    const matrix = {
      formTitle: 'Survey',
      totalResponses: 4,
      questions: [
        {
          fieldId: 'm1',
          label: 'Rate us',
          type: 'matrix_field',
          options: [],
          rows: [
            {
              label: 'Service',
              options: [
                { label: 'Good', count: 3, percent: 75 },
                { label: 'Bad', count: 1, percent: 25 },
              ],
            },
            {
              label: 'Price',
              options: [
                { label: 'Good', count: 2, percent: 50 },
                { label: 'Bad', count: 2, percent: 50 },
              ],
            },
          ],
        },
      ],
    };
    useQuery.mockReturnValue({ data: { publicLiveResults: matrix }, loading: false, error: undefined, refetch });
    renderAt();
    expect(screen.getAllByTestId('live-matrix-row')).toHaveLength(2);
    expect(screen.getAllByTestId('live-bar').map((b) => b.style.width)).toEqual(['75%', '25%', '50%', '50%']);
    expect(screen.getByText('Service')).toBeInTheDocument();
    expect(screen.queryByText(/no questions/i)).toBeNull();
    expect(screen.getByRole('list', { name: liveResultsLabels.legendLabel })).toBeInTheDocument();
  });

  it('refetches when the subscription signals an update and shows the new numbers', async () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: results(4, 3) }, loading: false, error: undefined, refetch });
    const { rerender } = renderAt();
    const { onData } = useSubscription.mock.calls.at(-1)![1];
    await act(async () => onData({ data: { data: { publicLiveResultsUpdated: { totalResponses: 5 } } } }));
    expect(refetch).toHaveBeenCalledTimes(1);

    useQuery.mockReturnValue({ data: { publicLiveResults: results(5, 4) }, loading: false, error: undefined, refetch });
    rerender(
      <MemoryRouter initialEntries={['/live/tok123']}>
        <Routes>
          <Route path="/live/:token" element={<LiveResults />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId('live-total')).toHaveTextContent('5');
    expect(screen.getAllByTestId('live-bar')[0].style.width).toBe('80%');
  });

  it('falls back to the polling label when the subscription fails', () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: results(1, 1) }, loading: false, error: undefined, refetch });
    useSubscription.mockReturnValue({ error: new Error('ws down') });
    renderAt();
    expect(screen.getByTestId('live-indicator')).toHaveTextContent('Updating every 15 seconds');
  });

  it('supports ?theme=dark', () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: results(1, 1) }, loading: false, error: undefined, refetch });
    const { container } = renderAt('/live/tok123?theme=dark');
    expect(container.querySelector('main')?.className).toContain('bg-slate-950');
  });

  it('has no axe violations (light and dark)', async () => {
    useQuery.mockReturnValue({ data: { publicLiveResults: results(4, 3) }, loading: false, error: undefined, refetch });
    for (const url of ['/live/tok123', '/live/tok123?theme=dark']) {
      const { container, unmount } = renderAt(url);
      const findings = await axeFindings(container);
      expect(findings, describeFindings(findings)).toEqual([]);
      unmount();
    }
  });
});
