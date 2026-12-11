import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { analyticsService, analyticsInternals, generateDateRange } from '../analyticsService.js';
import {
  formViewAnalyticsRepository,
  formSubmissionAnalyticsRepository,
} from '../../repositories/index.js';
import { logger } from '../../lib/logger.js';

// Mock repositories
vi.mock('../../repositories/index.js');

// Mock external dependencies
vi.mock('ua-parser-js', () => ({
  UAParser: vi.fn().mockImplementation(() => ({
    getResult: () => ({
      os: { name: 'Windows' },
      browser: { name: 'Chrome', version: '120.0.0' },
    }),
  })),
}));

vi.mock('i18n-iso-countries', () => ({
  default: {
    registerLocale: vi.fn(),
    alpha2ToAlpha3: vi.fn((code) => {
      const map: Record<string, string> = {
        US: 'USA',
        CA: 'CAN',
        GB: 'GBR',
        FR: 'FRA',
        IN: 'IND',
      };
      return map[code] || null;
    }),
    getName: vi.fn((code) => {
      const map: Record<string, string> = {
        USA: 'United States',
        CAN: 'Canada',
        GBR: 'United Kingdom',
        IND: 'India',
      };
      return map[code] || code;
    }),
  },
}));

vi.mock('countries-and-timezones', () => ({
  getTimezone: vi.fn((tz) => {
    const timezones: Record<string, { countries: string[] }> = {
      'America/New_York': { countries: ['US'] },
      'America/Toronto': { countries: ['CA'] },
      'Europe/London': { countries: ['GB'] },
    };
    return timezones[tz] || null;
  }),
}));

describe('Analytics Service', () => {
  const mockAnalyticsData = {
    formId: 'form-123',
    sessionId: 'session-123',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    timezone: 'America/New_York',
    language: 'en-US',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(logger, 'info').mockImplementation(() => {});
    vi.spyOn(logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('trackFormView', () => {
    it('should track form view with complete analytics data', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView(mockAnalyticsData);

      const call = vi.mocked(formViewAnalyticsRepository.createViewEvent).mock.calls[0][0];
      expect(call).toMatchObject({
        formId: 'form-123',
        sessionId: 'session-123',
        countryCode: 'USA',
        timezone: 'America/New_York',
        language: 'en-US',
      });
      expect(call.id).toBeDefined();
      expect(call.viewedAt).toBeInstanceOf(Date);
    });

    it('should track form view with IP geolocation', async () => {
      vi.spyOn(analyticsInternals, 'getGeolocationFromIP').mockResolvedValueOnce({
        countryCode: 'USA',
      });
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView(mockAnalyticsData, '192.168.1.1');

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({ countryCode: 'USA' })
      );
    });

    it('should detect country from language when available', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);
      const dataWithLanguage = {
        ...mockAnalyticsData,
        language: 'en-US',
        timezone: undefined,
      };

      await analyticsService.trackFormView(dataWithLanguage);

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: 'USA',
          language: 'en-US',
        })
      );
    });

    it('should detect country from timezone when language unavailable', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);
      const dataWithTimezone = {
        ...mockAnalyticsData,
        language: undefined,
        timezone: 'America/Toronto',
      };

      await analyticsService.trackFormView(dataWithTimezone);

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: 'CAN',
          timezone: 'America/Toronto',
        })
      );
    });

    it('should handle missing country detection gracefully', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);
      const dataWithoutLocation = {
        ...mockAnalyticsData,
        language: undefined,
        timezone: undefined,
      };

      await analyticsService.trackFormView(dataWithoutLocation);

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: null,
        })
      );
    });

    it('should parse user agent and call repository', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView(mockAnalyticsData);

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalled();
      const call = vi.mocked(formViewAnalyticsRepository.createViewEvent).mock.calls[0][0];
      expect(call.userAgent).toBe(mockAnalyticsData.userAgent);
    });

    it('should prioritize edge visitor geo data when provided', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView({
        ...mockAnalyticsData,
        visitorGeo: {
          city: 'Chennai',
          country: 'IN',
          region: 'Tamil Nadu',
          regionCode: 'TN',
          longitude: '80.27847',
          latitude: '13.08784',
        },
      });

      const call = vi.mocked(formViewAnalyticsRepository.createViewEvent).mock.calls[0][0];
      expect(call).toMatchObject({
        countryCode: 'IND',
        countryAlpha2: 'IN',
        region: 'Tamil Nadu',
        regionCode: 'TN',
        city: 'Chennai',
        longitude: 80.27847,
        latitude: 13.08784,
      });
    });

    it('should not throw error if tracking fails', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockRejectedValue(
        new Error('Database error')
      );

      await expect(analyticsService.trackFormView(mockAnalyticsData)).resolves.not.toThrow();
      expect(logger.error).toHaveBeenCalledWith(
        'Error tracking form view analytics:',
        expect.any(Error)
      );
    });

    it('should generate unique analytics IDs', async () => {
      const calls: any[] = [];
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockImplementation(
        async (data: any) => {
          calls.push(data.id);
          return {} as any;
        }
      );

      await analyticsService.trackFormView(mockAnalyticsData);
      await analyticsService.trackFormView(mockAnalyticsData);

      expect(calls).toHaveLength(2);
      expect(calls[0]).not.toBe(calls[1]);
    });

    it('should handle errors in country detection from language', async () => {
      const countriesMock = await import('i18n-iso-countries');
      vi.mocked(countriesMock.default.alpha2ToAlpha3).mockImplementationOnce(() => {
        throw new Error('Country lookup error');
      });
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      const dataWithLanguage = {
        ...mockAnalyticsData,
        language: 'en-US',
        timezone: undefined, // Remove timezone so it can't fall back to timezone detection
      };

      await analyticsService.trackFormView(dataWithLanguage);

      expect(logger.error).toHaveBeenCalledWith(
        'Error parsing country from language:',
        expect.any(Error)
      );
      // The country may still be detected from other sources, just verify error was logged
    });

    it('should handle errors in country detection from timezone', async () => {
      const ct = await import('countries-and-timezones');
      vi.mocked(ct.getTimezone).mockImplementationOnce(() => {
        throw new Error('Timezone lookup error');
      });
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      const dataWithTimezone = {
        ...mockAnalyticsData,
        language: undefined,
        timezone: 'America/Toronto',
      };

      await analyticsService.trackFormView(dataWithTimezone);

      expect(logger.error).toHaveBeenCalledWith(
        'Error parsing country from timezone:',
        expect.any(Error)
      );
      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: null,
        })
      );
    });

    it('should log and continue when IP geolocation lookup fails', async () => {
      vi.spyOn(analyticsInternals, 'getGeolocationFromIP').mockRejectedValueOnce(new Error('geo fail'));
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView(mockAnalyticsData, '10.0.0.1');

      expect(logger.error).toHaveBeenCalledWith(
        'Error getting geolocation from IP:',
        expect.any(Error)
      );
      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalled();
    });

    it('should handle errors in getting country name from code', async () => {
      const countriesMock = await import('i18n-iso-countries');
      vi.mocked(countriesMock.default.getName).mockImplementationOnce(() => {
        throw new Error('Country name lookup error');
      });

      vi.mocked(formViewAnalyticsRepository.count).mockResolvedValue(10);
      vi.mocked(formViewAnalyticsRepository.countDistinctSessions).mockResolvedValue(1);
      vi.mocked(formViewAnalyticsRepository.getDailyViewStats).mockResolvedValue([]);
      vi.mocked(formViewAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 10 } }] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        // Form Embed v1 — getFormAnalytics also groups by embedContext and
        // then embedHost, so the ordered chain has two more calls.
        .mockResolvedValueOnce([{ embedContext: null, _count: { _all: 1 } }] as any)
        .mockResolvedValueOnce([] as any);

      // getCountryNameFromCode catches errors internally — analytics still returns successfully
      const result = await analyticsService.getFormAnalytics('form-123');
      expect(result.totalViews).toBe(10);

      // The country name error is logged internally by getCountryNameFromCode
      expect(logger.error).toHaveBeenCalledWith(
        'Error getting country name from code:',
        expect.any(Error)
      );
    });
  });

  describe('updateFormStartTime', () => {
    it('should update form start time', async () => {
      vi.mocked(formViewAnalyticsRepository.updateSessionMetrics).mockResolvedValue({} as any);
      const startTime = new Date('2024-01-01T10:00:00Z');

      await analyticsService.updateFormStartTime({
        formId: 'form-123',
        sessionId: 'session-123',
        startedAt: startTime.toISOString(),
      });

      expect(formViewAnalyticsRepository.updateSessionMetrics).toHaveBeenCalledWith(
        {
          formId: 'form-123',
          sessionId: 'session-123',
          startedAt: null,
        },
        {
          startedAt: startTime,
        }
      );
    });

    it('should not throw error if update fails', async () => {
      vi.mocked(formViewAnalyticsRepository.updateSessionMetrics).mockRejectedValue(
        new Error('Database error')
      );

      await expect(
        analyticsService.updateFormStartTime({
          formId: 'form-123',
          sessionId: 'session-123',
          startedAt: new Date().toISOString(),
        })
      ).resolves.not.toThrow();

      expect(logger.error).toHaveBeenCalledWith(
        'Error updating form start time:',
        expect.any(Error)
      );
    });
  });

  describe('trackFormSubmission', () => {
    it('should track form submission with completion time', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mockResolvedValue(
        {} as any
      );
      vi.mocked(formViewAnalyticsRepository.updateSessionMetrics).mockResolvedValue({} as any);

      await analyticsService.trackFormSubmission({
        ...mockAnalyticsData,
        responseId: 'response-123',
        completionTimeSeconds: 120,
      });

      const call = vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mock.calls[0][0];
      expect(call).toMatchObject({
        formId: 'form-123',
        responseId: 'response-123',
        completionTimeSeconds: 120,
      });
    });


    it('should track submission without completion time', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mockResolvedValue(
        {} as any
      );

      await analyticsService.trackFormSubmission({
        ...mockAnalyticsData,
        responseId: 'response-123',
      });

      const call = vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mock.calls[0][0];
      expect(call.responseId).toBe('response-123');
      expect(call.completionTimeSeconds).toBeNull();
    });

    it('should include edge visitor geo data for submissions when available', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mockResolvedValue(
        {} as any
      );

      await analyticsService.trackFormSubmission({
        ...mockAnalyticsData,
        responseId: 'response-123',
        visitorGeo: {
          country: 'IN',
          city: 'Chennai',
          region: 'Tamil Nadu',
          regionCode: 'TN',
          longitude: '80.27847',
          latitude: '13.08784',
        }
      });

      const call = vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mock.calls[0][0];

      expect(call).toMatchObject({
        countryCode: 'IND',
        countryAlpha2: 'IN',
        region: 'Tamil Nadu',
        regionCode: 'TN',
        city: 'Chennai',
        longitude: 80.27847,
        latitude: 13.08784,
      });
    });

    it('should not throw error if tracking fails', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.createSubmissionEvent).mockRejectedValue(
        new Error('Database error')
      );

      await expect(
        analyticsService.trackFormSubmission({
          ...mockAnalyticsData,
          responseId: 'response-123',
        })
      ).resolves.not.toThrow();

      expect(logger.error).toHaveBeenCalledWith(
        'Error tracking form submission analytics:',
        expect.any(Error)
      );
    });
  });



  describe('getFormAnalytics', () => {
    it('should return analytics data for a form', async () => {
      vi.mocked(formViewAnalyticsRepository.count).mockResolvedValue(2);
      vi.mocked(formViewAnalyticsRepository.countDistinctSessions).mockResolvedValue(2);
      vi.mocked(formViewAnalyticsRepository.getDailyViewStats).mockResolvedValue([
        { date: '2024-01-01', views: 1, sessions: 1 },
        { date: '2024-01-02', views: 1, sessions: 1 },
      ]);

      vi.mocked(formViewAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([{ region: 'California', regionCode: 'CA', countryAlpha2: 'US', _count: { region: 1 } }] as any)
        .mockResolvedValueOnce([{ city: 'San Francisco', region: 'California', countryAlpha2: 'US', _count: { city: 1 } }] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any)
        // Form Embed v1 — getFormAnalytics also groups by embedContext and
        // then embedHost, so the ordered chain has two more calls.
        .mockResolvedValueOnce([{ embedContext: null, _count: { _all: 1 } }] as any)
        .mockResolvedValueOnce([] as any);

      const result = await analyticsService.getFormAnalytics('form-123');

      expect(result.totalViews).toBe(2);
      expect(result.uniqueSessions).toBe(2);
      expect(result.topCountries).toBeDefined();
      expect(result.topOperatingSystems).toBeDefined();
      expect(result.topBrowsers).toBeDefined();
    });

    it('should handle time range filtering', async () => {
      vi.mocked(formViewAnalyticsRepository.count).mockResolvedValue(5);
      vi.mocked(formViewAnalyticsRepository.countDistinctSessions).mockResolvedValue(1);
      vi.mocked(formViewAnalyticsRepository.getDailyViewStats).mockResolvedValue([
        { date: '2024-01-01', views: 1, sessions: 1 },
      ]);

      vi.mocked(formViewAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([{ region: 'California', regionCode: 'CA', countryAlpha2: 'US', _count: { region: 1 } }] as any)
        .mockResolvedValueOnce([{ city: 'San Francisco', region: 'California', countryAlpha2: 'US', _count: { city: 1 } }] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any)
        // Form Embed v1 — getFormAnalytics also groups by embedContext and
        // then embedHost, so the ordered chain has two more calls.
        .mockResolvedValueOnce([{ embedContext: null, _count: { _all: 1 } }] as any)
        .mockResolvedValueOnce([] as any);

      const timeRange = {
        start: new Date('2024-01-01'),
        end: new Date('2024-01-31'),
      };

      const result = await analyticsService.getFormAnalytics('form-123', timeRange);

      expect(result.totalViews).toBe(5);
      expect(result.viewsOverTime).toBeDefined();
    });

    it('folds views with no embed context into "direct" and reports embedding hosts', async () => {
      vi.mocked(formViewAnalyticsRepository.count).mockResolvedValue(10);
      vi.mocked(formViewAnalyticsRepository.countDistinctSessions).mockResolvedValue(10);
      vi.mocked(formViewAnalyticsRepository.getDailyViewStats).mockResolvedValue([]);

      vi.mocked(formViewAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        // NULL is every row recorded before this feature existed, plus every
        // non-embedded view. Both mean "the hosted page", so they must land in
        // the same bucket as an explicit 'direct' rather than a second one.
        .mockResolvedValueOnce([
          { embedContext: null, _count: { _all: 6 } },
          { embedContext: 'direct', _count: { _all: 1 } },
          { embedContext: 'inline', _count: { _all: 3 } },
        ] as any)
        .mockResolvedValueOnce([
          { embedHost: 'example.com', _count: { embedHost: 3 } },
        ] as any);

      const result = await analyticsService.getFormAnalytics('form-123');

      expect(result.trafficSources).toEqual([
        { context: 'direct', count: 7, percentage: 70 },
        { context: 'inline', count: 3, percentage: 30 },
      ]);
      expect(result.topEmbedHosts).toEqual([
        { host: 'example.com', count: 3, percentage: 30 },
      ]);
    });

    it('should handle errors gracefully', async () => {
      vi.mocked(formViewAnalyticsRepository.count).mockRejectedValue(
        new Error('Database error')
      );

      await expect(analyticsService.getFormAnalytics('form-123')).rejects.toThrow(
        'Failed to fetch analytics data'
      );
    });
  });

  describe('getFormSubmissionAnalytics', () => {
    it('should return submission analytics for a form', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockResolvedValue(10);
      vi.mocked(formSubmissionAnalyticsRepository.countDistinctSessions).mockResolvedValue(2);
      vi.mocked(formSubmissionAnalyticsRepository.getDailySubmissionStats).mockResolvedValue([
        { date: '2024-01-01', submissions: 1, sessions: 1 },
      ]);

      vi.mocked(formSubmissionAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([{ region: 'California', regionCode: 'CA', countryAlpha2: 'US', _count: { region: 1 } }] as any)
        .mockResolvedValueOnce([{ city: 'San Francisco', region: 'California', countryAlpha2: 'US', _count: { city: 1 } }] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any);

      // P2-05: mock the SQL percentile query result
      vi.mocked(formSubmissionAnalyticsRepository.getCompletionTimePercentiles).mockResolvedValue(
        { p50: 120, p75: 120, p90: 120, p95: 120, avg: 120, total: BigInt(1) } as any
      );

      vi.mocked(formSubmissionAnalyticsRepository.findMany).mockResolvedValue([
        { completionTimeSeconds: 120 },
      ] as any);

      const result = await analyticsService.getFormSubmissionAnalytics('form-123');

      expect(result.totalSubmissions).toBe(10);
      expect(result.uniqueSessions).toBe(2);
      expect(result.averageCompletionTime).toBeDefined();
    });

    it('should calculate completion time statistics', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockResolvedValue(5);
      vi.mocked(formSubmissionAnalyticsRepository.countDistinctSessions).mockResolvedValue(1);
      vi.mocked(formSubmissionAnalyticsRepository.getDailySubmissionStats).mockResolvedValue([
        { date: '2024-01-01', submissions: 1, sessions: 1 },
      ]);

      vi.mocked(formSubmissionAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any);

      // P2-05: mock the SQL percentile query — avg of [60, 120, 180] = 120
      vi.mocked(formSubmissionAnalyticsRepository.getCompletionTimePercentiles).mockResolvedValue(
        { p50: 120, p75: 150, p90: 162, p95: 171, avg: 120, total: BigInt(3) } as any
      );

      vi.mocked(formSubmissionAnalyticsRepository.findMany).mockResolvedValue([
        { completionTimeSeconds: 60 },
        { completionTimeSeconds: 120 },
        { completionTimeSeconds: 180 },
      ] as any);

      const result = await analyticsService.getFormSubmissionAnalytics('form-123');

      expect(result.averageCompletionTime).toBe(120);
      expect(result.completionTimePercentiles).toBeDefined();
    });

    it('should handle errors gracefully', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockRejectedValue(
        new Error('Database error')
      );

      await expect(
        analyticsService.getFormSubmissionAnalytics('form-123')
      ).rejects.toThrow('Failed to fetch submission analytics data');
    });

    it('should fill missing dates when timeRange is provided', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockResolvedValue(3);
      vi.mocked(formSubmissionAnalyticsRepository.countDistinctSessions).mockResolvedValue(1);
      vi.mocked(formSubmissionAnalyticsRepository.getDailySubmissionStats).mockResolvedValue([
        { date: '2024-01-01', submissions: 1, sessions: 1 },
        { date: '2024-01-03', submissions: 1, sessions: 1 },
      ]);

      vi.mocked(formSubmissionAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any);

      vi.mocked(formSubmissionAnalyticsRepository.findMany).mockResolvedValue([
        { completionTimeSeconds: 60 },
      ] as any);

      const result = await analyticsService.getFormSubmissionAnalytics('form-123', {
        start: new Date('2024-01-01'),
        end: new Date('2024-01-03'),
      });

      // Should have 3 entries (Jan 1, 2, 3) with Jan 2 filled with zeros
      expect(result.submissionsOverTime).toHaveLength(3);
      expect(result.submissionsOverTime[0].date).toBe('2024-01-01');
      expect(result.submissionsOverTime[1].date).toBe('2024-01-02');
      expect(result.submissionsOverTime[1].submissions).toBe(0);
      expect(result.submissionsOverTime[1].sessions).toBe(0);
      expect(result.submissionsOverTime[2].date).toBe('2024-01-03');
    });

    it('should not fill dates when timeRange is not provided', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockResolvedValue(2);
      vi.mocked(formSubmissionAnalyticsRepository.countDistinctSessions).mockResolvedValue(1);
      vi.mocked(formSubmissionAnalyticsRepository.getDailySubmissionStats).mockResolvedValue([
        { date: '2024-01-01', submissions: 1, sessions: 1 },
        { date: '2024-01-03', submissions: 1, sessions: 1 },
      ]);

      vi.mocked(formSubmissionAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([{ countryCode: 'USA', _count: { countryCode: 1 } }] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([{ operatingSystem: 'Windows', _count: { operatingSystem: 1 } }] as any)
        .mockResolvedValueOnce([{ browser: 'Chrome', _count: { browser: 1 } }] as any);

      vi.mocked(formSubmissionAnalyticsRepository.findMany).mockResolvedValue([
        { completionTimeSeconds: 60 },
      ] as any);

      const result = await analyticsService.getFormSubmissionAnalytics('form-123');

      // Should have only 2 entries (no filling)
      expect(result.submissionsOverTime).toHaveLength(2);
      expect(result.submissionsOverTime[0].date).toBe('2024-01-01');
      expect(result.submissionsOverTime[1].date).toBe('2024-01-03');
    });

    it('should handle empty submissions when timeRange is provided', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.count).mockResolvedValue(0);
      vi.mocked(formSubmissionAnalyticsRepository.countDistinctSessions).mockResolvedValue(0);
      vi.mocked(formSubmissionAnalyticsRepository.getDailySubmissionStats).mockResolvedValue([]);

      vi.mocked(formSubmissionAnalyticsRepository.groupBy)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([] as any);

      vi.mocked(formSubmissionAnalyticsRepository.findMany).mockResolvedValue([] as any);

      const result = await analyticsService.getFormSubmissionAnalytics('form-123', {
        start: new Date('2024-01-01'),
        end: new Date('2024-01-03'),
      });

      // Should have empty submissionsOverTime when no data exists
      expect(result.submissionsOverTime).toHaveLength(0);
      expect(result.totalSubmissions).toBe(0);
    });
  });

  describe('Country detection fallback logic', () => {
    it('should use language when IP and timezone unavailable', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView({
        ...mockAnalyticsData,
        timezone: undefined,
        language: 'fr-FR',
      });

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: 'FRA',
        })
      );
    });

    it('should use timezone when language is invalid', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView({
        ...mockAnalyticsData,
        timezone: 'Europe/London',
        language: 'invalid',
      });

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: 'GBR',
        })
      );
    });

    it('should return null when all detection methods fail', async () => {
      vi.mocked(formViewAnalyticsRepository.createViewEvent).mockResolvedValue({} as any);

      await analyticsService.trackFormView({
        ...mockAnalyticsData,
        timezone: 'Invalid/Timezone',
        language: 'invalid',
      });

      expect(formViewAnalyticsRepository.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          countryCode: null,
        })
      );
    });
  });

  describe('getDashboardViewCounts', () => {
    it('returns total/thisWeek/lastWeek view counts', async () => {
      vi.mocked(formViewAnalyticsRepository.count)
        .mockResolvedValueOnce(100)
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(5);

      const result = await analyticsService.getDashboardViewCounts('form-123', {
        weekAgo: new Date('2026-05-24'),
        twoWeeksAgo: new Date('2026-05-17'),
      });

      expect(result).toEqual({ total: 100, thisWeek: 10, lastWeek: 5 });
    });
  });

  describe('getAverageCompletionTime', () => {
    it('returns the SQL-computed average as a number', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.getAverageCompletionTime).mockResolvedValue(150);

      const result = await analyticsService.getAverageCompletionTime('form-123');

      expect(result).toBe(150);
    });

    it('returns null when there is no completion-time data', async () => {
      vi.mocked(formSubmissionAnalyticsRepository.getAverageCompletionTime).mockResolvedValue(null);

      const result = await analyticsService.getAverageCompletionTime('form-123');

      expect(result).toBeNull();
    });
  });

  describe('getOrgDailyUsage', () => {
    const orgId = 'org-abc';
    const periodStart = new Date('2026-06-01T00:00:00Z');
    const periodEnd = new Date('2026-06-30T23:59:59Z');

    it('returns merged daily views and submissions sorted by date', async () => {
      vi.mocked(formViewAnalyticsRepository.getOrgDailyViewCounts).mockResolvedValue([
        { date: new Date('2026-06-01T00:00:00Z'), views: BigInt(5) },
        { date: new Date('2026-06-03T00:00:00Z'), views: BigInt(2) },
      ]);
      vi.mocked(formSubmissionAnalyticsRepository.getOrgDailySubmissionCounts).mockResolvedValue([
        { date: new Date('2026-06-01T00:00:00Z'), submissions: BigInt(3) },
        { date: new Date('2026-06-04T00:00:00Z'), submissions: BigInt(1) },
      ]);

      const result = await analyticsService.getOrgDailyUsage(orgId, periodStart, periodEnd);

      expect(result).toEqual([
        { date: '2026-06-01', views: 5, submissions: 3 },
        { date: '2026-06-03', views: 2, submissions: 0 },
        { date: '2026-06-04', views: 0, submissions: 1 },
      ]);
    });

    it('returns empty array when no data exists', async () => {
      vi.mocked(formViewAnalyticsRepository.getOrgDailyViewCounts).mockResolvedValue([]);
      vi.mocked(formSubmissionAnalyticsRepository.getOrgDailySubmissionCounts).mockResolvedValue([]);

      const result = await analyticsService.getOrgDailyUsage(orgId, periodStart, periodEnd);

      expect(result).toEqual([]);
    });

    it('throws when the underlying repository query fails', async () => {
      vi.mocked(formViewAnalyticsRepository.getOrgDailyViewCounts).mockRejectedValue(new Error('DB error'));
      vi.mocked(formSubmissionAnalyticsRepository.getOrgDailySubmissionCounts).mockResolvedValue([]);

      await expect(
        analyticsService.getOrgDailyUsage(orgId, periodStart, periodEnd)
      ).rejects.toThrow('Failed to fetch org daily usage data');
    });
  });

});

describe('generateDateRange', () => {
  it('includes every UTC day the window touches, even when it does not start at UTC midnight (local-day window in UTC+5:30)', () => {
    // 7 local days Nov 30 - Dec 6 in IST = 2026-11-29T18:30Z .. 2026-12-06T18:29:59.999Z
    const days = generateDateRange(new Date('2026-11-29T18:30:00.000Z'), new Date('2026-12-06T18:29:59.999Z'));
    expect(days[0]).toBe('2026-11-29');
    expect(days[days.length - 1]).toBe('2026-12-06');
    expect(days).toHaveLength(8);
  });

  it('returns one day for a window inside a single UTC day', () => {
    expect(generateDateRange(new Date('2026-12-06T01:00:00Z'), new Date('2026-12-06T23:00:00Z'))).toEqual(['2026-12-06']);
  });
});

describe('updateFurthestStep (card drop-off)', () => {
  it("only advances, and only the session's latest view row", async () => {
    vi.mocked(formViewAnalyticsRepository.findMany).mockResolvedValue([{ id: 'view-latest' }] as never);
    vi.mocked(formViewAnalyticsRepository.updateMany).mockResolvedValue({ count: 1 } as never);
    await analyticsService.updateFurthestStep({
      formId: 'f1', sessionId: 's-123456', stepKey: 'p1::b', stepIndex: 2, stepCount: 5,
    });
    expect(formViewAnalyticsRepository.findMany).toHaveBeenCalledWith({
      where: { formId: 'f1', sessionId: 's-123456' },
      orderBy: { viewedAt: 'desc' },
      take: 1,
      select: { id: true },
    });
    expect(formViewAnalyticsRepository.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'view-latest',
        OR: [{ furthestStepIndex: null }, { furthestStepIndex: { lt: 2 } }],
      },
      data: { furthestStepKey: 'p1::b', furthestStepIndex: 2, stepCount: 5 },
    });
  });

  it('does nothing when the session has no view row yet', async () => {
    vi.mocked(formViewAnalyticsRepository.findMany).mockResolvedValue([] as never);
    vi.mocked(formViewAnalyticsRepository.updateMany).mockClear();
    const count = await analyticsService.updateFurthestStep({
      formId: 'f1', sessionId: 's-123456', stepKey: 'p1::a', stepIndex: 0, stepCount: 5,
    });
    expect(count).toBe(0);
    expect(formViewAnalyticsRepository.updateMany).not.toHaveBeenCalled();
  });
});
