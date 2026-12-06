import {
  MAX_FILTER_SELECTIONS,
  computeDelta,
  isFilterableFieldType,
  parseScope,
  previousWindow,
  rangeToWindow,
  toGraphqlFilters,
  toggleSelection,
  writeScope,
} from '../insightsScope';

const parse = (q: string) => parseScope(new URLSearchParams(q));

describe('insightsScope URL state', () => {
  it('defaults to all time with no filters and no compare', () => {
    expect(parse('')).toEqual({ filters: [], range: { preset: 'all' }, compare: false });
  });

  it('round-trips filters, range and compare, keeping unrelated params', () => {
    const state = {
      filters: [{ fieldId: 'q1', value: 'Option B' }, { fieldId: 'q1', value: 'C: with colon' }, { fieldId: 'q2', value: '4' }],
      range: { preset: '30d' as const },
      compare: true,
    };
    const written = writeScope(new URLSearchParams('tab=fields&field=field-2'), state);
    expect(written.get('tab')).toBe('fields');
    expect(written.get('field')).toBe('field-2');
    expect(parse(written.toString())).toEqual(state);
  });

  it('round-trips a custom range', () => {
    const state = { filters: [], range: { preset: 'custom' as const, from: '2026-01-02', to: '2026-02-03' }, compare: true };
    expect(parse(writeScope(new URLSearchParams(), state).toString())).toEqual(state);
  });

  it('removes its params when cleared and leaves the rest', () => {
    const cleared = writeScope(new URLSearchParams('f=a%3Ab&range=7d&compare=1&from=x&to=y&tab=fields'), {
      filters: [],
      range: { preset: 'all' },
      compare: false,
    });
    expect(cleared.toString()).toBe('tab=fields');
  });

  it('ignores malformed, duplicate and over-limit filters', () => {
    const many = Array.from({ length: MAX_FILTER_SELECTIONS + 5 }, (_, i) => `f=q${i}:v`).join('&');
    expect(parse(many).filters).toHaveLength(MAX_FILTER_SELECTIONS);
    expect(parse('f=nocolon&f=:novalue&f=noanswer:&f=a:b&f=a:b').filters).toEqual([{ fieldId: 'a', value: 'b' }]);
  });

  it('falls back to all time for an unusable range', () => {
    expect(parse('range=bogus').range).toEqual({ preset: 'all' });
    expect(parse('range=custom').range).toEqual({ preset: 'all' });
    expect(parse('range=custom&from=2026-02-01&to=2026-01-01').range).toEqual({ preset: 'all' });
    expect(parse('range=custom&from=2026-13-40&to=2026-01-01').range).toEqual({ preset: 'all' });
  });

  it('ignores compare when there is no range to compare', () => {
    expect(parse('compare=1').compare).toBe(false);
    expect(parse('range=7d&compare=1').compare).toBe(true);
  });
});

describe('windows', () => {
  const now = new Date(2026, 5, 15, 10, 30); // 15 June 2026, local

  it('maps presets to whole local days ending today', () => {
    const w = rangeToWindow({ preset: '7d' }, now)!;
    expect(new Date(w.start)).toEqual(new Date(2026, 5, 9, 0, 0, 0, 0));
    expect(new Date(w.end)).toEqual(new Date(2026, 5, 15, 23, 59, 59, 999));
  });

  it('is null for all time and for an incomplete custom range', () => {
    expect(rangeToWindow({ preset: 'all' }, now)).toBeNull();
    expect(rangeToWindow({ preset: 'custom' }, now)).toBeNull();
  });

  it('uses both custom dates inclusively', () => {
    const w = rangeToWindow({ preset: 'custom', from: '2026-03-01', to: '2026-03-10' }, now)!;
    expect(new Date(w.start)).toEqual(new Date(2026, 2, 1, 0, 0, 0, 0));
    expect(new Date(w.end)).toEqual(new Date(2026, 2, 10, 23, 59, 59, 999));
  });

  it('puts the previous period right before, with the same number of days', () => {
    const w = rangeToWindow({ preset: '7d' }, now)!;
    const p = previousWindow(w);
    expect(new Date(p.start)).toEqual(new Date(2026, 5, 2, 0, 0, 0, 0));
    expect(new Date(p.end)).toEqual(new Date(2026, 5, 8, 23, 59, 59, 999));
    // contiguous, no overlap
    expect(new Date(w.start).getTime() - new Date(p.end).getTime()).toBe(1);
  });

  it('handles a one-day custom range', () => {
    const w = rangeToWindow({ preset: 'custom', from: '2026-03-10', to: '2026-03-10' }, now)!;
    const p = previousWindow(w);
    expect(new Date(p.start)).toEqual(new Date(2026, 2, 9, 0, 0, 0, 0));
    expect(new Date(p.end)).toEqual(new Date(2026, 2, 9, 23, 59, 59, 999));
  });
});

describe('filter selections', () => {
  it('toggles an option on and off', () => {
    const on = toggleSelection([], 'q', 'A');
    expect(on).toEqual([{ fieldId: 'q', value: 'A' }]);
    expect(toggleSelection(on, 'q', 'A')).toEqual([]);
  });

  it('refuses to grow past the limit', () => {
    const full = Array.from({ length: MAX_FILTER_SELECTIONS }, (_, i) => ({ fieldId: `q${i}`, value: 'v' }));
    expect(toggleSelection(full, 'extra', 'v')).toBe(full);
    expect(toggleSelection(full, 'q0', 'v')).toHaveLength(MAX_FILTER_SELECTIONS - 1);
  });

  it('groups values per question into one IN filter (OR within, AND across)', () => {
    expect(
      toGraphqlFilters([
        { fieldId: 'q1', value: 'A' },
        { fieldId: 'q2', value: 'X' },
        { fieldId: 'q1', value: 'B' },
      ])
    ).toEqual([
      { fieldId: 'q1', operator: 'IN', values: ['A', 'B'] },
      { fieldId: 'q2', operator: 'IN', values: ['X'] },
    ]);
  });

  it('knows which question types are discrete', () => {
    ['radio_field', 'select_field', 'checkbox_field', 'yes_no_field', 'rating_field'].forEach((t) => expect(isFilterableFieldType(t)).toBe(true));
    ['text_input_field', 'number_field', 'date_field', 'file_upload_field'].forEach((t) => expect(isFilterableFieldType(t)).toBe(false));
  });
});

describe('computeDelta', () => {
  it('computes rounded percentage changes', () => {
    expect(computeDelta(15, 10)).toEqual({ kind: 'up', percent: 50 });
    expect(computeDelta(7, 10)).toEqual({ kind: 'down', percent: 30 });
    expect(computeDelta(10, 10)).toEqual({ kind: 'flat' });
    expect(computeDelta(1001, 1000)).toEqual({ kind: 'flat' });
  });
  it('handles an empty previous period without dividing by zero', () => {
    expect(computeDelta(0, 0)).toEqual({ kind: 'none' });
    expect(computeDelta(5, 0)).toEqual({ kind: 'new' });
    expect(computeDelta(0, 5)).toEqual({ kind: 'down', percent: 100 });
    expect(computeDelta(NaN, 5)).toEqual({ kind: 'none' });
  });
});
