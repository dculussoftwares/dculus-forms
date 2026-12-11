import { describe, it, expect } from 'vitest';
import { computeCardDropoff, validateStepProgress } from '../cardDropoff.js';

const text = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'text_input_field', label, required: false, ...extra,
});
const schema = (pages: unknown[], pageMode: string | undefined = 'cards') => ({
  pages,
  layout: { pageMode },
}) as never;

const basePages = [
  { id: 'p1', title: 'P1', fields: [text('a', 'Name'), text('b', 'Email')] },
  { id: 'p2', title: 'P2', fields: [text('c', 'Phone')] },
];

describe('validateStepProgress', () => {
  it('accepts a valid report', () => {
    expect(validateStepProgress({ stepKey: 'p1::a', stepIndex: 0, stepCount: 3 })).toBeNull();
  });
  it('rejects long keys, empty keys, out-of-range and non-integer indexes', () => {
    expect(validateStepProgress({ stepKey: 'x'.repeat(201), stepIndex: 0, stepCount: 3 })).not.toBeNull();
    expect(validateStepProgress({ stepKey: '', stepIndex: 0, stepCount: 3 })).not.toBeNull();
    expect(validateStepProgress({ stepKey: 'k', stepIndex: -1, stepCount: 3 })).not.toBeNull();
    expect(validateStepProgress({ stepKey: 'k', stepIndex: 501, stepCount: 600 })).not.toBeNull();
    expect(validateStepProgress({ stepKey: 'k', stepIndex: 1.5, stepCount: 3 })).not.toBeNull();
    expect(validateStepProgress({ stepKey: 'k', stepIndex: 3, stepCount: 3 })).not.toBeNull();
  });
});

describe('computeCardDropoff', () => {
  it('is not card mode for classic forms', () => {
    const r = computeCardDropoff(schema(basePages, 'multipage'), [], 4);
    expect(r).toMatchObject({ isCardMode: false, steps: [], completions: 4 });
  });

  it('counts sessions that reached each card (cumulative)', () => {
    const r = computeCardDropoff(
      schema(basePages),
      [
        { furthestStepKey: 'p1::a', furthestStepIndex: 0, count: 4 },
        { furthestStepKey: 'p1::b', furthestStepIndex: 1, count: 3 },
        { furthestStepKey: 'p2::c', furthestStepIndex: 2, count: 2 },
      ],
      1
    );
    expect(r.steps.map((s) => s.reached)).toEqual([9, 5, 2]);
    expect(r.steps.map((s) => s.label)).toEqual(['Name', 'Email', 'Phone']);
    expect(r.sessions).toBe(9);
    expect(r.completions).toBe(1);
  });

  it('follows reordering by step key, not stored index', () => {
    const reordered = [
      { id: 'p1', title: 'P1', fields: [text('b', 'Email'), text('a', 'Name')] },
      basePages[1],
    ];
    const r = computeCardDropoff(
      schema(reordered),
      [{ furthestStepKey: 'p1::a', furthestStepIndex: 0, count: 5 }],
      0
    );
    // "a" is now the second card, so cards 0 and 1 were reached by all five
    expect(r.steps.map((s) => s.reached)).toEqual([5, 5, 0]);
  });

  it('falls back to the stored index for removed cards, clamped to the current count', () => {
    const r = computeCardDropoff(
      schema(basePages),
      [
        { furthestStepKey: 'p9::gone', furthestStepIndex: 1, count: 2 },
        { furthestStepKey: 'p9::gone2', furthestStepIndex: 40, count: 1 },
        { furthestStepKey: 'p9::none', furthestStepIndex: null, count: 7 },
      ],
      0
    );
    expect(r.steps.map((s) => s.reached)).toEqual([3, 3, 1]);
    expect(r.sessions).toBe(3);
  });

  it('ignores deleted fields and handles an empty form', () => {
    const r = computeCardDropoff(
      schema([{ id: 'p1', title: 'P1', fields: [text('a', 'Name', { deleted: true })] }]),
      [{ furthestStepKey: 'p1::a', furthestStepIndex: 0, count: 2 }],
      0
    );
    expect(r.steps).toEqual([]);
    expect(r.sessions).toBe(0);
  });
});
