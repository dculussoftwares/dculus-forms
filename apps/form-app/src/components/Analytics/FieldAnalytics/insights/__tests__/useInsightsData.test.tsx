import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { useInsightsData } from '../useInsightsData';

const refreshAll = jest.fn();
const refreshTraffic = jest.fn();
const refreshPrevTraffic = jest.fn();
const refetchCount = jest.fn();
const managerCalls: any[] = [];
const trafficCalls: any[] = [];
const queryCalls: any[] = [];
let liveOptions: any;

jest.mock('../../../../../hooks/useFieldAnalytics', () => ({
  GET_ANALYTICS_RESPONSE_COUNT: 'COUNT_QUERY',
  useFieldAnalyticsManager: (formId: string, scope: any) => {
    managerCalls.push({ formId, scope });
    return { allFields: [], totalResponses: 4, overallResponses: 9, updating: false, selectedFieldId: null, refreshAll };
  },
}));
jest.mock('../../../../../hooks/useFormAnalytics', () => ({
  useFormAnalytics: (opts: any) => {
    trafficCalls.push(opts);
    return {
      loading: false,
      refreshData: opts.skip !== undefined ? refreshPrevTraffic : refreshTraffic,
      analyticsData: opts.skip ? null : { totalViews: opts.range ? 50 : 500, viewsOverTime: [{ date: 'd', views: 1, sessions: 1 }] },
      submissionAnalyticsData: opts.skip ? null : { totalSubmissions: 5, submissionsOverTime: [] },
    };
  },
}));
jest.mock('../../../../../contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, isLoading: false }) }));
jest.mock('@apollo/client/react', () => ({
  useQuery: (query: any, opts: any) => {
    queryCalls.push({ query, opts });
    return { data: opts.skip ? undefined : { analyticsResponseCount: 3 }, loading: false, refetch: refetchCount };
  },
}));
jest.mock('../useLiveInsights', () => ({
  useLiveInsights: (opts: any) => {
    liveOptions = opts;
    return { enabled: true, status: 'live', pendingNew: 0, setHold: jest.fn(), setEnabled: jest.fn(), flush: jest.fn() };
  },
}));

const Probe: React.FC = () => {
  const loc = useLocation();
  return <span data-testid="loc">{loc.search}</span>;
};

const setup = (entry = '/analytics') => {
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <MemoryRouter initialEntries={[entry]}>
      {children}
      <Probe />
    </MemoryRouter>
  );
  const utils = renderHook(() => useInsightsData('form-1'), { wrapper });
  const search = () => document.querySelector('[data-testid="loc"]')!.textContent;
  return { ...utils, search };
};

const last = <T,>(list: T[]) => list[list.length - 1];

beforeEach(() => {
  jest.clearAllMocks();
  managerCalls.length = 0;
  trafficCalls.length = 0;
  queryCalls.length = 0;
});

describe('useInsightsData scope', () => {
  it('is unscoped by default: no filters, no range, no previous period', () => {
    const { result } = setup();
    expect(last(managerCalls).scope).toEqual({ filters: undefined, dateRange: null });
    expect(result.current.scope.active).toBe(false);
    expect(result.current.previous).toBeNull();
    expect(last(trafficCalls).range).toBeNull();
  });

  it('restores filters, range and compare from the URL', () => {
    const { result } = setup('/analytics?f=q1%3AOption%20B&f=q1%3AC&f=q2%3A4&range=7d&compare=1');
    const vars = last(managerCalls).scope;
    expect(vars.filters).toEqual([
      { fieldId: 'q1', operator: 'IN', values: ['Option B', 'C'] },
      { fieldId: 'q2', operator: 'IN', values: ['4'] },
    ]);
    expect(vars.dateRange.from < vars.dateRange.to).toBe(true);
    expect(result.current.scope.compare).toBe(true);
    expect(result.current.scope.isSelected('q1', 'C')).toBe(true);
    expect(result.current.scope.isSelected('q1', 'Z')).toBe(false);
    // previous period requests are enabled and strictly before the current window
    const prevTraffic = last(trafficCalls.filter((c) => c.skip === false));
    expect(new Date(prevTraffic.range.end) < new Date(vars.dateRange.from)).toBe(true);
    const countQuery = last(queryCalls);
    expect(countQuery.opts.skip).toBe(false);
    expect(countQuery.opts.variables.filters).toEqual(vars.filters);
    expect(new Date(countQuery.opts.variables.dateRange.to) < new Date(vars.dateRange.from)).toBe(true);
    expect(result.current.previous).toMatchObject({ responses: 3, totalViews: 50 });
  });

  it('toggles a filter into the URL and back out, keeping other params', () => {
    const { result, search } = setup('/analytics?tab=fields');
    act(() => result.current.scope.toggleFilter('q1', 'A'));
    expect(search()).toContain('tab=fields');
    expect(search()).toContain('f=q1%3AA');
    expect(result.current.scope.filters).toEqual([{ fieldId: 'q1', value: 'A' }]);
    expect(last(managerCalls).scope.filters).toEqual([{ fieldId: 'q1', operator: 'IN', values: ['A'] }]);
    act(() => result.current.scope.toggleFilter('q1', 'A'));
    expect(search()).toBe('?tab=fields');
  });

  it('removes one filter or clears all', () => {
    const { result, search } = setup('/analytics?f=a%3A1&f=b%3A2&range=30d');
    act(() => result.current.scope.removeFilter('a', '1'));
    expect(result.current.scope.filters).toEqual([{ fieldId: 'b', value: '2' }]);
    act(() => result.current.scope.clearFilters());
    expect(search()).toBe('?range=30d');
  });

  it('switching to all time turns compare off', () => {
    const { result, search } = setup('/analytics?range=7d&compare=1');
    expect(result.current.scope.compare).toBe(true);
    act(() => result.current.scope.setRange('all'));
    expect(search()).toBe('');
    expect(result.current.scope.compare).toBe(false);
    expect(result.current.scope.canCompare).toBe(false);
  });

  it('stores a custom range as local dates', () => {
    const { result, search } = setup();
    act(() => result.current.scope.setRange('custom', { from: new Date(2026, 0, 2), to: new Date(2026, 1, 3) }));
    expect(search()).toContain('range=custom');
    expect(search()).toContain('from=2026-01-02');
    expect(search()).toContain('to=2026-02-03');
    expect(last(managerCalls).scope.dateRange).toBeTruthy();
  });

  it('live refetch refreshes with the active scope, including the previous period only while comparing', () => {
    const { result } = setup('/analytics?range=7d');
    const before = last(managerCalls).scope;
    liveOptions.refetch();
    expect(refreshAll).toHaveBeenCalledTimes(1);
    expect(refreshTraffic).toHaveBeenCalledTimes(1);
    expect(refreshPrevTraffic).not.toHaveBeenCalled();
    act(() => result.current.scope.setCompare(true));
    liveOptions.refetch();
    expect(refreshPrevTraffic).toHaveBeenCalledTimes(1);
    expect(refetchCount).toHaveBeenCalledTimes(1);
    // the refetch callback handed to the subscription is stable, the variables behind it are current
    expect(last(managerCalls).scope).toEqual(before);
  });

  it('sizes the live "+N new" chip against the unfiltered total', () => {
    setup('/analytics?f=a%3A1');
    expect(liveOptions.shownTotal).toBe(9);
  });

  it('keeps query variables referentially stable across re-renders', () => {
    const { rerender } = setup('/analytics?f=a%3A1&range=7d');
    const first = last(managerCalls).scope;
    rerender();
    expect(last(managerCalls).scope).toBe(first);
  });
});
