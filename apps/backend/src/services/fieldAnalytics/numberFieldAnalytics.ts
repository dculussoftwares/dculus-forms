/**
 * Number Field Analytics Processor
 *
 * Processes analytics for NUMBER_FIELD type.
 */

import { FieldType, normalizeSliderConfig } from '@dculus/types';

type SliderConfig = ReturnType<typeof normalizeSliderConfig>;
import { FieldResponse, FieldAnalyticsBase, NumberFieldAnalytics } from './types.js';

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Compact label for a bucket edge: no trailing zeros, no float noise. */
const fmt = (n: number): string => String(Number(n.toFixed(2)));

const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  return text === '' ? NaN : Number(text);
};

type Bucket = { range: string; count: number; percentage: number };

/** Slider: one bucket per step (<= 20 positions) or 10 equal ranges on the field's own scale; empty buckets included. */
const sliderDistribution = (values: number[], config: SliderConfig): Bucket[] => {
  const { minValue, maxValue, step } = config;
  const positions = Math.round((maxValue - minValue) / step) + 1;
  const total = values.length;
  const pct = (count: number) => (total > 0 ? (count / total) * 100 : 0);
  if (positions <= 20) {
    const counts = new Array<number>(positions).fill(0);
    values.forEach(v => {
      const idx = Math.min(positions - 1, Math.max(0, Math.round((v - minValue) / step)));
      counts[idx] += 1;
    });
    return counts.map((count, i) => ({ range: fmt(minValue + i * step), count, percentage: pct(count) }));
  }
  const width = (maxValue - minValue) / 10;
  const counts = new Array<number>(10).fill(0);
  values.forEach(v => {
    const idx = width > 0 ? Math.min(9, Math.max(0, Math.floor((v - minValue) / width))) : 0;
    counts[idx] += 1;
  });
  return counts.map((count, i) => ({
    range: `${fmt(minValue + i * width)}-${fmt(i === 9 ? maxValue : minValue + (i + 1) * width)}`,
    count,
    percentage: pct(count),
  }));
};

/**
 * Process number field analytics. A slider passes its own config so buckets follow the field's
 * scale. totalResponses is the number of answers (not the form's response count).
 */
export const processNumberFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  sliderConfig?: object
): FieldAnalyticsBase & NumberFieldAnalytics => {
  const slider = sliderConfig ? normalizeSliderConfig(sliderConfig) : null;
  const values = fieldResponses
    .map(r => toNumber(r.value))
    .filter(v => Number.isFinite(v))
    .sort((a, b) => a - b);

  const totalResponses = values.length;

  if (totalResponses === 0) {
    return {
      fieldId,
      fieldType: FieldType.NUMBER_FIELD,
      fieldLabel,
      totalResponses: 0,
      responseRate: 0,
      lastUpdated: new Date(),
      min: 0,
      max: 0,
      average: 0,
      median: 0,
      standardDeviation: 0,
      distribution: slider ? sliderDistribution([], slider) : [],
      trend: [],
      percentiles: { p25: 0, p50: 0, p75: 0, p90: 0, p95: 0 },
    };
  }

  // Basic statistics
  const min = values[0];
  const max = values[values.length - 1];
  const average = values.reduce((a, b) => a + b, 0) / totalResponses;
  const mid = Math.floor(totalResponses / 2);
  const median = totalResponses % 2 === 0 ? (values[mid - 1] + values[mid]) / 2 : values[mid];

  // Standard deviation
  const variance = values.reduce((sum, value) => sum + Math.pow(value - average, 2), 0) / totalResponses;
  const standardDeviation = Math.sqrt(variance);

  // Percentiles
  // Linear interpolation between closest ranks (same method as PostgreSQL
  // PERCENTILE_CONT, which the completion-time percentiles use). `values` is sorted.
  const getPercentile = (p: number) => {
    const rank = (p / 100) * (totalResponses - 1);
    const lo = Math.floor(rank);
    const hi = Math.ceil(rank);
    return values[lo] + (values[hi] - values[lo]) * (rank - lo);
  };

  const percentiles = {
    p25: getPercentile(25),
    p50: getPercentile(50), // equals the median
    p75: getPercentile(75),
    p90: getPercentile(90),
    p95: getPercentile(95),
  };

  // Distribution
  let distribution: Bucket[] = [];
  if (slider) {
    distribution = sliderDistribution(values, slider);
  } else if (max === min) {
    // Every answer is the same value: a single bucket rather than empty ranges
    distribution = [{ range: `${min.toFixed(1)}-${max.toFixed(1)}`, count: totalResponses, percentage: 100 }];
  } else {
    const bucketCount = Math.min(10, totalResponses);
    const bucketSize = (max - min) / bucketCount;
    for (let i = 0; i < bucketCount; i++) {
      const bucketMin = min + i * bucketSize;
      const bucketMax = min + (i + 1) * bucketSize;
      const count = values.filter(v => v >= bucketMin && (i === bucketCount - 1 ? v <= bucketMax : v < bucketMax)).length;
      distribution.push({
        range: `${bucketMin.toFixed(1)}-${bucketMax.toFixed(1)}`,
        count,
        percentage: (count / totalResponses) * 100,
      });
    }
  }

  // Trend analysis (group by date)
  const trendMap = new Map<string, { sum: number; count: number }>();
  fieldResponses.forEach(response => {
    const value = toNumber(response.value);
    if (Number.isFinite(value)) {
      const dateKey = response.submittedAt.toISOString().split('T')[0];
      const existing = trendMap.get(dateKey) || { sum: 0, count: 0 };
      trendMap.set(dateKey, { sum: existing.sum + value, count: existing.count + 1 });
    }
  });

  const trend = Array.from(trendMap.entries())
    .map(([date, data]) => ({
      date,
      average: data.sum / data.count,
      count: data.count,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    fieldId,
    fieldType: FieldType.NUMBER_FIELD,
    fieldLabel,
    totalResponses,
    responseRate: totalFormResponses > 0 ? (totalResponses / totalFormResponses) * 100 : 0,
    lastUpdated: new Date(),
    min: round2(min),
    max: Math.round(max * 100) / 100,
    average: Math.round(average * 100) / 100,
    median: Math.round(median * 100) / 100,
    standardDeviation: Math.round(standardDeviation * 100) / 100,
    distribution,
    trend,
    percentiles: {
      p25: Math.round(percentiles.p25 * 100) / 100,
      p50: Math.round(percentiles.p50 * 100) / 100,
      p75: Math.round(percentiles.p75 * 100) / 100,
      p90: Math.round(percentiles.p90 * 100) / 100,
      p95: Math.round(percentiles.p95 * 100) / 100,
    },
  };
};
