// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the slider field's pure config rules; the SliderField class itself lives in index.ts.

export const SLIDER_DEFAULT_MIN = 0;
export const SLIDER_DEFAULT_MAX = 100;
export const SLIDER_DEFAULT_STEP = 1;
/** Bounds may not exceed this magnitude (keeps answers safe numbers and the track drawable). */
export const SLIDER_BOUND_LIMIT = 1_000_000_000;
/** The track may not hold more positions than this (min..max in steps of `step`). */
export const SLIDER_MAX_STEPS = 10_000;
export const SLIDER_LABEL_MAX_LENGTH = 40;

export interface SliderConfig {
  minValue: number;
  maxValue: number;
  step: number;
}

/** Strips floating-point noise (0.1 + 0.2) so stored bounds, steps and answers stay readable. */
const clean = (value: number): number => Number(value.toPrecision(12));

// null / '' / undefined / booleans mean "not set"; Number(null) and Number('') are 0 and must not pass
const toFinite = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
};

/**
 * Turns any stored slider settings into a valid config. Bounds default to 0..100 and a max that
 * is not above the min falls back to the defaults; the step defaults to 1, is never larger than the
 * range, and never splits the track into more than SLIDER_MAX_STEPS positions.
 */
export const normalizeSliderConfig = (input: object | null | undefined): SliderConfig => {
  const data = (input ?? {}) as { minValue?: unknown; maxValue?: unknown; step?: unknown };
  let minValue = toFinite(data.minValue);
  let maxValue = toFinite(data.maxValue);
  if (Number.isNaN(minValue) || Math.abs(minValue) > SLIDER_BOUND_LIMIT) minValue = SLIDER_DEFAULT_MIN;
  if (Number.isNaN(maxValue) || Math.abs(maxValue) > SLIDER_BOUND_LIMIT) maxValue = SLIDER_DEFAULT_MAX;
  if (maxValue <= minValue) {
    minValue = SLIDER_DEFAULT_MIN;
    maxValue = SLIDER_DEFAULT_MAX;
  }
  minValue = clean(minValue);
  maxValue = clean(maxValue);
  // Rounding can collapse a very narrow range at large magnitudes; fall back like an invalid range
  if (maxValue <= minValue) {
    minValue = SLIDER_DEFAULT_MIN;
    maxValue = SLIDER_DEFAULT_MAX;
  }
  const range = clean(maxValue - minValue);
  let step = toFinite(data.step);
  if (Number.isNaN(step) || step <= 0) step = SLIDER_DEFAULT_STEP;
  if (step > range) step = range;
  if (range / step > SLIDER_MAX_STEPS) step = range / SLIDER_MAX_STEPS;
  return { minValue, maxValue, step: clean(step) };
};

/** True when `value` lies in the range and is a whole number of steps above the min. */
export const isSliderValueValid = (value: unknown, config: SliderConfig): value is number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < config.minValue || value > config.maxValue) return false;
  const steps = (value - config.minValue) / config.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};

/** The nearest allowed position to `value`, clamped to the range. */
export const snapSliderValue = (value: number, config: SliderConfig): number => {
  const clamped = Math.min(config.maxValue, Math.max(config.minValue, value));
  let steps = Math.round((clamped - config.minValue) / config.step);
  // Rounding up can overshoot a max that isn't on the step grid; never leave the range
  const lastStep = Math.floor((config.maxValue - config.minValue) / config.step + 1e-9);
  steps = Math.min(steps, lastStep);
  // Compare after stripping float noise so an on-grid decimal max (0.3 with step 0.1) stays selectable
  while (steps > 0 && clean(config.minValue + steps * config.step) > config.maxValue) steps -= 1;
  return clean(config.minValue + steps * config.step);
};

/** The slider's default position from the stored string, or null when unset or not an allowed position. */
export const normalizeSliderDefault = (raw: unknown, config: SliderConfig): number | null => {
  const value = toFinite(raw);
  return !Number.isNaN(value) && isSliderValueValid(value, config) ? value : null;
};

/** A stored answer read back as a number: a number, or a numeric string from an old client; null otherwise. */
export const readSliderAnswer = (raw: unknown): number | null => {
  const value = toFinite(raw);
  return Number.isNaN(value) ? null : value;
};

/** A custom end label, trimmed and capped; undefined when blank or not text. */
export const normalizeSliderLabel = (input: unknown): string | undefined => {
  if (typeof input !== 'string') return undefined;
  const text = input.trim().slice(0, SLIDER_LABEL_MAX_LENGTH);
  return text === '' ? undefined : text;
};

/** The answer as display text (no trailing zeros), '' when it is not a number. */
export const formatSliderValue = (value: unknown): string => {
  const parsed = readSliderAnswer(value);
  return parsed === null ? '' : String(clean(parsed));
};
