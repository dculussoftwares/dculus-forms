import { describe, it, expect } from 'vitest';
import { applyResponseFilters, ResponseFilter } from '../responseFilterService.js';

describe('Response Filter Service', () => {
  const mockResponses = [
    {
      id: 'resp-1',
      responseData: {
        'field-name': 'John Doe',
        'field-email': 'john@example.com',
        'field-age': '25',
        'field-date': '1704067200000',
        'field-tags': ['javascript', 'typescript'],
      },
    },
    {
      id: 'resp-2',
      data: {
        'field-name': 'Jane Smith',
        'field-email': 'jane@example.com',
        'field-age': '30',
        'field-date': '1706745600000',
      },
    },
    {
      id: 'resp-3',
      responseData: {
        'field-name': '',
        'field-email': 'empty@example.com',
        'field-age': '35',
      },
    },
  ];

  const createResponsesWithThrowingDate = () => [
    {
      id: 'resp-error',
      responseData: {
        'field-date': {
          valueOf: () => {
            throw new Error('date conversion failed');
          },
        },
      },
    },
  ];

  describe('applyResponseFilters', () => {
    it('should return all responses when no filters provided', () => {
      const result = applyResponseFilters(mockResponses, undefined);
      expect(result).toHaveLength(3);
    });

    it('should return all responses when empty filters array', () => {
      const result = applyResponseFilters(mockResponses, []);
      expect(result).toHaveLength(3);
    });

    it('should filter with IS_EMPTY operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'IS_EMPTY' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-3');
    });

    it('should filter with IS_NOT_EMPTY operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'IS_NOT_EMPTY' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toContain('resp-1');
      expect(result.map((r) => r.id)).toContain('resp-2');
    });

    it('should filter with EQUALS operator (case insensitive)', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'EQUALS', value: 'john doe' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with NOT_EQUALS operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'NOT_EQUALS', value: 'John Doe' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).not.toContain('resp-1');
    });

    it('should filter with CONTAINS operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-email', operator: 'CONTAINS', value: 'john' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with NOT_CONTAINS operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-email', operator: 'NOT_CONTAINS', value: 'john' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).not.toContain('resp-1');
    });

    it('should filter with STARTS_WITH operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'STARTS_WITH', value: 'john' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with ENDS_WITH operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'ENDS_WITH', value: 'smith' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-2');
    });

    it('should filter with GREATER_THAN operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'GREATER_THAN', value: '28' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toContain('resp-2');
      expect(result.map((r) => r.id)).toContain('resp-3');
    });

    it('should filter with LESS_THAN operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'LESS_THAN', value: '28' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with BETWEEN operator (min and max)', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-age',
          operator: 'BETWEEN',
          numberRange: { min: 26, max: 32 },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-2');
    });

    it('should filter with BETWEEN operator (only min)', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-age',
          operator: 'BETWEEN',
          numberRange: { min: 30 },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toContain('resp-2');
      expect(result.map((r) => r.id)).toContain('resp-3');
    });

    it('should filter with BETWEEN operator (only max)', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-age',
          operator: 'BETWEEN',
          numberRange: { max: 30 },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toContain('resp-1');
      expect(result.map((r) => r.id)).toContain('resp-2');
    });

    it('should filter with DATE_EQUALS operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_EQUALS',
          value: new Date(1704067200000).toISOString(),
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with DATE_BEFORE operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BEFORE',
          value: new Date(1706745600000).toISOString(),
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with DATE_AFTER operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_AFTER',
          value: new Date(1704067200000).toISOString(),
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-2');
    });

    it('should filter with DATE_BETWEEN operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BETWEEN',
          dateRange: {
            from: new Date(1704000000000).toISOString(),
            to: new Date(1705000000000).toISOString(),
          },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should filter with DATE_BETWEEN operator (only from)', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BETWEEN',
          dateRange: {
            from: new Date(1705000000000).toISOString(),
          },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-2');
    });

    it('should filter with DATE_BETWEEN operator (only to)', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BETWEEN',
          dateRange: {
            to: new Date(1705000000000).toISOString(),
          },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should handle DATE_EQUALS parsing errors gracefully', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_EQUALS', value: new Date().toISOString() },
      ];

      const result = applyResponseFilters(createResponsesWithThrowingDate(), filters);

      expect(result).toHaveLength(0);
    });

    it('should handle DATE_BEFORE parsing errors gracefully', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_BEFORE', value: new Date().toISOString() },
      ];

      const result = applyResponseFilters(createResponsesWithThrowingDate(), filters);

      expect(result).toHaveLength(0);
    });

    it('should handle DATE_AFTER parsing errors gracefully', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_AFTER', value: new Date().toISOString() },
      ];

      const result = applyResponseFilters(createResponsesWithThrowingDate(), filters);

      expect(result).toHaveLength(0);
    });

    it('should handle DATE_BETWEEN parsing errors gracefully', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BETWEEN',
          dateRange: { from: new Date().toISOString(), to: new Date().toISOString() },
        },
      ];

      const result = applyResponseFilters(createResponsesWithThrowingDate(), filters);

      expect(result).toHaveLength(0);
    });

    it('should return false when DATE_BETWEEN has invalid range boundaries', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-date',
          operator: 'DATE_BETWEEN',
          dateRange: { from: 'invalid-date' },
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(0);
    });

    it('should filter with IN operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-name',
          operator: 'IN',
          values: ['John Doe', 'Jane Smith'],
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toContain('resp-1');
      expect(result.map((r) => r.id)).toContain('resp-2');
    });

    it('should filter with NOT_IN operator', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: 'field-name',
          operator: 'NOT_IN',
          values: ['John Doe', 'Jane Smith'],
        },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-3');
    });

    it('should apply multiple filters with AND logic', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'GREATER_THAN', value: '20' },
        { fieldId: 'field-email', operator: 'CONTAINS', value: 'john' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1');
    });

    it('should handle both responseData and data properties', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-email', operator: 'CONTAINS', value: 'example.com' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(3);
    });

    it('should handle invalid number values gracefully', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'GREATER_THAN', value: '10' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(0);
    });

    it('should handle invalid date values gracefully', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_EQUALS', value: 'invalid-date' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      // Invalid dates should return false, so no results should match
      expect(result).toHaveLength(0);
    });

    it('should reject all responses for unknown operators', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'UNKNOWN_OPERATOR' as any },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(0);
    });

    it('should handle null field values', () => {
      const responsesWithNull = [
        {
          id: 'resp-4',
          responseData: {
            'field-name': null,
          },
        },
      ];

      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'IS_EMPTY' },
      ];

      const result = applyResponseFilters(responsesWithNull, filters);

      expect(result).toHaveLength(1);
    });

    it('should handle undefined field values', () => {
      const responsesWithUndefined = [
        {
          id: 'resp-5',
          responseData: {},
        },
      ];

      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'IS_EMPTY' },
      ];

      const result = applyResponseFilters(responsesWithUndefined, filters);

      expect(result).toHaveLength(1);
    });

    it('should filter with BETWEEN but no range specified', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'BETWEEN' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(0);
    });

    it('should filter with DATE_BETWEEN but no range specified', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_BETWEEN' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(0);
    });
  });

  describe('OR Logic', () => {
    it('should apply OR logic when filterLogic is OR', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'EQUALS', value: 'John Doe' },
        { fieldId: 'field-age', operator: 'EQUALS', value: '30' },
      ];

      const result = applyResponseFilters(mockResponses, filters, 'OR');

      // Should match resp-1 (John Doe) OR resp-2 (age 30)
      expect(result).toHaveLength(2);
      expect(result.find(r => r.id === 'resp-1')).toBeDefined();
      expect(result.find(r => r.id === 'resp-2')).toBeDefined();
    });

    it('should apply AND logic by default', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'EQUALS', value: 'John Doe' },
        { fieldId: 'field-age', operator: 'EQUALS', value: '30' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      // Should match NONE (John Doe AND age 30 don't exist on same response)
      expect(result).toHaveLength(0);
    });

    it('should handle OR logic with IS_EMPTY', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'IS_EMPTY' },
        { fieldId: 'field-email', operator: 'CONTAINS', value: 'john' },
      ];

      const result = applyResponseFilters(mockResponses, filters, 'OR');

      // Should match resp-3 (empty name) OR resp-1 (john email)
      expect(result).toHaveLength(2);
      expect(result.find(r => r.id === 'resp-1')).toBeDefined();
      expect(result.find(r => r.id === 'resp-3')).toBeDefined();
    });

    it('should handle OR logic with numeric comparisons', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'LESS_THAN', value: '26' },
        { fieldId: 'field-age', operator: 'GREATER_THAN', value: '32' },
      ];

      const result = applyResponseFilters(mockResponses, filters, 'OR');

      // Should match resp-1 (age 25) OR resp-3 (age 35)
      expect(result).toHaveLength(2);
      expect(result.find(r => r.id === 'resp-1')).toBeDefined();
      expect(result.find(r => r.id === 'resp-3')).toBeDefined();
    });

    it('should handle OR logic with array fields', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-tags', operator: 'CONTAINS', value: 'javascript' },
        { fieldId: 'field-name', operator: 'EQUALS', value: 'Jane Smith' },
      ];

      const result = applyResponseFilters(mockResponses, filters, 'OR');

      // Should match resp-1 (has javascript tag) OR resp-2 (Jane Smith)
      expect(result).toHaveLength(2);
      expect(result.find(r => r.id === 'resp-1')).toBeDefined();
      expect(result.find(r => r.id === 'resp-2')).toBeDefined();
    });

    it('should handle OR logic with IN operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-tags', operator: 'IN', values: ['javascript', 'python'] },
        { fieldId: 'field-age', operator: 'EQUALS', value: '30' },
      ];

      const result = applyResponseFilters(mockResponses, filters, 'OR');

      // Should match resp-1 (has javascript) OR resp-2 (age 30)
      expect(result).toHaveLength(2);
      expect(result.find(r => r.id === 'resp-1')).toBeDefined();
      expect(result.find(r => r.id === 'resp-2')).toBeDefined();
    });
  });

  describe('New Number Operators (>= and <=)', () => {
    it('should filter with GREATER_THAN_OR_EQUAL operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'GREATER_THAN_OR_EQUAL', value: '30' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.id)).toContain('resp-2'); // age 30
      expect(result.map(r => r.id)).toContain('resp-3'); // age 35
    });

    it('should filter with GREATER_THAN_OR_EQUAL including boundary', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'GREATER_THAN_OR_EQUAL', value: '25' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(3); // All responses have age >= 25
    });

    it('should filter with LESS_THAN_OR_EQUAL operator', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'LESS_THAN_OR_EQUAL', value: '30' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.id)).toContain('resp-1'); // age 25
      expect(result.map(r => r.id)).toContain('resp-2'); // age 30
    });

    it('should filter with LESS_THAN_OR_EQUAL including boundary', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'LESS_THAN_OR_EQUAL', value: '25' },
      ];

      const result = applyResponseFilters(mockResponses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-1'); // age 25
    });

    it('should return false for GREATER_THAN_OR_EQUAL with invalid value', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'GREATER_THAN_OR_EQUAL' },
      ];

      const result = applyResponseFilters(mockResponses, filters);
      expect(result).toHaveLength(0);
    });

    it('should return false for LESS_THAN_OR_EQUAL with invalid value', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-age', operator: 'LESS_THAN_OR_EQUAL' },
      ];

      const result = applyResponseFilters(mockResponses, filters);
      expect(result).toHaveLength(0);
    });
  });

  describe('New Date Operators (TODAY, LAST_N_DAYS)', () => {
    const createResponsesWithTodayDate = () => {
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const lastWeek = new Date(today);
      lastWeek.setDate(lastWeek.getDate() - 7);
      const twoWeeksAgo = new Date(today);
      twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);

      return [
        {
          id: 'resp-today',
          responseData: { 'field-date': today.getTime().toString() },
        },
        {
          id: 'resp-yesterday',
          responseData: { 'field-date': yesterday.getTime().toString() },
        },
        {
          id: 'resp-lastweek',
          responseData: { 'field-date': lastWeek.getTime().toString() },
        },
        {
          id: 'resp-twoweeksago',
          responseData: { 'field-date': twoWeeksAgo.getTime().toString() },
        },
      ];
    };

    it('should filter with DATE_TODAY operator', () => {
      const responses = createResponsesWithTodayDate();
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_TODAY' },
      ];

      const result = applyResponseFilters(responses, filters);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('resp-today');
    });

    it('should filter with DATE_LAST_N_DAYS operator (7 days)', () => {
      const responses = createResponsesWithTodayDate();
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_LAST_N_DAYS', value: '7' },
      ];

      const result = applyResponseFilters(responses, filters);

      // Should include today, yesterday, and last week (exactly 7 days ago)
      expect(result.length).toBeGreaterThanOrEqual(2);
      expect(result.find(r => r.id === 'resp-today')).toBeDefined();
      expect(result.find(r => r.id === 'resp-yesterday')).toBeDefined();
    });

    it('should filter with DATE_LAST_N_DAYS operator (default 7 days)', () => {
      const responses = createResponsesWithTodayDate();
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_LAST_N_DAYS' },
      ];

      const result = applyResponseFilters(responses, filters);

      // With default 7 days, should include recent responses
      expect(result.find(r => r.id === 'resp-today')).toBeDefined();
    });

    it('should filter with DATE_LAST_N_DAYS operator (14 days)', () => {
      const responses = createResponsesWithTodayDate();
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_LAST_N_DAYS', value: '14' },
      ];

      const result = applyResponseFilters(responses, filters);

      // Should include all except twoWeeksAgo (exactly 14 days ago may or may not be included)
      expect(result.find(r => r.id === 'resp-today')).toBeDefined();
      expect(result.find(r => r.id === 'resp-yesterday')).toBeDefined();
      expect(result.find(r => r.id === 'resp-lastweek')).toBeDefined();
    });

    it('should return false for DATE_TODAY with invalid date', () => {
      const responses = [
        { id: 'resp-invalid', responseData: { 'field-date': 'not-a-date' } },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_TODAY' },
      ];

      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(0);
    });

    it('should return false for DATE_LAST_N_DAYS with negative days', () => {
      const responses = createResponsesWithTodayDate();
      const filters: ResponseFilter[] = [
        { fieldId: 'field-date', operator: 'DATE_LAST_N_DAYS', value: '-5' },
      ];

      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(0);
    });
  });

  describe('__submittedAt scope filter', () => {
    const now = new Date('2024-06-01T12:00:00Z');
    const yesterday = new Date('2024-05-31T12:00:00Z');
    const lastWeek = new Date('2024-05-25T12:00:00Z');

    const scopeResponses = [
      { id: 'r-today', submittedAt: now },
      { id: 'r-yesterday', submittedAt: yesterday },
      { id: 'r-lastweek', submittedAt: lastWeek },
    ];

    it('DATE_EQUALS matches responses submitted on the same day', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_EQUALS', value: now.toISOString() },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r-today');
    });

    it('DATE_EQUALS with no value is no filter (as in the SQL path)', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_EQUALS' },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(scopeResponses.length);
    });

    it('DATE_BEFORE matches responses submitted before the given date', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_BEFORE', value: now.toISOString() },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(2);
      expect(result.map(r => r.id)).not.toContain('r-today');
    });

    it('DATE_BEFORE with no value is no filter (as in the SQL path)', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_BEFORE' },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(scopeResponses.length);
    });

    it('DATE_AFTER matches responses submitted after the given date', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_AFTER', value: yesterday.toISOString() },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r-today');
    });

    it('DATE_AFTER with no value is no filter (as in the SQL path)', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_AFTER' },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(scopeResponses.length);
    });

    it('DATE_BETWEEN matches responses within the range', () => {
      const filters: ResponseFilter[] = [
        {
          fieldId: '__submittedAt',
          operator: 'DATE_BETWEEN',
          dateRange: { from: lastWeek.toISOString(), to: yesterday.toISOString() },
        },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(2);
      expect(result.map(r => r.id)).not.toContain('r-today');
    });

    it('DATE_BETWEEN returns nothing when no range provided', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_BETWEEN', dateRange: {} },
      ];
      const result = applyResponseFilters(scopeResponses, filters);
      expect(result).toHaveLength(0);
    });

    it('DATE_TODAY matches only responses submitted today', () => {
      const today = new Date();
      const responses = [
        { id: 'r-now', submittedAt: today },
        { id: 'r-old', submittedAt: new Date('2020-01-01') },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_TODAY' },
      ];
      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r-now');
    });

    it('DATE_LAST_N_DAYS matches responses within N days', () => {
      const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const old = new Date('2020-01-01');
      const responses = [
        { id: 'r-recent', submittedAt: recent },
        { id: 'r-old', submittedAt: old },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_LAST_N_DAYS', value: '7' },
      ];
      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r-recent');
    });

    it('scope filter uses createdAt as fallback when submittedAt is absent', () => {
      const responses = [
        { id: 'r1', createdAt: now },
        { id: 'r2', createdAt: lastWeek },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_EQUALS', value: now.toISOString() },
      ];
      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r1');
    });

    it('scope filter always ANDs even when filterLogic is OR', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__submittedAt', operator: 'DATE_EQUALS', value: now.toISOString() },
        { fieldId: 'field-name', operator: 'EQUALS', value: 'anyone' },
      ];
      // With OR logic, without the scope-AND rule all 3 would match (none have field-name).
      // The scope filter eliminates all except r-today, then user filter finds no match.
      const result = applyResponseFilters(scopeResponses, filters, 'OR');
      expect(result).toHaveLength(0);
    });
  });

  describe('__tags scope filter', () => {
    const taggedResponses = [
      { id: 'r1', tags: [{ id: 'tag-bug' }, { id: 'tag-urgent' }] },
      { id: 'r2', tags: [{ id: 'tag-feature' }] },
      { id: 'r3', tags: [] },
      { id: 'r4' }, // no tags property
    ];

    it('matches responses that have at least one of the specified tag IDs', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__tags', operator: 'HAS_TAG', values: ['tag-bug'] },
      ];
      const result = applyResponseFilters(taggedResponses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r1');
    });

    it('matches responses with any of multiple tag IDs', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__tags', operator: 'HAS_TAG', values: ['tag-bug', 'tag-feature'] },
      ];
      const result = applyResponseFilters(taggedResponses, filters);
      expect(result).toHaveLength(2);
    });

    it('returns nothing when values array is empty', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__tags', operator: 'HAS_TAG', values: [] },
      ];
      const result = applyResponseFilters(taggedResponses, filters);
      expect(result).toHaveLength(0);
    });

    it('returns nothing when no responses have the tag', () => {
      const filters: ResponseFilter[] = [
        { fieldId: '__tags', operator: 'HAS_TAG', values: ['tag-nonexistent'] },
      ];
      const result = applyResponseFilters(taggedResponses, filters);
      expect(result).toHaveLength(0);
    });
  });

  describe('CONTAINS_ALL operator', () => {
    const arrayResponses = [
      { id: 'r1', responseData: { 'field-skills': ['js', 'ts', 'react'] } },
      { id: 'r2', responseData: { 'field-skills': ['js', 'python'] } },
      { id: 'r3', responseData: { 'field-skills': ['java'] } },
      { id: 'r4', responseData: { 'field-skills': 'js' } }, // string, not array
    ];

    it('matches responses whose array contains ALL specified values', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-skills', operator: 'CONTAINS_ALL', values: ['js', 'ts'] },
      ];
      const result = applyResponseFilters(arrayResponses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r1');
    });

    it('returns nothing when field value is not an array', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-skills', operator: 'CONTAINS_ALL', values: ['js'] },
      ];
      const result = applyResponseFilters([{ id: 'r4', responseData: { 'field-skills': 'js' } }], filters);
      expect(result).toHaveLength(0);
    });

    it('returns nothing when values array is empty', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-skills', operator: 'CONTAINS_ALL', values: [] },
      ];
      const result = applyResponseFilters(arrayResponses, filters);
      expect(result).toHaveLength(0);
    });

    it('returns nothing when values is not provided', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-skills', operator: 'CONTAINS_ALL' },
      ];
      const result = applyResponseFilters(arrayResponses, filters);
      expect(result).toHaveLength(0);
    });

    it('is case-insensitive', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-skills', operator: 'CONTAINS_ALL', values: ['JS', 'TS'] },
      ];
      const result = applyResponseFilters(arrayResponses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r1');
    });
  });

  describe('EQUALS with array fieldValue', () => {
    it('matches when array values exactly equal the filter values (order-independent)', () => {
      const responses = [
        { id: 'r1', responseData: { 'field-multi': ['a', 'b', 'c'] } },
        { id: 'r2', responseData: { 'field-multi': ['a', 'b'] } },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: 'field-multi', operator: 'EQUALS', values: ['c', 'a', 'b'] },
      ];
      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('r1');
    });

    it('returns nothing when array length differs', () => {
      const responses = [
        { id: 'r1', responseData: { 'field-multi': ['a', 'b'] } },
      ];
      const filters: ResponseFilter[] = [
        { fieldId: 'field-multi', operator: 'EQUALS', values: ['a'] },
      ];
      const result = applyResponseFilters(responses, filters);
      expect(result).toHaveLength(0);
    });
  });

  describe('NOT_CONTAINS edge cases', () => {
    it('returns all responses when filter value is empty (nothing is contained)', () => {
      const filters: ResponseFilter[] = [
        { fieldId: 'field-name', operator: 'NOT_CONTAINS', value: '' },
      ];
      const result = applyResponseFilters(mockResponses, filters);
      expect(result).toHaveLength(3);
    });
  });

  // Response meta-filters beyond quiz grading, evaluated against properties that only
  // responseFilterContext.ts's attachFilterContext actually populates in production —
  // exercised here directly against pre-attached properties (same convention as the
  // existing __gradePercentage/__gradePassed/__gradeStatus fallback).
  describe('response meta filters (memory fallback)', () => {
    const responseWithContext = (overrides: Record<string, unknown>) => ({
      id: 'resp-ctx',
      data: {},
      ...overrides,
    });

    it('__gradeAttempt reads response.grade.attemptNumber', () => {
      const responses = [responseWithContext({ grade: { attemptNumber: 2 } })];
      const filters: ResponseFilter[] = [{ fieldId: '__gradeAttempt', operator: 'GREATER_THAN_OR_EQUAL', value: '2' }];
      expect(applyResponseFilters(responses, filters)).toHaveLength(1);
    });

    it('__completionTimeSeconds reads response.submissionAnalytics.completionTimeSeconds', () => {
      const responses = [
        responseWithContext({ submissionAnalytics: { completionTimeSeconds: 45 } }),
        responseWithContext({ submissionAnalytics: { completionTimeSeconds: 400 } }),
      ];
      const filters: ResponseFilter[] = [{ fieldId: '__completionTimeSeconds', operator: 'LESS_THAN', value: '100' }];
      expect(applyResponseFilters(responses, filters)).toHaveLength(1);
    });

    it('__respondentType derives authenticated/anonymous from respondentUserId', () => {
      const responses = [
        responseWithContext({ id: 'a', respondentUserId: 'user-1' }),
        responseWithContext({ id: 'b', respondentUserId: null }),
      ];
      const authenticated = applyResponseFilters(responses, [
        { fieldId: '__respondentType', operator: 'EQUALS', value: 'authenticated' },
      ]);
      expect(authenticated.map((r) => r.id)).toEqual(['a']);

      const anonymous = applyResponseFilters(responses, [
        { fieldId: '__respondentType', operator: 'EQUALS', value: 'anonymous' },
      ]);
      expect(anonymous.map((r) => r.id)).toEqual(['b']);
    });

    it('__respondentEmail reads response.respondentEmail with normal text operators', () => {
      const responses = [responseWithContext({ respondentEmail: 'jane@acme.com' })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__respondentEmail', operator: 'CONTAINS', value: 'acme' }])
      ).toHaveLength(1);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__respondentEmail', operator: 'CONTAINS', value: 'other' }])
      ).toHaveLength(0);
    });

    it('__duplicateEmail reads response.isDuplicateEmail', () => {
      const responses = [
        responseWithContext({ id: 'dup', respondentEmail: 'a@acme.com', isDuplicateEmail: true }),
        responseWithContext({ id: 'unique', respondentEmail: 'b@acme.com', isDuplicateEmail: false }),
      ];
      const result = applyResponseFilters(responses, [
        { fieldId: '__duplicateEmail', operator: 'EQUALS', value: 'true' },
      ]);
      expect(result.map((r) => r.id)).toEqual(['dup']);
    });

    it('__duplicateEmail matches neither true nor false when respondentEmail is absent (mirrors the SQL builder)', () => {
      const responses = [responseWithContext({ id: 'no-email', isDuplicateEmail: true })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__duplicateEmail', operator: 'EQUALS', value: 'true' }])
      ).toHaveLength(0);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__duplicateEmail', operator: 'EQUALS', value: 'false' }])
      ).toHaveLength(0);
    });

    it('__lastEditedAt / __lastEditedByEmail read the attached last-edit context', () => {
      const responses = [responseWithContext({ lastEditedAt: '2026-02-01T00:00:00Z', lastEditedByEmail: 'editor@acme.com' })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__lastEditedAt', operator: 'IS_NOT_EMPTY' }])
      ).toHaveLength(1);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__lastEditedByEmail', operator: 'EQUALS', value: 'editor@acme.com' }])
      ).toHaveLength(1);
    });

    it('treats a Date lastEditedAt as filled, not as an empty object', () => {
      const responses = [responseWithContext({ lastEditedAt: new Date('2026-02-01T00:00:00Z') as any })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__lastEditedAt', operator: 'IS_NOT_EMPTY' }])
      ).toHaveLength(1);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__lastEditedAt', operator: 'IS_EMPTY' }])
      ).toHaveLength(0);
    });

    it('__completenessPercent reads response.completenessPercent', () => {
      const responses = [responseWithContext({ completenessPercent: 75 })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__completenessPercent', operator: 'GREATER_THAN_OR_EQUAL', value: '50' }])
      ).toHaveLength(1);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__completenessPercent', operator: 'GREATER_THAN_OR_EQUAL', value: '90' }])
      ).toHaveLength(0);
    });

    it('__pdfGenerated_<id> reads response.pdfGeneratedByGenerator[id]', () => {
      const responses = [responseWithContext({ pdfGeneratedByGenerator: { gen1: true, gen2: false } })];
      expect(
        applyResponseFilters(responses, [{ fieldId: '__pdfGenerated_gen1', operator: 'EQUALS', value: 'true' }])
      ).toHaveLength(1);
      expect(
        applyResponseFilters(responses, [{ fieldId: '__pdfGenerated_gen2', operator: 'EQUALS', value: 'true' }])
      ).toHaveLength(0);
    });
  });
});


describe('time field filters (in memory)', () => {
  const rows = [
    { id: 'early', responseData: { t: '08:30' } },
    { id: 'noon', responseData: { t: '12:00' } },
    { id: 'late', responseData: { t: '17:45' } },
    { id: 'blank', responseData: { t: '' } },
    { id: 'legacy', responseData: { t: '9am' } },
  ];
  const ids = (filters: ResponseFilter[]) => applyResponseFilters(rows, filters).map((r) => r.id);

  it('TIME_BEFORE and TIME_AFTER compare the clock, excluding blank and malformed values', () => {
    expect(ids([{ fieldId: 't', operator: 'TIME_BEFORE', value: '12:00' }])).toEqual(['early']);
    expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value: '12:00' }])).toEqual(['late']);
    expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value: '08:30' }])).toEqual(['noon', 'late']);
  });

  it('pads a loosely typed filter value and matches nothing for one that is not a time, and ignores a blank one', () => {
    expect(ids([{ fieldId: 't', operator: 'TIME_BEFORE', value: '9:00' }])).toEqual(['early']);
    expect(ids([{ fieldId: 't', operator: 'TIME_BEFORE', value: 'soon' }])).toEqual([]);
    expect(ids([{ fieldId: 't', operator: 'TIME_BEFORE' }])).toEqual(rows.map((r) => r.id));
  });

  it('equals and empty operators work on the stored text', () => {
    expect(ids([{ fieldId: 't', operator: 'EQUALS', value: '12:00' }])).toEqual(['noon']);
    expect(ids([{ fieldId: 't', operator: 'NOT_EQUALS', value: '12:00' }])).toContain('early');
    expect(ids([{ fieldId: 't', operator: 'IS_EMPTY' }])).toContain('blank');
    expect(ids([{ fieldId: 't', operator: 'IS_NOT_EMPTY' }])).toContain('early');
  });
});

describe('new field types: filter behaviour shared with the SQL path', () => {
  const rows = [
    { id: 'yes', responseData: { yn: 'yes', t: '10:00', url: 'https://my_site.com/a%20b' } },
    { id: 'no', responseData: { yn: 'no', t: '09:30', url: 'https://myXsite.com/a20b' } },
    { id: 'blank', responseData: { yn: '', t: '', url: '' } },
    { id: 'missing', responseData: {} },
  ];
  const ids = (filters: ResponseFilter[]) => applyResponseFilters(rows, filters).map((r) => r.id);

  it('time boundaries are exclusive and 10:00 sorts after 09:30', () => {
    expect(ids([{ fieldId: 't', operator: 'TIME_BEFORE', value: '10:00' }])).toEqual(['no']);
    expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value: '10:00' }])).toEqual([]);
    expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value: '09:30' }])).toEqual(['yes']);
  });

  it('a before + after pair on one field forms a window', () => {
    expect(
      ids([
        { fieldId: 't', operator: 'TIME_AFTER', value: '09:00' },
        { fieldId: 't', operator: 'TIME_BEFORE', value: '10:00' },
      ])
    ).toEqual(['no']);
  });

  it('a filled-in time that is not a time matches nothing (the SQL path returns FALSE too)', () => {
    for (const value of ['25:00', '09:00:00', 'soon']) {
      expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value }])).toEqual([]);
    }
  });

  it('a blank time filter is no filter (the SQL path adds no condition either)', () => {
    for (const value of [undefined, '', '  ']) {
      expect(ids([{ fieldId: 't', operator: 'TIME_AFTER', value }])).toEqual(rows.map((r) => r.id));
    }
  });

  it('yes/no equals is exact on the stored key, and not-equals includes unanswered rows', () => {
    expect(ids([{ fieldId: 'yn', operator: 'EQUALS', value: 'yes' }])).toEqual(['yes']);
    expect(ids([{ fieldId: 'yn', operator: 'EQUALS', value: 'YES' }])).toEqual(['yes']);
    expect(ids([{ fieldId: 'yn', operator: 'NOT_EQUALS', value: 'yes' }])).toEqual(['no', 'blank', 'missing']);
    expect(ids([{ fieldId: 'yn', operator: 'IS_EMPTY' }])).toEqual(['blank', 'missing']);
  });

  it('URL text filters treat _ and % literally', () => {
    expect(ids([{ fieldId: 'url', operator: 'CONTAINS', value: 'my_site' }])).toEqual(['yes']);
    expect(ids([{ fieldId: 'url', operator: 'CONTAINS', value: '%20' }])).toEqual(['yes']);
    expect(ids([{ fieldId: 'url', operator: 'STARTS_WITH', value: 'https://my_' }])).toEqual(['yes']);
  });
});

describe('matrix field filters (in memory)', () => {
  const rows = [
    { id: 'a', responseData: { m: { r1: 'c1', r2: 'c2' } } },
    { id: 'b', responseData: { m: { r1: 'c2' } } },
    { id: 'empty', responseData: { m: {} } },
    { id: 'missing', responseData: {} },
  ];
  const ids = (filters: ResponseFilter[]) => applyResponseFilters(rows, filters).map((r) => r.id);

  it('MATRIX_IS matches the picked column of the picked row only', () => {
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS', value: 'r1:c1' }])).toEqual(['a']);
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS', value: 'r1:c2' }])).toEqual(['b']);
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS', value: 'r2:c2' }])).toEqual(['a']);
  });

  it('MATRIX_IS_NOT includes rows that left that row unanswered', () => {
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS_NOT', value: 'r1:c1' }])).toEqual(['b', 'empty', 'missing']);
  });

  it('an unanswered matrix ({}) is empty, an answered one is not', () => {
    expect(ids([{ fieldId: 'm', operator: 'IS_EMPTY' }])).toEqual(['empty', 'missing']);
    expect(ids([{ fieldId: 'm', operator: 'IS_NOT_EMPTY' }])).toEqual(['a', 'b']);
  });

  it('a filled-in value that is not a row/column pair matches nothing; a blank one is no filter', () => {
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS', value: 'garbage' }])).toEqual([]);
    expect(ids([{ fieldId: 'm', operator: 'MATRIX_IS', value: '' }])).toEqual(rows.map((r) => r.id));
  });
});

describe('address and ranking filters (in memory)', () => {
  const rows = [
    { id: 'chennai', data: { addr: { line1: '1 Main St', city: 'Chennai', country: 'India' }, rank: ['B', 'A', 'C'] } },
    { id: 'paris', data: { addr: { line1: '2 Rue Cler', city: 'Paris', country: 'France' }, rank: ['A', 'B', 'C'] } },
    { id: 'blankparts', data: { addr: { line1: '  ', city: '' }, rank: [] } },
    { id: 'missing', data: {} },
  ];
  const ids = (filters: ResponseFilter[]) => applyResponseFilters(rows, filters).map((r) => r.id);

  it('CONTAINS matches any part of an address, case-insensitively', () => {
    expect(ids([{ fieldId: 'addr', operator: 'CONTAINS', value: 'chen' }])).toEqual(['chennai']);
    expect(ids([{ fieldId: 'addr', operator: 'CONTAINS', value: 'FRANCE' }])).toEqual(['paris']);
    expect(ids([{ fieldId: 'addr', operator: 'CONTAINS', value: 'main' }])).toEqual(['chennai']);
  });

  it('NOT_CONTAINS keeps rows without a match, including unanswered ones', () => {
    expect(ids([{ fieldId: 'addr', operator: 'NOT_CONTAINS', value: 'chen' }])).toEqual(['paris', 'blankparts', 'missing']);
  });

  it('treats an address whose parts are all blank as empty', () => {
    expect(ids([{ fieldId: 'addr', operator: 'IS_EMPTY' }])).toEqual(['blankparts', 'missing']);
    expect(ids([{ fieldId: 'addr', operator: 'IS_NOT_EMPTY' }])).toEqual(['chennai', 'paris']);
  });

  it('RANKED_FIELD matches the top-ranked option, case-insensitively', () => {
    expect(ids([{ fieldId: 'rank', operator: 'RANKED_FIRST', value: 'a' }])).toEqual(['paris']);
    expect(ids([{ fieldId: 'rank', operator: 'RANKED_FIRST', value: 'B' }])).toEqual(['chennai']);
    expect(ids([{ fieldId: 'rank', operator: 'RANKED_FIRST', value: 'C' }])).toEqual([]);
  });

  it('a blank ranked-first value is no filter, like the SQL path', () => {
    expect(ids([{ fieldId: 'rank', operator: 'RANKED_FIRST' }])).toEqual(rows.map((r) => r.id));
    expect(ids([{ fieldId: 'rank', operator: 'RANKED_FIRST', value: '  ' }])).toEqual(rows.map((r) => r.id));
  });

  it('an empty ranking is empty', () => {
    expect(ids([{ fieldId: 'rank', operator: 'IS_EMPTY' }])).toEqual(['blankparts', 'missing']);
  });
});

describe('__search scope filter (in memory)', () => {
  const rows = [
    { id: 'r1', data: { a: 'Alice Smith', b: 10 } },
    { id: 'r2', data: { a: 'Bob', b: ['Red', 'Blue'] } },
    { id: 'r3', data: { a: 'Carol' } },
  ];
  const search = (value: string): ResponseFilter => ({ fieldId: '__search', operator: 'CONTAINS', value });

  it('matches answer text case-insensitively, including array answers', () => {
    expect(applyResponseFilters(rows, [search('alice')]).map((r) => r.id)).toEqual(['r1']);
    expect(applyResponseFilters(rows, [search('blue')]).map((r) => r.id)).toEqual(['r2']);
  });

  it('matches the response id and ignores a blank term', () => {
    expect(applyResponseFilters(rows, [search('r3')]).map((r) => r.id)).toEqual(['r3']);
    expect(applyResponseFilters(rows, [search('  ')])).toHaveLength(3);
  });

  it('always ANDs with other filters, even when the logic is OR', () => {
    // Plain OR would return r1 (matches `other`) plus r2/r3 (match the search); the scope filter gates all of them
    const other: ResponseFilter = { fieldId: 'a', operator: 'EQUALS', value: 'Alice Smith' };
    expect(applyResponseFilters(rows, [search('o'), other], 'OR')).toEqual([]);
  });
});
