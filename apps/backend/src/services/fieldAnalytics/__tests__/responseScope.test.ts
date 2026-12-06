import { describe, it, expect, vi, beforeEach } from 'vitest';

const listByForm = vi.fn();
vi.mock('../../../repositories/index.js', () => ({
  responseRepository: { listByForm: (...a: any[]) => listByForm(...a) },
}));
vi.mock('../../responseFilterContext.js', () => ({ attachFilterContext: vi.fn() }));

import {
  MAX_ANALYTICS_FILTERS,
  hasActiveScope,
  loadScopedRows,
  rowsForField,
  toAnalyticsResponses,
  validateScope,
} from '../responseScope.js';
import { AI_GENERATED_RESPONSE_SOURCE } from '../../fakeResponseService.js';

const row = (id: string, data: Record<string, unknown>, day: string, metadata: unknown = {}) => ({
  id,
  data,
  submittedAt: new Date(`${day}T12:00:00Z`),
  metadata,
});

const rows = [
  row('r1', { color: 'Red', size: 'S', tags: ['a', 'b'] }, '2026-01-01'),
  row('r2', { color: 'Red', size: 'L', tags: ['b'] }, '2026-01-05'),
  row('r3', { color: 'Blue', size: 'L', tags: ['c'] }, '2026-01-10'),
  row('r4', { color: 'Blue', size: 'S' }, '2026-01-15'),
  row('r5', { color: 'Green', size: 'M', tags: [] }, '2026-01-20'),
];
const ids = (list: Array<{ id: string }>) => list.map((r) => r.id);
const inFilter = (fieldId: string, ...values: string[]) => ({ fieldId, operator: 'IN', values });

describe('responseScope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listByForm.mockResolvedValue(rows);
  });

  describe('validateScope / hasActiveScope', () => {
    it('accepts no scope and an empty scope', () => {
      expect(validateScope(undefined)).toEqual({ ok: true });
      expect(validateScope({ filters: [], dateRange: {} })).toEqual({ ok: true });
      expect(hasActiveScope(undefined)).toBe(false);
      expect(hasActiveScope({ filters: [], dateRange: { from: null, to: '' } })).toBe(false);
    });
    it('is active with a filter or either date bound', () => {
      expect(hasActiveScope({ filters: [inFilter('color', 'Red')] })).toBe(true);
      expect(hasActiveScope({ dateRange: { from: '2026-01-01' } })).toBe(true);
      expect(hasActiveScope({ dateRange: { to: '2026-01-01' } })).toBe(true);
    });
    it('rejects too many filters, blank / oversized field ids and bad dates', () => {
      const many = Array.from({ length: MAX_ANALYTICS_FILTERS + 1 }, (_, i) => inFilter(`f${i}`, 'x'));
      expect(validateScope({ filters: many }).ok).toBe(false);
      expect(validateScope({ filters: [inFilter('', 'x')] }).ok).toBe(false);
      expect(validateScope({ filters: [inFilter('x'.repeat(129), 'x')] }).ok).toBe(false);
      expect(validateScope({ dateRange: { from: 'not-a-date' } }).ok).toBe(false);
      expect(validateScope({ dateRange: { from: '2026-02-01', to: '2026-01-01' } }).ok).toBe(false);
      expect(validateScope({ dateRange: { from: '2026-01-01', to: '2026-01-01' } }).ok).toBe(true);
    });
  });

  describe('loadScopedRows + rowsForField', () => {
    it('without scope returns every response', async () => {
      const scoped = await loadScopedRows('f1', undefined);
      expect(scoped.overall).toBe(5);
      expect(ids(rowsForField(scoped))).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    });

    it('excludes AI-generated responses from every count', async () => {
      listByForm.mockResolvedValue([...rows, row('fake', { color: 'Red' }, '2026-01-02', { source: AI_GENERATED_RESPONSE_SOURCE })]);
      const scoped = await loadScopedRows('f1', { filters: [inFilter('color', 'Red')] });
      expect(scoped.overall).toBe(5);
      expect(ids(rowsForField(scoped))).toEqual(['r1', 'r2']);
    });

    it('ANDs filters on different fields', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('color', 'Red', 'Blue'), inFilter('size', 'L')] });
      expect(ids(rowsForField(scoped))).toEqual(['r2', 'r3']);
    });

    it('ORs several values of one field (IN), case-insensitively', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('color', 'red', 'GREEN')] });
      expect(ids(rowsForField(scoped))).toEqual(['r1', 'r2', 'r5']);
    });

    it('two EQUALS on the same single-choice field intersect to nothing', async () => {
      const scoped = await loadScopedRows('f1', {
        filters: [
          { fieldId: 'color', operator: 'EQUALS', value: 'Red' },
          { fieldId: 'color', operator: 'EQUALS', value: 'Blue' },
        ],
      });
      expect(rowsForField(scoped)).toEqual([]);
    });

    it('matches multi-select (array) answers by any selected value', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('tags', 'b', 'c')] });
      expect(ids(rowsForField(scoped))).toEqual(['r1', 'r2', 'r3']);
    });

    it('a missing or empty answer never matches an IN filter', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('tags', 'a', 'b', 'c')] });
      expect(ids(rowsForField(scoped))).not.toContain('r4');
      expect(ids(rowsForField(scoped))).not.toContain('r5');
    });

    it('an unknown field or a value that nobody chose yields no rows, not all rows', async () => {
      expect(rowsForField(await loadScopedRows('f1', { filters: [inFilter('ghost', 'x')] }))).toEqual([]);
      expect(rowsForField(await loadScopedRows('f1', { filters: [inFilter('color', 'Purple')] }))).toEqual([]);
    });

    it('an IN filter with no values matches nothing (consistent with the Responses list)', async () => {
      expect(rowsForField(await loadScopedRows('f1', { filters: [inFilter('color')] }))).toEqual([]);
    });

    it('self-excludes: a question ignores its own filters but honours the others', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('color', 'Red'), inFilter('size', 'L')] });
      expect(ids(rowsForField(scoped))).toEqual(['r2']);
      // colour question: only the size filter applies
      expect(ids(rowsForField(scoped, 'color'))).toEqual(['r2', 'r3']);
      // size question: only the colour filter applies
      expect(ids(rowsForField(scoped, 'size'))).toEqual(['r1', 'r2']);
      // an unrelated question gets both
      expect(ids(rowsForField(scoped, 'other'))).toEqual(['r2']);
    });

    it('a single filtered question sees the whole population on itself', async () => {
      const scoped = await loadScopedRows('f1', { filters: [inFilter('color', 'Red')] });
      expect(ids(rowsForField(scoped, 'color'))).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    });

    it('applies the date range inclusively on both ends', async () => {
      const scoped = await loadScopedRows('f1', {
        dateRange: { from: '2026-01-05T12:00:00Z', to: '2026-01-15T12:00:00Z' },
      });
      expect(ids(rowsForField(scoped))).toEqual(['r2', 'r3', 'r4']);
      expect(scoped.overall).toBe(5);
    });

    it('supports open-ended ranges', async () => {
      expect(ids(rowsForField(await loadScopedRows('f1', { dateRange: { from: '2026-01-15T00:00:00Z' } })))).toEqual(['r4', 'r5']);
      expect(ids(rowsForField(await loadScopedRows('f1', { dateRange: { to: '2026-01-05T23:59:59Z' } })))).toEqual(['r1', 'r2']);
    });

    it('intersects the date range with filters, and self-exclusion keeps the date range', async () => {
      const scoped = await loadScopedRows('f1', {
        filters: [inFilter('color', 'Red')],
        dateRange: { from: '2026-01-03T00:00:00Z' },
      });
      expect(ids(rowsForField(scoped))).toEqual(['r2']);
      // the colour question ignores its own filter but still honours the date range
      expect(ids(rowsForField(scoped, 'color'))).toEqual(['r2', 'r3', 'r4', 'r5']);
    });

    it('treats an empty range (no responses inside it) as zero rows', async () => {
      const scoped = await loadScopedRows('f1', { dateRange: { from: '2027-01-01', to: '2027-01-02' } });
      expect(rowsForField(scoped)).toEqual([]);
      expect(scoped.overall).toBe(5);
    });
  });

  it('toAnalyticsResponses maps rows to the analytics shape', () => {
    expect(toAnalyticsResponses([rows[0]])).toEqual([
      { responseId: 'r1', data: rows[0].data, submittedAt: rows[0].submittedAt },
    ]);
  });
});
