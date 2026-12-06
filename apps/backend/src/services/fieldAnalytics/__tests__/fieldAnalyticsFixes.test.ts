import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processNumberFieldAnalytics } from '../numberFieldAnalytics.js';
import { processSelectionFieldAnalytics } from '../selectionFieldAnalytics.js';
import { processCheckboxFieldAnalytics } from '../checkboxFieldAnalytics.js';
import { processRankingFieldAnalytics } from '../rankingFieldAnalytics.js';
import { processTextFieldAnalytics } from '../textFieldAnalytics.js';
import { processAddressFieldAnalytics } from '../addressFieldAnalytics.js';
import { processSignatureFieldAnalytics } from '../signatureFieldAnalytics.js';
import { extractFieldAnalyticsConfig, analyticsConfigArgs, ANALYTICS_SUPPORTED_FIELD_TYPES } from '../fieldConfig.js';
import { REMOVED_OPTIONS_LABEL, type FieldResponse } from '../types.js';

const at = new Date('2024-03-01T10:00:00Z');
const rs = (values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({ value, submittedAt: at, responseId: `r${i}` }));

describe('number / slider', () => {
  it('median averages the two middle values and matches p50', () => {
    const r = processNumberFieldAnalytics(rs([1, 2, 3, 10]), 'f', 'N', 10);
    expect(r.median).toBe(2.5);
    expect(r.percentiles.p50).toBe(2.5);
    expect(r.totalResponses).toBe(4); // answered count, not the form total
    expect(r.responseRate).toBe(40);
  });

  it('identical values give a single full bucket', () => {
    const r = processNumberFieldAnalytics(rs([5, 5, 5]), 'f', 'N', 3);
    expect(r.distribution).toEqual([{ range: '5.0-5.0', count: 3, percentage: 100 }]);
  });

  it('slider with <= 20 positions gets one bucket per step, zeros included', () => {
    const r = processNumberFieldAnalytics(rs([0, 5, 5, 10]), 'f', 'S', 4, { minValue: 0, maxValue: 10, step: 5 });
    expect(r.distribution.map((b) => [b.range, b.count])).toEqual([['0', 1], ['5', 2], ['10', 1]]);
  });

  it('slider with many steps uses 10 equal ranges on the field scale', () => {
    const r = processNumberFieldAnalytics(rs([0, 50, 100]), 'f', 'S', 3, { minValue: 0, maxValue: 100, step: 1 });
    expect(r.distribution).toHaveLength(10);
    expect(r.distribution[0]).toMatchObject({ range: '0-10', count: 1 });
    expect(r.distribution[5].count).toBe(1);
    expect(r.distribution[9]).toMatchObject({ range: '90-100', count: 1 });
  });

  it('slider with no answers still lists zero buckets', () => {
    const r = processNumberFieldAnalytics([], 'f', 'S', 3, { minValue: 1, maxValue: 5, step: 1 });
    expect(r.distribution).toHaveLength(5);
    expect(r.distribution.every((b) => b.count === 0)).toBe(true);
  });
});

describe('configured options', () => {
  it('selection lists zero-count options and groups removed ones', () => {
    const r = processSelectionFieldAnalytics(rs(['A', 'A', 'Old', 'Older']), 'f', 'S', 5, ['A', 'B', 'C']);
    expect(r.options.map((o) => [o.option, o.count])).toEqual([
      ['A', 2],
      ['B', 0],
      ['C', 0],
      [REMOVED_OPTIONS_LABEL, 2],
    ]);
    expect(r.totalResponses).toBe(4);
    expect(r.topOption).toBe('A');
    expect(r.trend[0].options.find((o) => o.option === REMOVED_OPTIONS_LABEL)?.count).toBe(2);
  });

  it('without configured options behaviour is unchanged', () => {
    const r = processSelectionFieldAnalytics(rs(['A', 'B', 'A']), 'f', 'S', 3);
    expect(r.options.map((o) => o.option)).toEqual(['A', 'B']);
  });

  it('checkbox lists zero-count options and folds removed ones once per response', () => {
    const r = processCheckboxFieldAnalytics(rs([['A', 'x', 'y'], ['A']]), 'f', 'C', 2, ['A', 'B']);
    expect(r.individualOptions.map((o) => [o.option, o.count])).toEqual([
      ['A', 2],
      ['B', 0],
      [REMOVED_OPTIONS_LABEL, 1],
    ]);
  });

  it('ranking appends options nobody ranked', () => {
    const r = processRankingFieldAnalytics(rs([['A', 'B']]), 'f', 'R', 1, ['A', 'B', 'C']);
    expect(r.options.map((o) => o.option)).toEqual(['A', 'B', 'C']);
    expect(r.options[2].averageRank).toBe(0);
    expect(r.topOption).toBe('A');
  });
});

describe('text', () => {
  it('tokenises Tamil / CJK and counts code points', () => {
    const r = processTextFieldAnalytics(rs(['வணக்கம் உலகம்', '你好世界', '😀😀']), 'f', 'T', 3);
    expect(r.wordCloud.map((w) => w.word)).toEqual(expect.arrayContaining(['வணக்கம்', 'உலகம்', '你好世界']));
    expect(r.minLength).toBe(2); // two emoji = 2 code points, not 4 UTF-16 units
  });

  it('ignores whitespace-only answers and over-long words', () => {
    const r = processTextFieldAnalytics(rs(['   ', `hello ${'x'.repeat(60)}`]), 'f', 'T', 2);
    expect(r.totalResponses).toBe(1);
    expect(r.wordCloud.map((w) => w.word)).toEqual(['hello']);
  });

  it('url counts domains', () => {
    const r = processTextFieldAnalytics(rs(['https://www.example.com/a', 'http://example.com', 'https://other.org']), 'f', 'U', 3, 'url');
    expect(r.wordCloud.map((w) => [w.word, w.count])).toEqual([['example.com', 2], ['other.org', 1]]);
  });

  it('phone counts country-code prefixes and keeps the plus', () => {
    const r = processTextFieldAnalytics(rs(['+919876543210', '+91 98765 11111', '+14155550123', '5551234']), 'f', 'P', 4, 'phone');
    expect(r.wordCloud.map((w) => [w.word, w.count])).toEqual([['+91', 2], ['+1', 1], ['No country code', 1]]);
  });

  it('hidden counts whole values without stripping punctuation', () => {
    const r = processTextFieldAnalytics(rs(['utm_source=x', 'utm_source=x', 'a+b']), 'f', 'H', 3, 'hidden');
    expect(r.wordCloud[0]).toMatchObject({ word: 'utm_source=x', count: 2 });
    expect(r.wordCloud.map((w) => w.word)).toContain('a+b');
  });
});

describe('address', () => {
  const addr = (country: string, city = '') => ({ country, city });

  it('normalises country aliases case-insensitively', () => {
    const r = processAddressFieldAnalytics(rs([addr('USA'), addr('us'), addr('United States'), addr('uk'), addr('United Kingdom')]), 'f', 'A', 5);
    expect(r.options.map((o) => [o.option, o.count])).toEqual([['United States', 3], ['United Kingdom', 2]]);
  });

  it('only groups by a part the field shows', () => {
    const r = processAddressFieldAnalytics(rs([addr('India', 'Chennai'), addr('India', 'Pune')]), 'f', 'A', 2, { shownParts: ['city'] });
    expect(r.options.map((o) => o.option).sort()).toEqual(['Chennai', 'Pune']);
  });
});

describe('signature', () => {
  it('keeps the header and the cards consistent', () => {
    const r = processSignatureFieldAnalytics(rs(['files/signature/x.png']), 'f', 'S', 4);
    expect(r.fieldType).toBe(FieldType.SIGNATURE_FIELD);
    const total = r.options.reduce((sum, o) => sum + o.count, 0);
    expect(total).toBe(4);
    expect(r.responseRate).toBe(r.totalResponses / 4 * 100);
  });
});

describe('field config helper', () => {
  it('extracts one config per type and trims trailing args', () => {
    expect(analyticsConfigArgs(extractFieldAnalyticsConfig({ type: FieldType.TEXT_INPUT_FIELD }))).toEqual([]);
    const rating = extractFieldAnalyticsConfig({ type: FieldType.RATING_FIELD, ratingStyle: 'scale', minValue: 0, maxValue: 10 });
    expect(analyticsConfigArgs(rating)).toEqual([undefined, { ratingStyle: 'scale', minValue: 0, maxValue: 10 }]);
    const select = extractFieldAnalyticsConfig({ type: FieldType.SELECT_FIELD, options: ['a', 'b'] });
    expect(analyticsConfigArgs(select)[4]).toEqual({ options: ['a', 'b'] });
  });

  it('exposes one allow-list', () => {
    expect(ANALYTICS_SUPPORTED_FIELD_TYPES.has(FieldType.RICH_TEXT_FIELD)).toBe(false);
    expect(ANALYTICS_SUPPORTED_FIELD_TYPES.has('text')).toBe(false);
    expect(ANALYTICS_SUPPORTED_FIELD_TYPES.size).toBe(21);
  });
});
