import { describe, it, expect, vi, beforeEach } from 'vitest';

const listByForm = vi.fn();
vi.mock('../../../repositories/index.js', () => ({
  responseRepository: { listByForm: (...a: any[]) => listByForm(...a) },
  formRepository: { findUnique: vi.fn().mockResolvedValue({ formSchema: {} }) },
}));
vi.mock('../../responseFilterContext.js', () => ({ attachFilterContext: vi.fn() }));
vi.mock('../../hocuspocus.js', () => ({
  getFormSchemaFromHocuspocus: vi.fn().mockResolvedValue({
    pages: [
      {
        fields: [
          { id: 'color', type: 'radio_field', label: 'Colour', options: ['Red', 'Blue'] },
          { id: 'size', type: 'select_field', label: 'Size', options: ['S', 'L'] },
          { id: 'ok', type: 'yes_no_field', label: 'Happy', yesLabel: 'Ja', noLabel: 'Nein' },
        ],
      },
    ],
  }),
}));
vi.mock('../../responseFiles/responseFileCatalog.js', () => ({
  isResponseFileKeyForForm: () => true,
  loadFileRecords: vi.fn().mockResolvedValue([]),
}));

import { getAllFieldsAnalytics } from '../index.js';

const r = (id: string, data: Record<string, unknown>, day: string) => ({
  id,
  data,
  submittedAt: new Date(`${day}T12:00:00Z`),
  metadata: {},
});

const counts = (analytics: any, fieldId: string) => {
  const f = analytics.fields.find((x: any) => x.fieldId === fieldId);
  return Object.fromEntries(f.options.map((o: any) => [o.option, o.count]));
};

describe('getAllFieldsAnalytics with a scope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listByForm.mockResolvedValue([
      r('1', { color: 'Red', size: 'S', ok: 'yes' }, '2026-01-01'),
      r('2', { color: 'Red', size: 'L', ok: 'no' }, '2026-01-02'),
      r('3', { color: 'Blue', size: 'L', ok: 'yes' }, '2026-01-03'),
      r('4', { color: 'Blue', size: 'S', ok: 'yes' }, '2026-01-04'),
    ]);
  });

  it('is unchanged without a scope', async () => {
    const out = await getAllFieldsAnalytics('f1');
    expect(out.totalResponses).toBe(4);
    expect(out.overallResponses).toBe(4);
    expect(counts(out, 'color')).toEqual({ Red: 2, Blue: 2 });
  });

  it('filters other questions but keeps the filtered question complete', async () => {
    const out = await getAllFieldsAnalytics('f1', { filters: [{ fieldId: 'color', operator: 'IN', values: ['Red'] }] });
    expect(out.totalResponses).toBe(2);
    expect(out.overallResponses).toBe(4);
    expect(counts(out, 'size')).toEqual({ S: 1, L: 1 });
    expect(counts(out, 'color')).toEqual({ Red: 2, Blue: 2 });
    // response rate of a filtered question is relative to its own population
    expect(out.fields.find((f: any) => f.fieldId === 'size')!.totalResponses).toBe(2);
  });

  it('combines two filters (AND) and each question ignores only its own', async () => {
    const out = await getAllFieldsAnalytics('f1', {
      filters: [
        { fieldId: 'color', operator: 'IN', values: ['Red'] },
        { fieldId: 'size', operator: 'IN', values: ['L'] },
      ],
    });
    expect(out.totalResponses).toBe(1);
    expect(counts(out, 'color')).toEqual({ Red: 1, Blue: 1 });
    expect(counts(out, 'size')).toEqual({ S: 1, L: 1 });
    expect(counts(out, 'ok').Nein).toBe(1);
  });

  it('exposes the stored yes/no key so a custom label can be filtered on', async () => {
    const out: any = await getAllFieldsAnalytics('f1');
    const ok = out.fields.find((f: any) => f.fieldId === 'ok');
    expect(ok.options.map((o: any) => [o.option, o.value]).sort()).toEqual([['Ja', 'yes'], ['Nein', 'no']]);
    const filtered = await getAllFieldsAnalytics('f1', { filters: [{ fieldId: 'ok', operator: 'IN', values: ['no'] }] });
    expect(filtered.totalResponses).toBe(1);
  });

  it('applies a date range and reports zero responses for an empty window', async () => {
    const ranged = await getAllFieldsAnalytics('f1', { dateRange: { from: '2026-01-03T00:00:00Z' } });
    expect(ranged.totalResponses).toBe(2);
    expect(ranged.overallResponses).toBe(4);
    const empty = await getAllFieldsAnalytics('f1', { dateRange: { from: '2030-01-01', to: '2030-02-01' } });
    expect(empty.totalResponses).toBe(0);
    expect(counts(empty, 'color')).toEqual({ Red: 0, Blue: 0 });
  });

  it('a filter that matches nothing yields zero everywhere except the filtered question itself', async () => {
    const out = await getAllFieldsAnalytics('f1', { filters: [{ fieldId: 'color', operator: 'IN', values: ['Purple'] }] });
    expect(out.totalResponses).toBe(0);
    expect(counts(out, 'size')).toEqual({ S: 0, L: 0 });
    expect(counts(out, 'color')).toEqual({ Red: 2, Blue: 2 });
  });
});
