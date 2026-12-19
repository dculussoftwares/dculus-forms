import { useState, useEffect, useCallback } from 'react';
import { gql } from '@apollo/client'
import type { TypedDocumentNode } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { usePerformanceMonitor } from './usePerformanceMonitor';

// GraphQL queries for field analytics
const FILE_UPLOAD_ANALYTICS_FRAGMENT = gql`
  fragment FileUploadAnalyticsFields on FileUploadFieldAnalytics {
    totalFilesUploaded
    averageFilesPerResponse
    extensionDistribution {
      extension
      count
      percentage
    }
    responsesWithFiles
    responsesWithoutFiles
    totalBytes
    averageFileSize
    filesWithKnownSize
    largestFile {
      ...UploadedFileSummaryFields
    }
    sizeDistribution {
      bucket
      count
      percentage
    }
    categoryDistribution {
      category
      count
      bytes
      percentage
    }
    filesPerResponseDistribution {
      fileCount
      responseCount
      percentage
    }
    uploadTrend {
      date
      files
      bytes
    }
    recentFiles {
      ...UploadedFileSummaryFields
    }
    limits {
      maxFileSizeMb
      maxFiles
      allowedMimeTypes
      maxFilesInSingleResponse
      filesNearSizeLimit
      responsesAtFileLimit
      filesOutsideAllowedTypes
    }
  }

  fragment UploadedFileSummaryFields on UploadedFileSummary {
    key
    responseId
    submittedAt
    originalName
    size
    mimeType
  }
`;

const GET_FIELD_ANALYTICS : TypedDocumentNode<any, any> = gql`
  query GetFieldAnalytics($formId: ID!, $fieldId: ID!, $filters: [ResponseFilterInput!], $dateRange: DateRangeInput) {
    fieldAnalytics(formId: $formId, fieldId: $fieldId, filters: $filters, dateRange: $dateRange) {
      fieldId
      fieldType
      fieldLabel
      totalResponses
      responseRate
      lastUpdated

      textAnalytics {
        averageLength
        minLength
        maxLength
        wordCloud {
          word
          count
          weight
        }
        lengthDistribution {
          range
          count
        }
        commonPhrases {
          phrase
          count
        }
        recentResponses {
          value
          submittedAt
          responseId
        }
      }

      numberAnalytics {
        min
        max
        average
        median
        standardDeviation
        distribution {
          range
          count
          percentage
        }
        trend {
          date
          average
          count
        }
        percentiles {
          p25
          p50
          p75
          p90
          p95
        }
      }

      matrixAnalytics {
        columns {
          id
          label
        }
        rows {
          rowId
          label
          answered
          average
          distribution {
            columnId
            label
            count
            percentage
          }
        }
      }

      ratingAnalytics {
        ratingStyle
        minValue
        maxValue
        average
        distribution {
          value
          count
          percentage
        }
        isNps
        nps {
          promoters
          passives
          detractors
          promoterPercentage
          passivePercentage
          detractorPercentage
          score
        }
      }

      rankingAnalytics {
        positions
        topOption
        options {
          option
          averageRank
          firstPlaceCount
          firstPlacePercentage
          positionCounts
        }
      }

      selectionAnalytics {
        options {
          option
          count
          percentage
          value
        }
        trend {
          date
          options {
            option
            count
          }
        }
        topOption
        responseDistribution
      }

      checkboxAnalytics {
        individualOptions {
          option
          count
          percentage
        }
        combinations {
          combination
          count
          percentage
        }
        averageSelections
        selectionDistribution {
          selectionCount
          responseCount
          percentage
        }
        correlations {
          option1
          option2
          correlation
        }
      }

      dateAnalytics {
        earliestDate
        latestDate
        mostCommonDate
        dateDistribution {
          date
          count
        }
        weekdayDistribution {
          weekday
          count
          percentage
        }
        monthlyDistribution {
          month
          count
          percentage
        }
        seasonalPatterns {
          season
          count
          percentage
        }
      }

      emailAnalytics {
        validEmails
        invalidEmails
        validationRate
        domains {
          domain
          count
          percentage
        }
        topLevelDomains {
          tld
          count
          percentage
        }
        corporateVsPersonal {
          corporate
          personal
          unknown
        }
        popularProviders {
          provider
          count
          percentage
        }
      }

      fileUploadAnalytics {
        ...FileUploadAnalyticsFields
      }
    }
  }
  ${FILE_UPLOAD_ANALYTICS_FRAGMENT}
`;

const GET_ALL_FIELDS_ANALYTICS : TypedDocumentNode<any, any> = gql`
  query GetAllFieldsAnalytics($formId: ID!, $filters: [ResponseFilterInput!], $dateRange: DateRangeInput) {
    allFieldsAnalytics(formId: $formId, filters: $filters, dateRange: $dateRange) {
      formId
      totalResponses
      overallResponses
      fields {
        fieldId
        fieldType
        fieldLabel
        totalResponses
        responseRate
        hiddenByLogic
        lastUpdated

        textAnalytics {
          averageLength
          minLength
          maxLength
          wordCloud {
            word
            count
            weight
          }
          lengthDistribution {
            range
            count
          }
          commonPhrases {
            phrase
            count
          }
          recentResponses {
            value
            submittedAt
            responseId
          }
        }

        numberAnalytics {
          min
          max
          average
          median
          standardDeviation
          distribution {
            range
            count
            percentage
          }
          trend {
            date
            average
            count
          }
          percentiles {
            p25
            p50
            p75
            p90
            p95
          }
        }

        matrixAnalytics {
          columns {
            id
            label
          }
          rows {
            rowId
            label
            answered
            average
            distribution {
              columnId
              label
              count
              percentage
            }
          }
        }

        ratingAnalytics {
          ratingStyle
          minValue
          maxValue
          average
          distribution {
            value
            count
            percentage
          }
          isNps
          nps {
            promoters
            passives
            detractors
            promoterPercentage
            passivePercentage
            detractorPercentage
            score
          }
        }

        rankingAnalytics {
          positions
          topOption
          options {
            option
            averageRank
            firstPlaceCount
            firstPlacePercentage
            positionCounts
          }
        }

        selectionAnalytics {
          options {
            option
            count
            percentage
            value
          }
          trend {
            date
            options {
              option
              count
            }
          }
          topOption
          responseDistribution
        }

        checkboxAnalytics {
          individualOptions {
            option
            count
            percentage
          }
          combinations {
            combination
            count
            percentage
          }
          averageSelections
          selectionDistribution {
            selectionCount
            responseCount
            percentage
          }
          correlations {
            option1
            option2
            correlation
          }
        }

        dateAnalytics {
          earliestDate
          latestDate
          mostCommonDate
          dateDistribution {
            date
            count
          }
          weekdayDistribution {
            weekday
            count
            percentage
          }
          monthlyDistribution {
            month
            count
            percentage
          }
          seasonalPatterns {
            season
            count
            percentage
          }
        }

        emailAnalytics {
          validEmails
          invalidEmails
          validationRate
          domains {
            domain
            count
            percentage
          }
          topLevelDomains {
            tld
            count
            percentage
          }
          corporateVsPersonal {
            corporate
            personal
            unknown
          }
          popularProviders {
            provider
            count
            percentage
          }
        }

        fileUploadAnalytics {
          ...FileUploadAnalyticsFields
        }
      }
    }
  }
  ${FILE_UPLOAD_ANALYTICS_FRAGMENT}
`;

// TypeScript types
export interface FieldAnalyticsData {
  fieldId: string;
  fieldType: string;
  fieldLabel: string;
  totalResponses: number;
  responseRate: number;
  /** Submissions whose logic hid this question (not counted as unanswered) */
  hiddenByLogic?: number;
  lastUpdated: string;
  textAnalytics?: TextFieldAnalyticsData;
  numberAnalytics?: NumberFieldAnalyticsData;
  ratingAnalytics?: RatingFieldAnalyticsData;
  matrixAnalytics?: MatrixFieldAnalyticsData;
  rankingAnalytics?: RankingFieldAnalyticsData;
  selectionAnalytics?: SelectionFieldAnalyticsData;
  checkboxAnalytics?: CheckboxFieldAnalyticsData;
  dateAnalytics?: DateFieldAnalyticsData;
  emailAnalytics?: EmailFieldAnalyticsData;
  fileUploadAnalytics?: FileUploadFieldAnalyticsData;
}

export interface TextFieldAnalyticsData {
  averageLength: number;
  minLength: number;
  maxLength: number;
  wordCloud: Array<{ word: string; count: number; weight: number }>;
  lengthDistribution: Array<{ range: string; count: number }>;
  commonPhrases: Array<{ phrase: string; count: number }>;
  recentResponses: Array<{
    value: string;
    submittedAt: string;
    responseId: string;
  }>;
}

export interface MatrixFieldAnalyticsData {
  columns: Array<{ id: string; label: string }>;
  rows: Array<{
    rowId: string;
    label: string;
    answered: number;
    average?: number | null;
    distribution: Array<{ columnId: string; label: string; count: number; percentage: number }>;
  }>;
}

export interface RatingFieldAnalyticsData {
  ratingStyle: 'stars' | 'scale';
  minValue: number;
  maxValue: number;
  average: number;
  distribution: Array<{ value: number; count: number; percentage: number }>;
  isNps: boolean;
  nps?: {
    promoters: number;
    passives: number;
    detractors: number;
    promoterPercentage: number;
    passivePercentage: number;
    detractorPercentage: number;
    score: number;
  } | null;
}

export interface RankingFieldAnalyticsData {
  positions: number;
  topOption: string;
  /** Best average rank first. */
  options: Array<{
    option: string;
    averageRank: number;
    firstPlaceCount: number;
    firstPlacePercentage: number;
    positionCounts: number[];
  }>;
}

export interface NumberFieldAnalyticsData {
  min: number;
  max: number;
  average: number;
  median: number;
  standardDeviation: number;
  distribution: Array<{ range: string; count: number; percentage: number }>;
  trend: Array<{ date: string; average: number; count: number }>;
  percentiles: {
    p25: number;
    p50: number;
    p75: number;
    p90: number;
    p95: number;
  };
}

export interface SelectionFieldAnalyticsData {
  /** `value` is the stored answer when it differs from the label (Yes/No custom labels). */
  options: Array<{ option: string; count: number; percentage: number; value?: string | null }>;
  trend: Array<{
    date: string;
    options: Array<{ option: string; count: number }>;
  }>;
  topOption: string;
  responseDistribution: string;
}

export interface CheckboxFieldAnalyticsData {
  individualOptions: Array<{
    option: string;
    count: number;
    percentage: number;
  }>;
  combinations: Array<{
    combination: string[];
    count: number;
    percentage: number;
  }>;
  averageSelections: number;
  selectionDistribution: Array<{
    selectionCount: number;
    responseCount: number;
    percentage: number;
  }>;
  correlations: Array<{
    option1: string;
    option2: string;
    correlation: number;
  }>;
}

export interface DateFieldAnalyticsData {
  earliestDate: string;
  latestDate: string;
  mostCommonDate: string;
  dateDistribution: Array<{ date: string; count: number }>;
  weekdayDistribution: Array<{
    weekday: string;
    count: number;
    percentage: number;
  }>;
  monthlyDistribution: Array<{
    month: string;
    count: number;
    percentage: number;
  }>;
  seasonalPatterns: Array<{
    season: string;
    count: number;
    percentage: number;
  }>;
}

export interface EmailFieldAnalyticsData {
  validEmails: number;
  invalidEmails: number;
  validationRate: number;
  domains: Array<{ domain: string; count: number; percentage: number }>;
  topLevelDomains: Array<{ tld: string; count: number; percentage: number }>;
  corporateVsPersonal: { corporate: number; personal: number; unknown: number };
  popularProviders: Array<{
    provider: string;
    count: number;
    percentage: number;
  }>;
}

export interface UploadedFileSummaryData {
  key: string;
  responseId: string;
  submittedAt: string;
  originalName: string;
  size: number | null;
  mimeType: string | null;
}

export interface FileUploadFieldAnalyticsData {
  totalFilesUploaded: number;
  averageFilesPerResponse: number;
  extensionDistribution: Array<{
    extension: string;
    count: number;
    percentage: number;
  }>;
  responsesWithFiles: number;
  responsesWithoutFiles: number;
  totalBytes: number;
  averageFileSize: number;
  filesWithKnownSize: number;
  largestFile: UploadedFileSummaryData | null;
  sizeDistribution: Array<{ bucket: string; count: number; percentage: number }>;
  categoryDistribution: Array<{
    category: string;
    count: number;
    bytes: number;
    percentage: number;
  }>;
  filesPerResponseDistribution: Array<{
    fileCount: number;
    responseCount: number;
    percentage: number;
  }>;
  uploadTrend: Array<{ date: string; files: number; bytes: number }>;
  recentFiles: UploadedFileSummaryData[];
  limits: {
    maxFileSizeMb: number;
    maxFiles: number;
    allowedMimeTypes: string[];
    maxFilesInSingleResponse: number;
    filesNearSizeLimit: number;
    responsesAtFileLimit: number;
    filesOutsideAllowedTypes: number;
  };
}

export interface AllFieldsAnalyticsData {
  formId: string;
  /** Responses matching every filter and the date range. */
  totalResponses: number;
  /** All responses, ignoring filters and range. */
  overallResponses: number;
  fields: FieldAnalyticsData[];
}

/** Cross-filters and date range sent with the analytics queries. Keep the object referentially stable. */
export interface AnalyticsScopeVariables {
  filters?: Array<{ fieldId: string; operator: string; values?: string[]; value?: string }>;
  dateRange?: { from: string; to: string } | null;
}

export const GET_ANALYTICS_RESPONSE_COUNT: TypedDocumentNode<any, any> = gql`
  query GetAnalyticsResponseCount($formId: ID!, $filters: [ResponseFilterInput!], $dateRange: DateRangeInput) {
    analyticsResponseCount(formId: $formId, filters: $filters, dateRange: $dateRange)
  }
`;

// Hook for single field analytics
export const useFieldAnalytics = (formId: string, fieldId: string, scope?: AnalyticsScopeVariables) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_FIELD_ANALYTICS, {
    variables: { formId, fieldId, filters: scope?.filters, dateRange: scope?.dateRange },
    skip: !formId || !fieldId,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network', // Always fetch fresh data; cache serves stale data immediately
  });

  // Performance monitoring
  const { startDataFetch, endDataFetch, markLoadComplete } =
    usePerformanceMonitor({
      componentName: `FieldAnalytics-${fieldId}`,
      enableLogging: false, // Disable to reduce console spam
      trackDataFetching: true,
    });

  // Track data fetch performance
  useEffect(() => {
    if (loading) {
      startDataFetch();
    } else {
      endDataFetch();
      if (data) {
        markLoadComplete();
      }
    }
  }, [loading, data, startDataFetch, endDataFetch, markLoadComplete]);

  // Returns the refetch promise so callers (the live Insights safety-net poll) can tell success from failure.
  const refreshData = useCallback((): Promise<unknown> => {
    return refetch ? Promise.resolve(refetch()) : Promise.resolve();
  }, [refetch]);

  return {
    // While a filter change reloads, keep showing this question's previous numbers instead of blanking
    data: (data?.fieldAnalytics ??
      (previousData?.fieldAnalytics?.fieldId === fieldId ? previousData.fieldAnalytics : null)) as FieldAnalyticsData | null,
    loading,
    error,
    refreshData,
  };
};

// Hook for all fields analytics
export const useAllFieldsAnalytics = (formId: string, scope?: AnalyticsScopeVariables) => {
  const { data, previousData, loading, error, refetch } = useQuery(GET_ALL_FIELDS_ANALYTICS, {
    variables: { formId, filters: scope?.filters, dateRange: scope?.dateRange },
    skip: !formId,
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network', // Always fetch fresh data; cache serves stale data immediately
  });

  // Performance monitoring
  const { startDataFetch, endDataFetch, markLoadComplete } =
    usePerformanceMonitor({
      componentName: 'AllFieldsAnalytics',
      enableLogging: false, // Disable to reduce console spam
      trackDataFetching: true,
    });

  // Track data fetch performance
  useEffect(() => {
    if (loading) {
      startDataFetch();
    } else {
      endDataFetch();
      if (data) {
        markLoadComplete();
      }
    }
  }, [loading, data, startDataFetch, endDataFetch, markLoadComplete]);

  // Returns the refetch promise so callers (the live Insights safety-net poll) can tell success from failure.
  const refreshData = useCallback((): Promise<unknown> => {
    return refetch ? Promise.resolve(refetch()) : Promise.resolve();
  }, [refetch]);

  return {
    // Keep the previous numbers on screen while a filter / range change reloads, so the board never blanks
    data: (data?.allFieldsAnalytics ??
      // previousData may belong to another form (formId changed): only reuse it for the same form
      (previousData?.allFieldsAnalytics?.formId === formId ? previousData.allFieldsAnalytics : null)) as AllFieldsAnalyticsData | null,
    /** True only while there is nothing to show yet. */
    loading: loading && !data && previousData?.allFieldsAnalytics?.formId !== formId,
    /** True during any in-flight load, including refreshes behind existing numbers. */
    fetching: loading,
    error,
    refreshData,
  };
};

// Hook for managing field selection and analytics display
export interface FieldAnalyticsCacheStats {
  hitRatio: number;
  totalEntries: number;
  expiredEntries: number;
  memoryUsageFormatted: string;
}

export const useFieldAnalyticsCacheStats = () => {
  const monitor = usePerformanceMonitor({
    componentName: 'useFieldAnalyticsCacheStats',
    trackDataFetching: false,
  });

  const [stats, setStats] = useState<FieldAnalyticsCacheStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    monitor.startDataFetch();

    try {
      // Placeholder implementation: replace with real analytics cache stats once available.
      setStats({
        hitRatio: 0,
        totalEntries: 0,
        expiredEntries: 0,
        memoryUsageFormatted: '0 KB',
      });
      monitor.markLoadComplete();
    } catch (err) {
      setError(err as Error);
    } finally {
      monitor.endDataFetch();
      setLoading(false);
    }
  }, [monitor]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  return {
    stats,
    loading,
    error,
    refreshStats: loadStats,
  };
};

export const useFieldAnalyticsManager = (formId: string, scope?: AnalyticsScopeVariables) => {
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);

  const allFieldsQuery = useAllFieldsAnalytics(formId, scope);
  const fieldQuery = useFieldAnalytics(formId, selectedFieldId || '', scope);

  const selectField = useCallback((fieldId: string) => {
    setSelectedFieldId(fieldId);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedFieldId(null);
  }, []);

  const availableFields = allFieldsQuery.data?.fields || [];
  const selectedField = fieldQuery.data;

  const refreshAll = useCallback((): Promise<unknown> => {
    const runs = [allFieldsQuery.refreshData()];
    if (selectedFieldId) {
      runs.push(fieldQuery.refreshData());
    }
    return Promise.all(runs);
  }, [allFieldsQuery.refreshData, fieldQuery.refreshData, selectedFieldId]);

  return {
    // All fields data
    allFields: availableFields,
    allFieldsLoading: allFieldsQuery.loading,
    allFieldsError: allFieldsQuery.error,
    totalResponses: allFieldsQuery.data?.totalResponses || 0,
    overallResponses: allFieldsQuery.data?.overallResponses ?? allFieldsQuery.data?.totalResponses ?? 0,
    /** A scope change (or refresh) is loading behind numbers that are still shown. */
    updating: allFieldsQuery.fetching,

    // Selected field data
    selectedFieldId,
    selectedField,
    selectedFieldLoading: fieldQuery.loading,
    selectedFieldError: fieldQuery.error,

    // Actions
    selectField,
    clearSelection,
    refreshAll,

    // Loading states
    loading:
      allFieldsQuery.loading || (selectedFieldId ? fieldQuery.loading : false),
    error: allFieldsQuery.error || fieldQuery.error,
  };
};
