/**
 * Single data seam for the Insights board.
 *
 * Everything the widgets display comes from here:
 *  - live: useLiveInsights; `refetchVisible` refetches only what is on screen, with the active scope
 *  - scope (URL state, never saved with the layout): cross-filters, date range, compare. See
 *    insightsScope.ts for the URL format. The same `scope` object feeds the board, the question
 *    page and the presenter, so they always agree.
 *  - compare: previous-period totals and a ghost time series, fetched only while compare is on
 */
import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import {
  GET_ANALYTICS_RESPONSE_COUNT,
  useFieldAnalyticsManager,
  type AnalyticsScopeVariables,
} from '../../../../hooks/useFieldAnalytics';
import { useFormAnalytics, type TimeRange } from '../../../../hooks/useFormAnalytics';
import { useAuth } from '../../../../contexts/AuthContext';
import { useLiveInsights } from './useLiveInsights';
import {
  isSelected,
  parseScope,
  previousWindow,
  rangeToWindow,
  toGraphqlFilters,
  toLocalDateString,
  toggleSelection,
  writeScope,
  type FilterSelection,
  type RangePreset,
  type RangeSelection,
  type ScopeState,
} from './insightsScope';

export interface InsightsScope {
  filters: FilterSelection[];
  range: RangeSelection;
  /** Compare is on and there is a window to compare against. */
  compare: boolean;
  /** Compare cannot be offered for all time (no previous period exists). */
  canCompare: boolean;
  isSelected: (fieldId: string, value: string) => boolean;
  toggleFilter: (fieldId: string, value: string) => void;
  removeFilter: (fieldId: string, value: string) => void;
  clearFilters: () => void;
  setRange: (preset: RangePreset, custom?: { from: Date; to: Date }) => void;
  setCompare: (on: boolean) => void;
  /** Filters or a date range are narrowing the numbers. */
  active: boolean;
}

export const useInsightsData = (formId: string) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  // The URL is the source of truth; parse it only when the query string actually changes
  const paramString = searchParams.toString();
  const state: ScopeState = useMemo(() => parseScope(new URLSearchParams(paramString)), [paramString]);

  const update = useCallback(
    (fn: (current: ScopeState) => ScopeState) => {
      setSearchParams((prev) => writeScope(prev, fn(parseScope(prev))), { replace: true });
    },
    [setSearchParams]
  );

  const rangeKey = `${state.range.preset}|${state.range.from ?? ''}|${state.range.to ?? ''}`;
  // Day-aligned windows: stable for the whole day, so variables do not churn between renders
  const day = toLocalDateString(new Date());
  const window = useMemo(() => rangeToWindow(state.range), [rangeKey, day]);
  const prevWindow = useMemo(() => (window ? previousWindow(window) : null), [window]);
  const compareOn = state.compare && !!window;

  const filterKey = JSON.stringify(state.filters);
  const gqlFilters = useMemo(() => toGraphqlFilters(state.filters), [filterKey]);
  const dateRange = useMemo(() => (window ? { from: window.start, to: window.end } : null), [window]);
  const scopeVariables: AnalyticsScopeVariables = useMemo(
    () => ({ filters: gqlFilters.length ? gqlFilters : undefined, dateRange }),
    [gqlFilters, dateRange]
  );
  const previousScope = useMemo(
    () => ({
      filters: gqlFilters.length ? gqlFilters : undefined,
      dateRange: prevWindow ? { from: prevWindow.start, to: prevWindow.end } : null,
    }),
    [gqlFilters, prevWindow]
  );

  const manager = useFieldAnalyticsManager(formId, scopeVariables);

  // Traffic (views / submissions) follows the date range but not the question filters: it is
  // recorded per visit, before anyone answers anything.
  const trafficRange: TimeRange | null = window ? { start: window.start, end: window.end } : null;
  const traffic = useFormAnalytics({ formId, range: trafficRange });
  const previousTrafficRange: TimeRange | null = prevWindow ? { start: prevWindow.start, end: prevWindow.end } : null;
  const previousTraffic = useFormAnalytics({ formId, range: previousTrafficRange, skip: !compareOn });

  const previousCount = useQuery(GET_ANALYTICS_RESPONSE_COUNT, {
    variables: { formId, filters: previousScope.filters, dateRange: previousScope.dateRange },
    skip: !compareOn || !formId || !isAuthenticated || authLoading,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  });

  // Board: overview (all questions) + traffic. Question page: overview + that question.
  // Latest values go through a ref so the live subscription never has to resubscribe, and a live
  // refresh always runs with the filters / range that are on screen right now.
  const refetchVisible = useCallback((): Promise<unknown> => {
    const runs: Array<Promise<unknown> | void> = [manager.refreshAll()];
    if (!manager.selectedFieldId) {
      runs.push(traffic.refreshData({ throwOnError: true }));
      if (compareOn) {
        runs.push(previousTraffic.refreshData({ throwOnError: true }));
        runs.push(previousCount.refetch());
      }
    }
    // errorPolicy 'all' resolves with { error } instead of rejecting: surface it so the poll is not counted as success.
    return Promise.all(runs).then((results) => {
      for (const result of results.flat()) {
        const error = (result as { error?: unknown } | undefined)?.error;
        if (error) throw error;
      }
    });
  }, [manager.refreshAll, manager.selectedFieldId, traffic.refreshData, previousTraffic.refreshData, previousCount.refetch, compareOn]);
  const refetchRef = useRef(refetchVisible);
  refetchRef.current = refetchVisible;
  const stableRefetch = useCallback(() => refetchRef.current(), []);

  const scopeActive = state.filters.length > 0 || !!window;
  // The live event counts every response, so compare it with the unscoped total
  const live = useLiveInsights({ formId, refetch: stableRefetch, shownTotal: manager.overallResponses });

  const scope: InsightsScope = useMemo(
    () => ({
      filters: state.filters,
      range: state.range,
      compare: compareOn,
      canCompare: !!window,
      active: scopeActive,
      isSelected: (fieldId, value) => isSelected(state.filters, fieldId, value),
      toggleFilter: (fieldId, value) => update((s) => ({ ...s, filters: toggleSelection(s.filters, fieldId, value) })),
      removeFilter: (fieldId, value) =>
        update((s) => ({ ...s, filters: s.filters.filter((f) => !(f.fieldId === fieldId && f.value === value)) })),
      clearFilters: () => update((s) => ({ ...s, filters: [] })),
      setRange: (preset, custom) =>
        update((s) => ({
          ...s,
          range:
            preset === 'custom' && custom
              ? { preset, from: toLocalDateString(custom.from), to: toLocalDateString(custom.to) }
              : { preset: preset === 'custom' ? 'all' : preset },
          compare: preset === 'all' ? false : s.compare,
        })),
      setCompare: (on) => update((s) => ({ ...s, compare: on })),
    }),
    [state, compareOn, window, scopeActive, update]
  );

  const previousViews = previousTraffic.analyticsData;
  const previousSubmissions = previousTraffic.submissionAnalyticsData;

  return {
    ...manager,
    live,
    /** Refetch everything on screen (board: all questions + traffic). */
    refresh: stableRefetch,
    scope,
    /** Previous-period numbers, present only while compare is on and loaded. */
    previous: compareOn
      ? {
          loading: previousTraffic.loading || previousCount.loading,
          responses: typeof previousCount.data?.analyticsResponseCount === 'number' ? (previousCount.data.analyticsResponseCount as number) : null,
          totalViews: previousViews ? previousViews.totalViews : null,
          totalSubmissions: previousSubmissions ? previousSubmissions.totalSubmissions : null,
          viewsOverTime: previousViews?.viewsOverTime ?? [],
        }
      : null,
    /** Views / submissions time series and totals for the summary widgets. */
    traffic: {
      loading: traffic.loading,
      timeRange: state.range.preset,
      viewsOverTime: traffic.analyticsData?.viewsOverTime ?? [],
      submissionsOverTime: traffic.submissionAnalyticsData?.submissionsOverTime ?? [],
      totalViews: traffic.analyticsData?.totalViews ?? 0,
      totalSubmissions: traffic.submissionAnalyticsData?.totalSubmissions ?? 0,
    },
  };
};

export type InsightsData = ReturnType<typeof useInsightsData>;
