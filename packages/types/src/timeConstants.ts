// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the time field's pure rules; the TimeField class itself lives in index.ts.

/** A stored time is always "HH:mm" on a 24-hour clock, zero-padded. */
export const TIME_VALUE_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** How the picker shows the time. Display only: the stored value is always 24h. */
export type TimeFormat = '12h' | '24h';
export const DEFAULT_TIME_FORMAT: TimeFormat = '12h';

export interface TimeConfig {
  minTime?: string;
  maxTime?: string;
  timeFormat: TimeFormat;
}

/** True for a valid stored time ("09:05", "23:59"). */
export const isStoredTimeValue = (value: unknown): value is string =>
  typeof value === 'string' && TIME_VALUE_PATTERN.test(value);

/** "9:5" is not a time; "9:05" and "09:05" both become "09:05". Anything else is null. '' stays ''. */
export const normalizeTimeValue = (input: unknown): string | null => {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (text === '') return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const padded = `${match[1].padStart(2, '0')}:${match[2]}`;
  return TIME_VALUE_PATTERN.test(padded) ? padded : null;
};

/** Turns any stored time settings into a valid config; a bad bound is dropped, never thrown. */
export const normalizeTimeConfig = (input: object | null | undefined): TimeConfig => {
  const data = (input ?? {}) as { minTime?: unknown; maxTime?: unknown; timeFormat?: unknown };
  const timeFormat: TimeFormat = data.timeFormat === '24h' ? '24h' : data.timeFormat === '12h' ? '12h' : DEFAULT_TIME_FORMAT;
  const minTime = normalizeTimeValue(data.minTime) || undefined;
  const maxTime = normalizeTimeValue(data.maxTime) || undefined;
  const config: TimeConfig = { timeFormat };
  if (minTime) config.minTime = minTime;
  if (maxTime) config.maxTime = maxTime;
  return config;
};

/**
 * Whether a stored time falls inside the allowed window. With both bounds, a min
 * after the max means the window wraps midnight (22:00 to 02:00).
 */
export const isTimeInRange = (
  value: string,
  bounds: { minTime?: string; maxTime?: string }
): boolean => {
  const { minTime, maxTime } = bounds;
  if (minTime && maxTime) {
    return minTime <= maxTime
      ? value >= minTime && value <= maxTime
      : value >= minTime || value <= maxTime;
  }
  if (minTime) return value >= minTime;
  if (maxTime) return value <= maxTime;
  return true;
};

/** "09:00–09:59": the analytics bucket for an hour, or null when the value isn't a time. */
export const getTimeBucketLabel = (value: unknown): string | null => {
  if (!isStoredTimeValue(value)) return null;
  const hour = value.slice(0, 2);
  return `${hour}:00–${hour}:59`;
};

/** 12-hour label for a stored time ("14:05" -> "2:05 PM"); the 24h text for anything unparseable. */
export const formatStoredTime = (value: unknown, format: TimeFormat = '24h', locale?: string): string => {
  if (!isStoredTimeValue(value)) return typeof value === 'string' ? value : '';
  if (format === '24h') return value;
  const [h, m] = value.split(':').map(Number);
  try {
    return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString(locale, {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC',
    });
  } catch {
    return value;
  }
};
