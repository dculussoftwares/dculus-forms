import { describe, it, expect, vi } from 'vitest';

vi.mock('../../lib/ai.js', () => ({
  getFastModel: vi.fn(),
  getPrimaryModel: vi.fn(),
}));
vi.mock('../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { countGeneratedSections, normalizeGeneratedFields, prepareQuizFields } from '../aiService.js';
import type { AIGeneratedField, AIGeneratedFieldSettings } from '../aiService.js';

const field = (over: Partial<AIGeneratedField> = {}): AIGeneratedField => ({
  type: 'radio',
  label: 'Q',
  placeholder: null,
  required: true,
  options: null,
  correctAnswers: null,
  section: 'Quiz',
  settings: null,
  ...over,
});

const opts = (labels: string[]) => labels.map((l) => ({ value: l, label: l }));

describe('aiService — prepareQuizFields', () => {
  it('keeps the correct answer valid after shuffling the options', () => {
    const [out] = prepareQuizFields([
      field({ options: opts(['A', 'B', 'C', 'D']), correctAnswers: ['C'] }),
    ]);
    expect(out.options!.map((o) => o.label).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(out.correctAnswers).toEqual(['C']);
    // the kept key must still correspond to a real option
    expect(out.options!.some((o) => o.label === out.correctAnswers![0])).toBe(true);
  });

  it('does actually reshuffle (not always the model order)', () => {
    // 24 permutations of 4 items — 40 runs practically never all stay identical.
    const original = ['A', 'B', 'C', 'D'];
    const anyReordered = Array.from({ length: 40 }).some(() => {
      const [out] = prepareQuizFields([
        field({ options: opts(original), correctAnswers: ['A'] }),
      ]);
      return out.options!.map((o) => o.label).join('') !== original.join('');
    });
    expect(anyReordered).toBe(true);
  });

  it('drops a hallucinated key that matches no option', () => {
    const [out] = prepareQuizFields([
      field({ options: opts(['A', 'B']), correctAnswers: ['Z'] }),
    ]);
    expect(out.correctAnswers).toBeNull();
  });

  it('filters checkbox keys to those present in options', () => {
    const [out] = prepareQuizFields([
      field({ type: 'checkbox', options: opts(['A', 'B', 'C']), correctAnswers: ['A', 'C', 'Q'] }),
    ]);
    expect(out.correctAnswers!.sort()).toEqual(['A', 'C']);
  });

  it('nulls correctAnswers for fields without a real option list', () => {
    const [out] = prepareQuizFields([
      field({ type: 'text', options: null, correctAnswers: ['whatever'] }),
    ]);
    expect(out.correctAnswers).toBeNull();
  });

  it('keeps the order of ranking options and matrix statements', () => {
    const original = ['A', 'B', 'C', 'D', 'E', 'F'];
    for (let i = 0; i < 20; i++) {
      const [ranking, matrix] = prepareQuizFields([
        field({ type: 'ranking', options: opts(original) }),
        field({ type: 'matrix', options: opts(original) }),
      ]);
      expect(ranking.options!.map((o) => o.label)).toEqual(original);
      expect(matrix.options!.map((o) => o.label)).toEqual(original);
    }
  });
});

const settings = (over: Partial<AIGeneratedFieldSettings> = {}): AIGeneratedFieldSettings => ({
  ratingStyle: null,
  minValue: null,
  maxValue: null,
  step: null,
  lowLabel: null,
  highLabel: null,
  columns: null,
  yesLabel: null,
  noLabel: null,
  multiple: null,
  paramName: null,
  ...over,
});

describe('aiService — normalizeGeneratedFields', () => {
  it('drops hidden fields outside professional mode', () => {
    const out = normalizeGeneratedFields(
      [field({ type: 'text' }), field({ type: 'hidden', settings: settings({ paramName: 'utm_source' }) })],
      'standard'
    );
    expect(out.map((f) => f.type)).toEqual(['text']);
  });

  it('keeps a professional hidden field with a usable parameter, never required', () => {
    const [out] = normalizeGeneratedFields(
      [field({ type: 'hidden', required: true, placeholder: 'x', settings: settings({ paramName: 'utm_source', ratingStyle: 'scale' }) })],
      'professional'
    );
    expect(out.required).toBe(false);
    expect(out.placeholder).toBeNull();
    expect(out.settings).toEqual(settings({ paramName: 'utm_source' }));
  });

  it('drops a hidden field whose parameter is missing or reserved', () => {
    const out = normalizeGeneratedFields(
      [
        field({ type: 'hidden', settings: null }),
        field({ type: 'hidden', settings: settings({ paramName: 'mode' }) }),
        field({ type: 'hidden', settings: settings({ paramName: 'has space' }) }),
      ],
      'professional'
    );
    expect(out).toEqual([]);
  });

  it('clamps a rating scale and keeps only rating keys', () => {
    const [out] = normalizeGeneratedFields(
      [field({ type: 'rating', settings: settings({ ratingStyle: 'scale', minValue: 0, maxValue: 50, columns: ['x', 'y'], lowLabel: ' Low ' }) })],
      'standard'
    );
    expect(out.settings).toEqual(settings({ ratingStyle: 'scale', minValue: 0, maxValue: 10, lowLabel: 'Low' }));
  });

  it('resets an inverted slider range to the defaults', () => {
    const [out] = normalizeGeneratedFields(
      [field({ type: 'slider', settings: settings({ minValue: 10, maxValue: 5, step: 1 }) })],
      'standard'
    );
    expect(out.settings).toMatchObject({ minValue: 0, maxValue: 100, step: 1 });
  });

  it('keeps matrix columns only when there are at least two', () => {
    const [ok, short] = normalizeGeneratedFields(
      [
        field({ type: 'matrix', settings: settings({ columns: ['Poor', ' ', 'Good'] }) }),
        field({ type: 'matrix', settings: settings({ columns: ['Only'] }) }),
      ],
      'standard'
    );
    expect(ok.settings!.columns).toEqual(['Poor', 'Good']);
    expect(short.settings).toBeNull();
  });

  it('nulls settings on types that use none', () => {
    const [out] = normalizeGeneratedFields([field({ type: 'email', settings: settings({ yesLabel: 'Yes!' }) })], 'standard');
    expect(out.settings).toBeNull();
  });

  it('caps image choice options at twelve and keeps "multiple"', () => {
    const labels = Array.from({ length: 15 }, (_, i) => `O${i}`);
    const [out] = normalizeGeneratedFields(
      [field({ type: 'imageChoice', options: opts(labels), settings: settings({ multiple: true }) })],
      'standard'
    );
    expect(out.options).toHaveLength(12);
    expect(out.settings).toEqual(settings({ multiple: true }));
  });

  it('keeps yes/no labels', () => {
    const [out] = normalizeGeneratedFields(
      [field({ type: 'yesNo', settings: settings({ yesLabel: 'I agree', noLabel: null }) })],
      'quick'
    );
    expect(out.settings).toEqual(settings({ yesLabel: 'I agree' }));
  });
});

describe('aiService — countGeneratedSections', () => {
  it('counts runs of consecutive sections', () => {
    const fields = ['A', 'A', 'B', 'A', ' A '].map((section) => ({ section }));
    expect(countGeneratedSections(fields)).toBe(3);
    expect(countGeneratedSections([])).toBe(0);
  });
});
