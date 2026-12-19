import { useState, useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import { GET_FORM_ANALYTICS, GET_FORM_SUBMISSION_ANALYTICS } from '../graphql/queries';
import { useAuth } from '../contexts/AuthContext';

export interface TimeRange {
  start: string;
  end: string;
}

export interface CountryStats {
  code?: string;
  name: string;
  count: number;
  percentage: number;
}

export interface RegionStats {
  name: string;
  code?: string;
  countryCode?: string;
  count: number;
  percentage: number;
}

export interface CityStats {
  name: string;
  region?: string;
  countryCode?: string;
  count: number;
  percentage: number;
}

export interface OSStats {
  name: string;
  count: number;
  percentage: number;
}

export interface BrowserStats {
  name: string;
  count: number;
  percentage: number;
}

export interface ViewsOverTimeData {
  date: string;
  views: number;
  sessions: number;
}

export interface SubmissionsOverTimeData {
  date: string;
  submissions: number;
  sessions: number;
}

/** Form Embed v1 — 'direct' | 'inline' | 'lightbox' | 'iframe'. */
export interface TrafficSourceStats {
  context: string;
  count: number;
  percentage: number;
}

/** Hostname of a site embedding this form. Never a full URL. */
export interface EmbedHostStats {
  host: string;
  count: number;
  percentage: number;
}

export interface FormAnalyticsData {
  totalViews: number;
  uniqueSessions: number;
  topCountries: CountryStats[];
  topRegions: RegionStats[];
  topCities: CityStats[];
  topOperatingSystems: OSStats[];
  topBrowsers: BrowserStats[];
  trafficSources: TrafficSourceStats[];
  topEmbedHosts: EmbedHostStats[];
  viewsOverTime: ViewsOverTimeData[];
}

export interface CompletionTimePercentiles {
  p50: number | null;
  p75: number | null;
  p90: number | null;
  p95: number | null;
}

export interface CompletionTimeRange {
  label: string;
  minSeconds: number;
  maxSeconds: number | null;
  count: number;
  percentage: number;
}

export interface FormSubmissionAnalyticsData {
  totalSubmissions: number;
  uniqueSessions: number;
  averageCompletionTime: number | null;
  completionTimePercentiles: CompletionTimePercentiles | null;
  topCountries: CountryStats[];
  topRegions: RegionStats[];
  topCities: CityStats[];
  topOperatingSystems: OSStats[];
  topBrowsers: BrowserStats[];
  submissionsOverTime: SubmissionsOverTimeData[];
  completionTimeDistribution: CompletionTimeRange[];
}

export type TimeRangePreset = '7d' | '30d' | '90d' | 'custom';

const getTimeRangeFromPreset = (preset: TimeRangePreset): TimeRange | null => {
  const now = new Date();
  const start = new Date();
  
  switch (preset) {
    case '7d':
      start.setDate(now.getDate() - 6); // N calendar-day buckets including today
      start.setHours(0, 0, 0, 0);
      break;
    case '30d':
      start.setDate(now.getDate() - 29); // N calendar-day buckets including today
      start.setHours(0, 0, 0, 0);
      break;
    case '90d':
      start.setDate(now.getDate() - 89); // N calendar-day buckets including today
      start.setHours(0, 0, 0, 0);
      break;
    case 'custom':
      return null; // Custom range should be handled separately
    default:
      return null;
  }
  
  return {
    start: start.toISOString(),
    end: now.toISOString()
  };
};

interface UseFormAnalyticsOptions {
  formId: string;
  initialTimeRange?: TimeRangePreset;
  /**
   * Controlled range: a window to use instead of the internal preset state, or `null` for all time.
   * Leave undefined for the self-managed behaviour (the overview tab). Keep the object stable.
   */
  range?: TimeRange | null;
  /** Do not run the queries (e.g. the previous-period request while compare is off). */
  skip?: boolean;
}

export const useFormAnalytics = ({ formId, initialTimeRange = '30d', range, skip = false }: UseFormAnalyticsOptions) => {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [timeRangePreset, setTimeRangePreset] = useState<TimeRangePreset>(initialTimeRange);
  const [customTimeRange, setCustomTimeRange] = useState<TimeRange | null>(null);
  
  // Memoize the time range to prevent infinite re-renders
  const controlled = range !== undefined;
  const timeRange = useMemo(() => {
    if (controlled) return range;
    return timeRangePreset === 'custom' ? customTimeRange : getTimeRangeFromPreset(timeRangePreset);
  }, [controlled, range, timeRangePreset, customTimeRange]);
  // Self-managed mode needs a window; a controlled `null` means "all time" and runs unbounded
  const skipQueries = skip || !formId || (!controlled && !timeRange) || !isAuthenticated || authLoading;
  
  const { data, loading, error, refetch } = useQuery(GET_FORM_ANALYTICS, {
    variables: {
      formId,
      timeRange
    },
    skip: skipQueries,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  });

  const { 
    data: submissionData, 
    loading: submissionLoading, 
    error: submissionError, 
    refetch: refetchSubmissions 
  } = useQuery(GET_FORM_SUBMISSION_ANALYTICS, {
    variables: {
      formId,
      timeRange
    },
    skip: skipQueries,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true
  });

  const analyticsData: FormAnalyticsData | null = data?.formAnalytics || null;
  const submissionAnalyticsData: FormSubmissionAnalyticsData | null = submissionData?.formSubmissionAnalytics || null;

  // Helper function to update time range
  const updateTimeRange = (preset: TimeRangePreset, custom?: TimeRange) => {
    setTimeRangePreset(preset);
    if (preset === 'custom' && custom) {
      setCustomTimeRange(custom);
    } else {
      setCustomTimeRange(null);
    }
  };

  // Helper function to refresh data
  const refreshData = async (options?: { throwOnError?: boolean }) => {
    console.log('Refreshing analytics data...', { formId, timeRange });
    try {
      const [analyticsResult, submissionResult] = await Promise.all([
        refetch({
          formId,
          timeRange
        }),
        refetchSubmissions({
          formId,
          timeRange
        })
      ]);
      console.log('Analytics data refreshed successfully', { 
        analytics: analyticsResult.data, 
        submissions: submissionResult.data 
      });
    } catch (error) {
      console.error('Error refreshing analytics data:', error);
      // The live Insights safety-net poll passes throwOnError so a failed refresh is not counted as success.
      if (options?.throwOnError === true) throw error;
    }
  };

  // Calculate additional metrics
  // Rates are shares of views, so they are capped at 100% (submissions can exceed
  // views, e.g. "submit another response" or a deduped view).
  const capRate = (n: number) => (Number.isFinite(n) ? Math.min(100, n) : 0);
  const conversionRate = analyticsData
    ? capRate(analyticsData.uniqueSessions / analyticsData.totalViews * 100)
    : 0;

  // Calculate submission conversion rate (submissions / views)
  const submissionConversionRate = (analyticsData && submissionAnalyticsData)
    ? capRate(submissionAnalyticsData.totalSubmissions / analyticsData.totalViews * 100)
    : 0;

  const topCountry = analyticsData?.topCountries?.[0];
  const topBrowser = analyticsData?.topBrowsers?.[0];
  const topOS = analyticsData?.topOperatingSystems?.[0];

  // Submission analytics top stats
  const topSubmissionCountry = submissionAnalyticsData?.topCountries?.[0];
  const topSubmissionBrowser = submissionAnalyticsData?.topBrowsers?.[0];
  const topSubmissionOS = submissionAnalyticsData?.topOperatingSystems?.[0];

  return {
    // Core data
    analyticsData,
    submissionAnalyticsData,
    loading: loading || authLoading || submissionLoading,
    error: error || submissionError,
    
    // Time range management
    timeRange,
    timeRangePreset,
    customTimeRange,
    updateTimeRange,
    
    // Helper functions
    refreshData,
    
    // Computed metrics
    conversionRate: Number(conversionRate.toFixed(1)),
    submissionConversionRate: Number(submissionConversionRate.toFixed(1)),
    topCountry,
    topBrowser,
    topOS,
    topSubmissionCountry,
    topSubmissionBrowser,
    topSubmissionOS,
    
    // Status flags
    hasData: isAuthenticated && !!analyticsData && analyticsData.totalViews > 0,
    hasSubmissionData: isAuthenticated && !!submissionAnalyticsData && submissionAnalyticsData.totalSubmissions > 0,
    isEmpty: isAuthenticated && !!analyticsData && analyticsData.totalViews === 0,
    isAuthenticated
  };
};
