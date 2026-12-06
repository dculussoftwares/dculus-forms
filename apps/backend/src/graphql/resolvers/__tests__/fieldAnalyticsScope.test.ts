import { describe, it, expect, vi, beforeEach } from 'vitest';

const checkFormAccess = vi.fn();
vi.mock('../formSharing.js', () => ({
  checkFormAccess: (...a: any[]) => checkFormAccess(...a),
  PermissionLevel: { OWNER: 'OWNER', EDITOR: 'EDITOR', VIEWER: 'VIEWER', NO_ACCESS: 'NO_ACCESS' },
}));
const getAllFieldsAnalytics = vi.fn();
const getFieldAnalytics = vi.fn();
vi.mock('../../../services/fieldAnalytics/index.js', () => ({
  getAllFieldsAnalytics: (...a: any[]) => getAllFieldsAnalytics(...a),
  getFieldAnalytics: (...a: any[]) => getFieldAnalytics(...a),
}));
vi.mock('../../../services/hocuspocus.js', () => ({
  getFormSchemaFromHocuspocus: vi.fn().mockResolvedValue({
    pages: [{ fields: [{ id: 'color', type: 'radio_field', label: 'Colour', options: ['Red', 'Blue'] }] }],
  }),
}));
vi.mock('../../../services/formService.js', () => ({ getFormById: vi.fn() }));
vi.mock('../../../lib/logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
const listByForm = vi.fn();
vi.mock('../../../repositories/index.js', () => ({
  responseRepository: { listByForm: (...a: any[]) => listByForm(...a) },
}));
vi.mock('../../../services/responseFilterContext.js', () => ({ attachFilterContext: vi.fn() }));

import { fieldAnalyticsResolvers } from '../fieldAnalytics.js';

const Q = fieldAnalyticsResolvers.Query as any;
const authed = { auth: { user: { id: 'u1' }, session: {}, isAuthenticated: true } } as any;
const anon = { auth: { user: null, session: null, isAuthenticated: false } } as any;
const filter = (fieldId: string, ...values: string[]) => ({
  fieldId,
  operator: 'IN',
  values,
  value: null,
  dateRange: null,
  numberRange: null,
});
const emptyAll = { formId: 'f1', totalResponses: 0, overallResponses: 7, fields: [] };

describe('field analytics scope arguments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkFormAccess.mockResolvedValue({ hasAccess: true, form: { id: 'f1', formSchema: {} } });
    getAllFieldsAnalytics.mockResolvedValue(emptyAll);
    listByForm.mockResolvedValue([
      { id: 'a', data: { color: 'Red' }, submittedAt: new Date('2026-01-01T00:00:00Z'), metadata: {} },
      { id: 'b', data: { color: 'Blue' }, submittedAt: new Date('2026-01-02T00:00:00Z'), metadata: {} },
      { id: 'c', data: { color: 'Red' }, submittedAt: new Date('2026-01-03T00:00:00Z'), metadata: {} },
    ]);
  });

  describe('allFieldsAnalytics', () => {
    it('keeps working without the new arguments and passes an empty scope', async () => {
      const out = await Q.allFieldsAnalytics(null, { formId: 'f1' }, authed);
      expect(getAllFieldsAnalytics).toHaveBeenCalledWith('f1', { filters: [], dateRange: null });
      expect(out.overallResponses).toBe(7);
    });

    it('strips null input members before they reach the filter engine', async () => {
      await Q.allFieldsAnalytics(
        null,
        { formId: 'f1', filters: [filter('color', 'Red')], dateRange: { from: '2026-01-01', to: null } },
        authed
      );
      expect(getAllFieldsAnalytics).toHaveBeenCalledWith('f1', {
        filters: [{ fieldId: 'color', operator: 'IN', values: ['Red'] }],
        dateRange: { from: '2026-01-01', to: null },
      });
    });

    it('requires authentication and VIEWER access before touching responses', async () => {
      await expect(Q.allFieldsAnalytics(null, { formId: 'f1' }, anon)).rejects.toThrow();
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(Q.allFieldsAnalytics(null, { formId: 'f1', filters: [filter('color', 'Red')] }, authed)).rejects.toThrow('access denied');
      expect(checkFormAccess).toHaveBeenLastCalledWith('u1', 'f1', 'VIEWER');
      expect(getAllFieldsAnalytics).not.toHaveBeenCalled();
    });

    it('rejects an inverted date range, an invalid date and too many filters', async () => {
      await expect(
        Q.allFieldsAnalytics(null, { formId: 'f1', dateRange: { from: '2026-02-01', to: '2026-01-01' } }, authed)
      ).rejects.toThrow();
      await expect(Q.allFieldsAnalytics(null, { formId: 'f1', dateRange: { from: 'nope' } }, authed)).rejects.toThrow();
      const many = Array.from({ length: 21 }, (_, i) => filter(`f${i}`, 'x'));
      await expect(Q.allFieldsAnalytics(null, { formId: 'f1', filters: many }, authed)).rejects.toThrow();
      expect(getAllFieldsAnalytics).not.toHaveBeenCalled();
    });
  });

  describe('fieldAnalytics', () => {
    const analytics = { fieldId: 'color', fieldType: 'radio_field', fieldLabel: 'Colour', totalResponses: 3, responseRate: 100, lastUpdated: new Date() };

    it('passes no preloaded responses when unscoped (old behaviour)', async () => {
      getFieldAnalytics.mockResolvedValue(analytics);
      await Q.fieldAnalytics(null, { formId: 'f1', fieldId: 'color' }, authed);
      const extras = getFieldAnalytics.mock.calls[0].slice(4).find((a: any) => a?.responses);
      expect(extras).toBeUndefined();
      expect(listByForm).not.toHaveBeenCalled();
    });

    it('computes the question over responses matching the other filters, ignoring its own', async () => {
      getFieldAnalytics.mockResolvedValue(analytics);
      await Q.fieldAnalytics(
        null,
        { formId: 'f1', fieldId: 'color', filters: [filter('color', 'Red'), filter('other', 'x')], dateRange: null },
        authed
      );
      // 'other' filters everything out (no response has it); 'color' is self-excluded
      const extras = getFieldAnalytics.mock.calls[0].slice(4).find((a: any) => a?.responses);
      expect(extras.responses).toEqual([]);
    });

    it('with only its own filter the question sees everything in the date range', async () => {
      getFieldAnalytics.mockResolvedValue(analytics);
      await Q.fieldAnalytics(
        null,
        { formId: 'f1', fieldId: 'color', filters: [filter('color', 'Red')], dateRange: { from: '2026-01-02T00:00:00Z' } },
        authed
      );
      const extras = getFieldAnalytics.mock.calls[0].slice(4).find((a: any) => a?.responses);
      expect(extras.responses.map((r: any) => r.responseId)).toEqual(['b', 'c']);
    });
  });

  describe('analyticsResponseCount', () => {
    it('counts responses matching every filter and the date range', async () => {
      expect(await Q.analyticsResponseCount(null, { formId: 'f1' }, authed)).toBe(3);
      expect(await Q.analyticsResponseCount(null, { formId: 'f1', filters: [filter('color', 'Red')] }, authed)).toBe(2);
      expect(
        await Q.analyticsResponseCount(
          null,
          { formId: 'f1', filters: [filter('color', 'Red')], dateRange: { from: '2026-01-02T00:00:00Z', to: '2026-01-03T00:00:00Z' } },
          authed
        )
      ).toBe(1);
    });
    it('requires auth, VIEWER access and valid input', async () => {
      await expect(Q.analyticsResponseCount(null, { formId: 'f1' }, anon)).rejects.toThrow();
      checkFormAccess.mockResolvedValue({ hasAccess: false });
      await expect(Q.analyticsResponseCount(null, { formId: 'f1' }, authed)).rejects.toThrow();
      expect(listByForm).not.toHaveBeenCalled();
      checkFormAccess.mockResolvedValue({ hasAccess: true, form: {} });
      await expect(Q.analyticsResponseCount(null, { formId: 'f1', dateRange: { from: 'x' } }, authed)).rejects.toThrow();
    });
  });
});
