/**
 * Shared colour tokens for field analytics.
 *
 * One source of truth so no component hardcodes hex values. Categorical colours are
 * colour-blind-safe (blue/amber/emerald/coral/violet/teal/pink/slate); semantic scales
 * carry meaning (positive/negative/neutral) and are never reused for plain categories.
 * Charts must also show direct value labels: colour is never the only signal.
 */

/** Single-series charts (counts, histograms): the brand blue. */
export const SERIES_PRIMARY = '#2563EB';
export const SERIES_PRIMARY_SOFT = '#DBEAFE';

/** Categorical palette for choice options, in order. Cycles after the last entry. */
export const CATEGORICAL = [
  '#2563EB', // blue
  '#D97706', // amber
  '#0E8C70', // emerald
  '#E85D4A', // coral
  '#7C3AAE', // violet
  '#0891B2', // teal
  '#DB2777', // pink
  '#64748B', // slate
] as const;

/** "Other / removed / unknown" buckets are always neutral grey. */
export const NEUTRAL = '#94A3B8';
export const NEUTRAL_SOFT = '#E2E8F0';

/** Semantic colours. */
export const POSITIVE = '#0E8C70';
export const NEGATIVE = '#DC2626';
export const CAUTION = '#D97706';

/** Yes/No answers (yes = positive, no = negative). */
export const YES_NO = { yes: POSITIVE, no: NEGATIVE } as const;

/** NPS groups. */
export const NPS = { promoter: POSITIVE, passive: NEUTRAL, detractor: NEGATIVE } as const;

/** Signature answers. */
export const SIGNATURE = { signed: POSITIVE, notSigned: NEUTRAL } as const;

/**
 * Diverging scale for ordered Likert / matrix columns, negative -> neutral -> positive.
 * Use `divergingScale(n)` to get exactly n steps.
 */
const DIVERGING_5 = ['#DC2626', '#F59E0B', '#CBD5E1', '#5EBBA3', '#0E8C70'] as const;

export const divergingScale = (steps: number): string[] => {
  if (steps <= 0) return [];
  if (steps === 1) return [DIVERGING_5[2]];
  return Array.from({ length: steps }, (_, i) => DIVERGING_5[Math.round((i / (steps - 1)) * (DIVERGING_5.length - 1))]);
};

/** Sequential single-hue ramp (light -> dark blue) for heat strips and intensity cells. */
export const sequentialBlue = (ratio: number): string => {
  const t = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const light = [219, 234, 254];
  const dark = [30, 64, 175];
  const rgb = light.map((c, i) => Math.round(c + (dark[i] - c) * t));
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
};

/** Colour for the nth category (0-based), cycling. */
export const categoricalColor = (index: number): string => CATEGORICAL[((index % CATEGORICAL.length) + CATEGORICAL.length) % CATEGORICAL.length];
